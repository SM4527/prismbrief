# PrismBrief

[![ci](https://img.shields.io/github/actions/workflow/status/SM4527/prismbrief/ci.yml?branch=main&label=ci&logo=github)](https://github.com/SM4527/prismbrief/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![release](https://img.shields.io/github/v/release/SM4527/prismbrief?color=orange)](https://github.com/SM4527/prismbrief/releases)

A scheduled local CLI that turns your [FolioPrism](https://github.com/SM4527/folioprism) portfolio and [SignalPrism](https://github.com/SM4527/signalprism) insider data into a weekly Markdown brief, with a daily watchdog that pushes only when something breaks.

![Sample brief](docs/sample-brief.png)

The image comes from fixtures and the sample stacks only. The full text is in [docs/sample-brief.md](docs/sample-brief.md).

## Disclaimer

PrismBrief is a personal research tool, not investment advice. Every brief repeats this in its footer.

## What the weekly brief contains

- Insider buys in stocks you hold, with your look-through exposure (direct plus via funds), ranked by signal score. A stock you do not hold shows as "not held · on your watchlist".
- Insider clusters over the last 30 days.
- What changed since the most recent earlier snapshot: top movers, entries and exits with ranks, climbers, concentration, sector and region gaps. The first run says it has nothing to compare with.
- Data health: price and poll freshness, parse errors, fund-holdings age, and a warning when look-through coverage is low.

## How it works

PrismBrief starts [prism-mcp](https://github.com/SM4527/prism-mcp) over stdio as an MCP client and calls its tools in a fixed order. It never calls the apps' HTTP APIs and never opens their databases. Every result is read through zod schemas, and every number, percentage-point difference and ranking is computed in code with `decimal.js`. The brief is fully deterministic: the same inputs give the same brief. A schema failure fails the run; it never produces a partial or guessed brief.

All time maths uses `America/New_York`, with a static NYSE holiday list for 2025 to 2030.

## Privacy

- **Percent only.** At start-up PrismBrief checks that prism-mcp reports detail level `percent` and exits with code 2 otherwise. No dollar amounts of your portfolio appear in briefs, snapshots, logs or pushes. Public insider amounts from SignalPrism (such as the value of a purchase) are shown.
- **Files stay local.** Briefs, snapshots (percentages and tickers only, last 12) and logs are written to folders outside the repo. Logs hold run type, tool names, durations and check results, never tool results, brief text or holdings.
- **Pushover is an outside service.** `pushover.detail` is `counts` (default), `tickers` or `detail`. With `tickers` or `detail`, tickers and your exposure percentages leave this machine; consider Pushover's end-to-end encryption. Failures are high priority, never emergency. Tokens come only from environment variables.
- A pre-push scan (`npm run privacy-scan`) blocks personal config, state, logs and secrets. The personal FolioPrism stack is on port 8430 and the personal SignalPrism stack on 8510; neither appears anywhere else in this repo.

## Setup

Needs Node 24, a built [prism-mcp](https://github.com/SM4527/prism-mcp) next to this repo, and running FolioPrism and SignalPrism stacks.

Try it on the sample stacks (FolioPrism `:8420`, SignalPrism `:8500`), where pushes are only logged:

```
npm install
npm run build
node dist/cli.js run weekly --dry-run
```

For your own stacks:

1. Write a config outside the repo with `mode: "personal"` and absolute `briefDir`, `stateDir`, `prismMcp.command` and `prismMcp.configPath` (see `config.example.json`). PrismBrief refuses to start if any of them is inside the repo. Point `PRISMBRIEF_CONFIG` or `--config` at it.
2. For pushes, create a Pushover application and set `PUSHOVER_APP_TOKEN` and `PUSHOVER_USER_KEY` as user environment variables, or keep them in an env file outside the repo and pass it with `-EnvFile` in the next step. Set `pushover.enabled` in the config.
3. Register the one daily task (default 20:10 local time, only while you are logged on, run as soon as possible after a missed start):

```
npm run build
powershell -File scripts\register-tasks.ps1 -ConfigPath C:\path\outside\repo\prismbrief.json [-EnvFile C:\path\outside\repo\.env] [-At 20:10]
powershell -File scripts\unregister-tasks.ps1     # remove it
```

The evening default suits a laptop that sleeps most of the day: if it is asleep or off at the trigger time, the task runs right after the next wake or logon instead, so a missed run just happens on wake. Pick another local time with `-At HH:mm`. The script stores absolute paths for `node.exe`, `dist\cli.js` and the config, checks each exists, starts in the repo, and never puts secrets on the command line. `-DryRun` prints what it would do.

## Commands

| Command | Does |
|---|---|
| `run daily [--dry-run]` | The scheduled command: writes the weekly brief if it is due, then runs the watchdog checks. Pushes only on failure, a repeated failure, or recovery. |
| `run weekly [--dry-run [--json]]` | Writes the brief now (dated file and `latest.md`), saves the snapshot, pushes. A dry run prints and writes nothing. |
| `catch-up` | Runs weekly only if due: no brief since the most recent Sunday 00:00 ET. |
| `test-push` | Personal mode sends a real push; sample mode only logs it. |
| `status` | Start-up checks, apps reachable, last runs, open failures. |

Exit codes: 0 ok, 1 run failed, 2 config or guard refused to start.

A failed run writes no brief and sends one high-priority push with the reason, at most once a day; the next good run sends a recovery push.

**Start failures.** When a scheduled run (`run daily` or `run weekly`, not `--dry-run`, `status` or `test-push`) is refused at config load, by a path guard or by a start-up guard, it exits 2 and sends one high-priority push, "PrismBrief couldn't start", whose message is the refusal text only. This works even when the config is unreadable, because it uses the default Pushover URL and the tokens from the environment. It is skipped when the tokens are not both set, or when the config parsed and has `pushover.enabled` false. The same message is pushed at most once per 23 hours (a marker file in the system temp folder, cleared by the next successful start); a different message pushes immediately. Because it depends only on the environment, it can also fire in sample mode if both tokens are set; set them only in personal setups.

## Daily watchdog

Checks prism-mcp and each app are reachable, detail level `percent`, prices stale (over `watchdog.priceStaleBusinessDays` NYSE business days), SignalPrism polling (no good poll in `watchdog.pollStaleHours`, judged on ET weekdays 07:00 to 22:30), rising parse errors, weekly brief due, and fund-holdings age. Checks that often fail only because the machine just woke (prism-mcp or an app not answering, SignalPrism not polling yet) are re-checked every `watchdog.graceIntervalSec` (default 120) for up to `watchdog.graceMaxSec` (default 600) before they count as a failure; `run weekly` does the same for prism-mcp and the apps. Other checks never wait, and a dry run never waits. A failing check pushes when it starts and again after 24 hours (the fund-holdings check every `watchdog.slowRepushDays`, default 7).

## Config

Keys and defaults live in `src/config.ts`. Notable: `weekly.moverMinPp`, `weekly.driftMinPp`, `weekly.rankClimbMin`, `weekly.fundHoldingsMaxDays` (120), `weekly.minLookThroughPct` ("60"), `watchdog.*`, `pushover.enabled`, `pushover.detail`. Unknown keys are refused.

## Checks

`npm test`, `npm run lint`, `npm run build`, `npm run privacy-scan`.

## Possible later

An optional local-model summary was designed but not built; the brief is fully deterministic.

## Built with Claude Code

PrismBrief was built with [Claude Code](https://claude.com/claude-code), one milestone at a time in plan mode, with tests, lint and a privacy scan at every step.

## License

MIT. See [LICENSE](LICENSE).
