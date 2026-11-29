# PrismBrief

[![ci](https://img.shields.io/github/actions/workflow/status/SM4527/prismbrief/ci.yml?branch=main&label=ci&logo=github)](https://github.com/SM4527/prismbrief/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![release](https://img.shields.io/github/v/release/SM4527/prismbrief?color=orange)](https://github.com/SM4527/prismbrief/releases)

A scheduled local CLI that calls FolioPrism and SignalPrism through prism-mcp and writes a weekly Markdown brief, with a daily watchdog that pushes only when something breaks. Percent only: no dollar amounts of your portfolio anywhere.

## Disclaimer

PrismBrief is a personal research tool, not investment advice. Every brief repeats this in its footer.

Status: phase 1 (weekly brief, daily watchdog, Pushover, Task Scheduler scripts). The local-model summary and the public release come after a trial.

## Sample quick start

Needs Node 24, a built `prism-mcp` next to this repo, and the sample FolioPrism (`:8420`) and SignalPrism (`:8500`) stacks running.

```
npm install
npm run build
git config core.hooksPath .githooks
node dist/cli.js run weekly --dry-run
```

Sample output ([Markdown](docs/sample-brief.md), built from fixtures and the sample stacks only):

![Sample brief](docs/sample-brief.png)

## Run and stop

PrismBrief is a CLI with no web UI, port, container or volume of its own; each run starts, does its work and exits. The stacks' URLs and compose files belong to FolioPrism and SignalPrism.

| | Sample stack (default) | Personal stack (optional) |
|---|---|---|
| Data | Sample FolioPrism (`:8420`) and SignalPrism (`:8500`) through a sample prism-mcp config | Your own FolioPrism and SignalPrism stacks through your personal prism-mcp config |
| Indicator | ![SAMPLE DATA](https://img.shields.io/badge/SAMPLE%20DATA-yellow) `SAMPLE` in the brief header | ![Personal](https://img.shields.io/badge/Personal-blue) `PERSONAL` in the brief header |
| Config | `config.example.json`, `mode: "sample"` | A file outside the repo, `mode: "personal"`, set with `PRISMBRIEF_CONFIG` or `--config` |
| Output and state | `./out/sample` and `./.state-sample` (gitignored) | `briefDir`, `stateDir` and `logDir` outside the repo |
| Pushes | Logged only, never sent | Sent when `pushover.enabled` |
| Scripts | None needed; run the CLI by hand | `scripts\register-tasks.ps1` and `scripts\unregister-tasks.ps1` |

```
node dist/cli.js run weekly --dry-run     # try it, writes and sends nothing
node dist/cli.js run weekly               # one real run
powershell -File scripts\register-tasks.ps1 -ConfigPath <config>   # schedule the one daily task
powershell -File scripts\unregister-tasks.ps1                      # stop: remove it
```

## Commands

| Command | Does |
|---|---|
| `run daily [--dry-run]` | The one scheduled command: writes the weekly brief if it is due (catch-up, below), then runs the watchdog checks; pushes only on failure, a repeated failure, or recovery. A dry run only checks. |
| `run weekly [--dry-run [--json]]` | Manual: writes the brief now to `BRIEF_DIR` (dated file and `latest.md`), saves the snapshot, then pushes. A dry run prints the brief and the would-be push and writes nothing. |
| `catch-up` | Runs weekly only if it is due: no brief since the most recent Sunday 00:00 ET (Sunday included). `run daily` calls it first. |
| `test-push` | Personal mode sends a real push; sample mode only logs it. |
| `status` | Start-up checks, apps reachable, last runs, open failures. |

`--config <path>` overrides `PRISMBRIEF_CONFIG`; the default is `config.example.json` (sample mode). Exit codes: 0 ok, 1 run failed, 2 config or guard refused to start.

## Weekly brief

Insider buys in your holdings with your look-through %, clusters, and what changed since the most recent earlier snapshot (movers, entries and exits with ranks, climbers, concentration, sector and region gaps), then data health. A stock you do not hold shows as "not held · on your watchlist". This assumes SignalPrism v1 watch-list scope; revisit if SignalPrism adds market-wide discovery.

A fund-holdings warning (⚠) appears when the oldest fund holdings date is older than `weekly.fundHoldingsMaxDays` (default 120), unless FolioPrism already lists that fund as stale.

**When it is due:** a brief is due when none exists since the most recent Sunday 00:00 ET, Sunday itself included. The daily task checks this every morning, so a missed or failed Sunday is caught up on the next daily run and the cycle stays on Sundays. After a good Monday catch-up nothing more is written until the next Sunday.

A failed run (prism-mcp or an app down, or any error after the start-up guards) writes no brief, exits 1 and sends one high-priority push with the reason only, at most once a day. The next good run sends a recovery push.

## Daily watchdog

Checks: prism-mcp, each app reachable, detail level `percent`, prices stale (more than `watchdog.priceStaleBusinessDays` NYSE business days), SignalPrism polling (no good poll in `watchdog.pollStaleHours`, judged ET weekdays 07:00-22:30), parse errors rising, weekly brief due (the same rule as above, judged after the catch-up attempt so a normal Sunday never alerts), fund-holdings age.

While a failed weekly run is open, the "weekly brief due" check does not push (the failure push already covers it); it is still recorded in `runs.json`, logged and shown by `status`, and it clears silently when the brief is written. A failing check pushes when it starts and again after 24 hours (less one hour, so daily runs are not skipped). The fund-holdings check repeats every `watchdog.slowRepushDays` (default 7). All time maths uses `America/New_York`.

## Config

Config keys with defaults live in `src/config.ts`. Notable ones: `weekly.moverMinPp`, `weekly.driftMinPp`, `weekly.rankClimbMin` (5), `weekly.fundHoldingsMaxDays` (120), `weekly.minLookThroughPct` ("60", warns when look-through coverage is below it), `watchdog.*`, `pushover.enabled` and `pushover.detail` (`counts` / `tickers` / `detail`, default `counts`).

Personal mode needs absolute `briefDir`, `stateDir`, `prismMcp.configPath` and `prismMcp.command`, all outside the repo, and prism-mcp must report `percent` and a stack that matches the mode. Sample mode uses `./out/sample` and `./.state-sample`.

## State and logs

- State folder: snapshots (percentages and tickers only, last 12), `runs.json` (last runs, pushed failures, parse-error baseline) and `prismbrief.lock`. A lock is stale when its process is gone or it is over 2 hours old; clearing one is logged.
- Logs: one file per day, kept 30 days, in `logDir` (personal default `~/.prismbrief/logs`, sample `./.state-sample/logs`). They hold run type, tool names, durations, check results and push status, never tool results, brief text or holdings. The same lines print to the console.

## Pushover

Create a Pushover application named PrismBrief and set `PUSHOVER_APP_TOKEN` and `PUSHOVER_USER_KEY` as user-level environment variables, or keep them in an env file outside the repo and pass `-EnvFile` when registering the tasks (below). Tokens are never read from files or the command line. Pushes go out only in personal mode with `pushover.enabled`; sample mode and dry runs log the message instead. `counts` is the default because every brief line is about what you hold and Pushover is an outside service; if you raise the level, consider Pushover's end-to-end encryption. Failures are high priority, never emergency. Pushover is an outside service: with `tickers` or `detail`, tickers and your exposure percentages leave this machine.

## Task Scheduler

```
npm run build
powershell -File scripts\register-tasks.ps1 -ConfigPath C:\path\outside\repo\prismbrief.json
```

Registers one task, **PrismBrief Daily** (7:10 AM), run only while you are logged on, starting in the repo, and run as soon as possible after a missed start. It runs `run daily`, which writes the weekly brief when it is due, so there is no separate weekly task; an existing **PrismBrief Weekly** task is removed. The script stores absolute paths for `node.exe`, `dist\cli.js` and the config, checks each exists, and puts no secrets on the command line. Optional `-EnvFile <absolute path>` starts node with `--env-file=<path>`, as an alternative to user-level environment variables; the script only checks that the file exists and never reads or prints it. `-DryRun` prints what it would register or remove. `scripts\unregister-tasks.ps1` removes both task names.

## Privacy

Personal output stays outside the repo. A pre-push scan (`npm run privacy-scan`) blocks personal config, state, logs and secrets. The personal FolioPrism stack is on port 8430 and the personal SignalPrism stack on 8510; neither appears anywhere else in this repo.

## Checks

`npm test`, `npm run lint`, `npm run build`.

## Built with Claude Code

PrismBrief was built with [Claude Code](https://claude.com/claude-code), working one milestone at a time in plan mode, with tests, lint and a privacy scan checked at every step.

## License

MIT. See [LICENSE](LICENSE).
