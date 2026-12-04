# PrismBrief

[![ci](https://img.shields.io/github/actions/workflow/status/SM4527/prismbrief/ci.yml?branch=main&label=ci&logo=github)](https://github.com/SM4527/prismbrief/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/SM4527/prismbrief?color=yellow)](LICENSE)
[![release](https://img.shields.io/github/v/release/SM4527/prismbrief?color=orange)](https://github.com/SM4527/prismbrief/releases)

A scheduled local CLI that turns your [FolioPrism](https://github.com/SM4527/folioprism) portfolio and [SignalPrism](https://github.com/SM4527/signalprism) insider data into a weekly Markdown brief, with a daily watchdog that pushes only when something breaks.

- Lists new insider buys in stocks you hold, with your look-through exposure (direct plus via funds).
- Shows what changed in your exposure since the last snapshot, and which portfolio rules are breached.
- Checks data health: price and poll freshness, parse errors, fund-holdings age, look-through coverage.
- Runs a daily watchdog that pushes through Pushover only on failure, repeated failure or recovery.
- Deterministic and local: no model, no database, and only percentages of your portfolio.

![Sample PrismBrief weekly brief](docs/sample-brief.png)

Sample data only: the image comes from fixtures and the sample stacks. The full text is in [docs/sample-brief.md](docs/sample-brief.md).

## Disclaimer

PrismBrief is a personal research tool, not investment advice. Every brief repeats this in its footer.

## How it works

```mermaid
flowchart LR
    FP[FolioPrism] --> MCP["prism-mcp (stdio)"]
    SP[SignalPrism] --> MCP
    MCP --> PB[PrismBrief CLI]
    PB --> MD[Weekly Brief .md]
    PB --> PO[Pushover Alerts]
```

- **MCP-only data access.** PrismBrief starts prism-mcp over stdio as an MCP client and calls its tools in a fixed order. It never calls the apps' HTTP APIs and never opens their databases.
- **Deterministic math, strict validation.** Every result is read through `zod` schemas; every number, percentage-point difference and ranking is computed with `decimal.js`. The same inputs give the same brief. A schema failure fails the run; it never produces a partial or guessed brief.
- **Market-aware calendar.** All time maths uses `America/New_York`, with a static NYSE holiday list for 2025 to 2030.

### Related apps

| App | Role |
|---|---|
| [prism-mcp](https://github.com/SM4527/prism-mcp) | Launched over stdio to call FolioPrism and SignalPrism tools. |
| [FolioPrism](https://github.com/SM4527/folioprism) | Holdings, look-through coverage, sector/region gaps and drift status (read via prism-mcp). |
| [SignalPrism](https://github.com/SM4527/signalprism) | Scored SEC Form 4 insider purchases, clusters and poll health (read via prism-mcp). |

### Tech stack

TypeScript (strict) on Node 24, the MCP TypeScript SDK, `zod`, `decimal.js` and Vitest. No database, no web framework, no Docker. Scheduling uses Windows Task Scheduler via the included PowerShell scripts; on macOS and Linux, set up `cron` or a `systemd` timer yourself (see [Scheduling](#scheduling)).

## Prerequisites

- Node 24+.
- A built [prism-mcp](https://github.com/SM4527/prism-mcp): 0.4.1+ for equity coverage and drift, and 0.4.3+ if your SignalPrism is 0.3.0 or newer. Tested with prism-mcp 0.5.2 and SignalPrism 0.3.2.
- FolioPrism 1.4.0+ running.
- SignalPrism running. It is required, not optional: PrismBrief calls `signalprism_status`, `signalprism_recent` and `signalprism_clusters`, and stops with a "missing tool" error if prism-mcp does not offer them.

## Run

Against the sample stacks:

```bash
npm install
npm run build
node dist/cli.js run weekly --dry-run
```

With no config chosen, PrismBrief uses [config.example.json](config.example.json), which runs against the sample stacks and never sends a real push.

| Command | Does |
|---|---|
| `run daily [--dry-run]` | The scheduled command: writes the weekly brief if it is due, then runs the watchdog checks. Pushes only on failure, a repeated failure, or recovery. |
| `run weekly [--dry-run [--json]]` | Writes the brief now (dated file and `latest.md`), saves the snapshot, pushes. A dry run prints and writes nothing. |
| `catch-up` | Runs weekly only if due: no brief since the most recent Sunday 00:00 ET. |
| `test-push` | Personal mode sends a real push; sample mode only logs it. |
| `status` | Start-up checks, apps reachable, last runs, open failures. |

Exit codes: 0 ok, 1 run failed, 2 config or guard refused to start.

## Configure

Keys and defaults live in `src/config.ts`. Unknown keys are refused. Minimal example (the real file is plain JSON, so drop the comments; see [config.example.json](config.example.json)):

```jsonc
{
  "mode": "sample",                 // "sample" or "personal"
  "prismMcp": {
    "command": "node",
    "args": ["../prism-mcp/dist/index.js"],
    "configPath": "./tests/fixtures/prism-mcp.sample.json"
  },
  "briefDir": "./out/sample",       // personal: absolute, outside the repo
  "stateDir": "./.state-sample",    // personal: absolute, outside the repo
  // "logDir": "/abs/path/outside/repo/logs",   // personal only; default ~/.prismbrief/logs
  "weekly": { "signalDays": 7, "clusterDays": 30, "moverMinPp": "0.10", "driftMinPp": "0.5" },
  "watchdog": { "priceStaleBusinessDays": 2, "pollStaleHours": 6 },
  "pushover": { "enabled": false, "detail": "counts" }   // detail: counts | tickers | detail
}
```

- `logDir`: optional, personal mode only, absolute and outside the repo. Default `~/.prismbrief/logs`. In sample mode logs always go to `logs` under the state folder (`./.state-sample/logs`).
- `weekly.*`: `signalDays` (7), `clusterDays` (30), `moverMinPp` ("0.10"), `driftMinPp` ("0.5"), `rankClimbMin` (5), `fundHoldingsMaxDays` (150), `minLookThroughPct` ("60").
- `watchdog.*`: `priceStaleBusinessDays` (2), `pollStaleHours` (6), `graceIntervalSec` (120), `graceMaxSec` (600), `slowRepushDays` (7).
- `pushover.*`: `enabled`, `detail`.

Choose the config file with `--config <file>` (it can go before or after the subcommand) or the `PRISMBRIEF_CONFIG` environment variable; with neither, `config.example.json` is used.

```bash
node dist/cli.js run daily --config /path/outside/repo/prismbrief.json
```

```powershell
$env:PRISMBRIEF_CONFIG="C:\path\prismbrief.json"; node dist\cli.js run daily
```

## Setup (personal)

See [Prerequisites](#prerequisites) first.

| | Sample stack (default) | Personal stack (optional) |
|---|---|---|
| `mode` | `"sample"` | `"personal"` |
| Upstream ports | FolioPrism `:8420`, SignalPrism `:8500` | FolioPrism `:8430`, SignalPrism `:8510` |
| Config | In-repo `config.example.json` | Required, outside the repo, via `PRISMBRIEF_CONFIG` or `--config` |
| Output and state | `./out/sample` and `./.state-sample` (gitignored) | External `briefDir` and `stateDir`; refused if inside the repo |
| Pushover | Would-be messages are logged only | Real pushes when `pushover.enabled: true` and both tokens are set |

1. Write a config outside the repo with `mode: "personal"` and absolute `briefDir`, `stateDir`, `prismMcp.command` and `prismMcp.configPath`, plus optionally `logDir` (see [Configure](#configure)). PrismBrief refuses to start if any of them is inside the repo. Point `PRISMBRIEF_CONFIG` or `--config` at it.
2. For pushes, create a Pushover application and set `PUSHOVER_APP_TOKEN` and `PUSHOVER_USER_KEY` as user environment variables, or keep them in an env file outside the repo and pass it with `-EnvFile` when you register the task. Set `pushover.enabled` in the config.
3. Schedule the daily run (see [Scheduling](#scheduling)).

## Privacy

- **Percent only.** At start-up PrismBrief checks that prism-mcp reports detail level `percent` and exits with code 2 otherwise. No dollar amounts of your portfolio appear in briefs, snapshots, logs or pushes. Public insider amounts from SignalPrism (such as the value of a purchase) are shown.
- **Files stay local.** Briefs, snapshots (percentages and tickers only, last 12) and logs are written to folders outside the repo. Logs hold run type, tool names, durations and check results, never tool results, brief text or holdings.
- **Pushover is an outside service.** `pushover.detail` is `counts` (default), `tickers` or `detail`. With `tickers` or `detail`, tickers and your exposure percentages leave this machine; consider Pushover's end-to-end encryption. Failures are high priority, never emergency. Tokens come only from environment variables.
- A pre-push scan (`npm run privacy-scan`) blocks personal config, state, logs and secrets. Enable the hook once per clone with `git config core.hooksPath .githooks`. The personal stack ports appear once, in the table under Setup, and nowhere else in this repo.

## What's in a brief

- Insider buys in stocks you hold, with your look-through exposure (direct plus via funds), ranked by signal score. A stock you do not hold shows as "not held · on your watchlist". Signals SignalPrism flags as round trips (bought and sold the same day) are never counted as buys; the section says how many were left out.
- Insider clusters over the last 30 days.
- What changed since the most recent earlier snapshot: top movers, entries and exits with ranks, climbers, concentration, sector and region gaps. The first run says it has nothing to compare with.
- Your rules: the portfolio rules you set in FolioPrism (targets, caps) that are breached, with days breached, over-limit tickers and "recovering", then any unknown rules and "N of M rules in range". If drift is not available the section says so in one line and the brief still renders.
- Data health: price and poll freshness, parse errors, fund-holdings age, and a warning when equity look-through coverage is low (no stocks held: no warning). Both equity and whole-portfolio coverage are shown.

Equity coverage needs prism-mcp 0.4.1+ and FolioPrism 1.4.0+; with older versions the warning falls back to whole-portfolio coverage and says so.

Drift needs prism-mcp 0.4.0+ and FolioPrism 1.4.0+. PrismBrief only reads the result; FolioPrism owns the rules and the math.

## Daily watchdog

- **What it checks:** prism-mcp and each app are reachable; detail level `percent`; prices stale (over `watchdog.priceStaleBusinessDays` NYSE business days); SignalPrism polling (no good poll in `watchdog.pollStaleHours`, judged on ET weekdays 07:00 to 22:30); rising parse errors; weekly brief due; fund-holdings age.
- **Wake-from-sleep grace:** checks that often fail only because the machine just woke (prism-mcp or an app not answering, SignalPrism not polling yet) are re-checked every `watchdog.graceIntervalSec` (default 120) for up to `watchdog.graceMaxSec` (default 600) before they count as a failure. `run weekly` does the same for prism-mcp and the apps. Other checks never wait, and a dry run never waits.
- **Alert cadence:** a failing check pushes when it starts and again after 24 hours; the fund-holdings check repeats every `watchdog.slowRepushDays` (default 7).
- **Drift alerts:** one normal-priority push when portfolio rules go from in range to breached (all new breaches in one push), and one when they are back in range. No repeats while a rule stays breached; the weekly brief reminds you. A rule with unknown status (stale prices, low coverage, no data) never pushes and never changes the last-seen status. The first run pushes current breaches and takes the rest as the baseline. Text follows `pushover.detail`: counts only, plus rule labels and over-limit tickers, or plus the numbers. Last-seen status is kept in `drift-status.json` in the state folder. If the drift tool itself fails (prism-mcp before 0.4.0, FolioPrism before 1.4.0, app down), that is a system failure and follows the cadence above. Editing a rule while it is breached does not send a new push unless it recovers first.

## Scheduling

Register the one daily task (default 20:10 local time, only while you are logged on, run as soon as possible after a missed start):

```powershell
npm run build
powershell -File scripts\register-tasks.ps1 -ConfigPath C:\path\outside\repo\prismbrief.json [-EnvFile C:\path\outside\repo\.env] [-At 20:10]
powershell -File scripts\unregister-tasks.ps1     # remove it
```

The evening default suits a laptop that sleeps most of the day: if it is asleep or off at the trigger time, the task runs right after the next wake or logon instead. Pick another local time with `-At HH:mm`. The script stores absolute paths for `node.exe`, `dist\cli.js` and the config, checks each exists, starts in the repo, and never puts secrets on the command line. The task runs without a console window (through `scripts\run-hidden.vbs`, which passes the exit code to Task Scheduler's Last Run Result), so check the log folder (`logDir`, see [Configure](#configure)) for what happened. `-DryRun` prints what it would do.

On macOS or Linux, schedule the same daily command with cron or a systemd timer, using absolute paths and passing the Pushover keys explicitly, for example `node --env-file=/abs/path/.env.personal /abs/path/prismbrief/dist/cli.js run daily --config /abs/path/prismbrief.json`, because cron does not load your shell environment. One daily entry is enough: `run daily` writes the weekly brief whenever it is due (none since the most recent Sunday 00:00 ET) and then runs the watchdog.

## Pushover detail levels

`pushover.detail` sets what the weekly push says. Drift pushes follow the same level.

| Level | Weekly push |
|---|---|
| `counts` (default) | Counts only: insider buys, clusters, data warnings. |
| `tickers` | Adds each buy's ticker and role. |
| `detail` | Adds each ticker's exposure percentage. |

Failures are high priority, never emergency. Title is limited to 250 characters, message to 1024 and URL to 512.

## Troubleshooting

A failed run writes no brief and sends one high-priority push with the reason, at most once a day; the next good run sends a recovery push.

<details>
<summary>When a scheduled run cannot start</summary>

When a scheduled run (`run daily` or `run weekly`, not `--dry-run`, `status` or `test-push`) is refused at config load, by a path guard or by a start-up guard, it exits 2 and sends one high-priority push, "PrismBrief couldn't start", whose message is the refusal text only. This works even when the config is unreadable, because it uses the default Pushover URL and the tokens from the environment. It is skipped when the tokens are not both set, or when the config parsed and has `pushover.enabled` false. The same message is pushed at most once per 23 hours (a marker file in the system temp folder, cleared by the next successful start); a different message pushes immediately. Because it depends only on the environment, it can also fire in sample mode if both tokens are set; set them only in personal setups.

</details>

## Development

```bash
npm test
npm run lint
npm run build
npm run privacy-scan
npm run capture-fixtures
```

- `npm test` builds first, then runs Vitest.
- `npm run capture-fixtures` recaptures `tests/fixtures/mcp/` from prism-mcp against the sample stacks only.
- [docs/sample-brief.md](docs/sample-brief.md): full sample brief output
- [CHANGELOG.md](CHANGELOG.md): release notes

An optional local-model summary was designed but not built; the brief is fully deterministic.

## Built with Claude Code

PrismBrief was built with [Claude Code](https://claude.com/claude-code), one milestone at a time in plan mode, with tests, lint and a privacy scan at every step.

## License

MIT. See [LICENSE](LICENSE).
