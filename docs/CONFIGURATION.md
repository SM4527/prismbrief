# Configuration, personal setup and scheduling

[← Back to README](../README.md)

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

With no config chosen, PrismBrief uses [config.example.json](../config.example.json), which runs against the sample stacks and never sends a real push.

| Command | Does |
|---|---|
| `run daily [--dry-run]` | The scheduled command: writes the weekly brief if it is due, then runs the watchdog checks. Pushes only on failure, a repeated failure, or recovery. |
| `run weekly [--dry-run [--json]]` | Writes the brief now (dated file and `latest.md`), saves the snapshot, pushes. A dry run prints and writes nothing. |
| `catch-up` | Runs weekly only if due: no brief since the most recent Sunday 00:00 ET. |
| `test-push` | Personal mode sends a real push; sample mode only logs it. |
| `status` | Start-up checks, apps reachable, last runs, open failures. |

Exit codes: 0 ok, 1 run failed, 2 config or guard refused to start.

## Configure

Keys and defaults live in `src/config.ts`. Unknown keys are refused. Minimal example (the real file is plain JSON, so drop the comments; see [config.example.json](../config.example.json)):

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
- `weekly.*`: `signalDays` (7), `clusterDays` (30), `moverMinPp` ("0.10"), `driftMinPp` ("0.5"), `rankMinPlaces` (3), `maxClimbers` (5), `maxFallers` (3), `exposureMinPct` ("0.01"), `fundHoldingsMaxDays` (150), `minLookThroughPct` ("60").
- `exposureMinPct` is a percent of the portfolio (the same unit as SignalPrism's `FUND_EXPOSURE_MIN_PCT`). `rankClimbMin` is the old name of `rankMinPlaces` and is still read.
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
| Upstream ports | FolioPrism `:8420`, SignalPrism `:8500` | Your own ports, set in your prism-mcp config |
| Config | In-repo `config.example.json` | Required, outside the repo, via `PRISMBRIEF_CONFIG` or `--config` |
| Output and state | `./out/sample` and `./.state-sample` (gitignored) | External `briefDir` and `stateDir`; refused if inside the repo |
| Pushover | Would-be messages are logged only | Real pushes when `pushover.enabled: true` and both tokens are set |

1. Write a config outside the repo with `mode: "personal"` and absolute `briefDir`, `stateDir`, `prismMcp.command` and `prismMcp.configPath`, plus optionally `logDir` (see [Configure](#configure)). PrismBrief refuses to start if any of them is inside the repo. Point `PRISMBRIEF_CONFIG` or `--config` at it.
2. For pushes, create a Pushover application and set `PUSHOVER_APP_TOKEN` and `PUSHOVER_USER_KEY` as user environment variables, or keep them in an env file outside the repo and pass it with `-EnvFile` when you register the task. Set `pushover.enabled` in the config.
3. Schedule the daily run (see [Scheduling](#scheduling)).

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
