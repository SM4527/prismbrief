# CLAUDE.md — PrismBrief

Build **PrismBrief**, a scheduled local CLI that starts **prism-mcp** over stdio as an MCP client, calls FolioPrism and SignalPrism tools in a fixed order, computes a weekly brief in code (insider buys in the user's holdings with their look-through %, clusters, week-over-week exposure changes, data health), writes it as Markdown to a local folder and sends a short Pushover notice. A daily watchdog pushes only when a check fails or recovers. The full plan is in `.notes/PLAN.md`. It is a research tool, not investment advice; keep that line in the README and every brief's footer.

**Current phase:** released as v0.1.0 (milestones 0–4 plus 6). The local-model summary (milestone 5) was dropped; the brief is fully deterministic. Don't add a model call unless asked.

**Drift alerts (v0.2.0):** the daily watchdog reads `folioprism_drift` (prism-mcp 0.4.0+, FolioPrism 1.4.0+) and pushes once on breach and once on recovery; the weekly brief has a "Your rules" section. Last-seen status is in `drift-status.json` in the state folder. PrismBrief never computes drift. Plan: `.notes/DRIFT_PLAN.md`.

**Past signals (v0.3.0):** "How past signals did" summarizes the `returns` SignalPrism stores on each signal; PrismBrief never computes a return. Always show companies next to signals and the one-result-per-company line. No medians below 10 results.

**v1 scope:** weekly brief, daily watchdog, Task Scheduler scripts. Macro (FRED), 8-K events, DocPrism and monthly briefs are v2. Don't build them unless asked.

## Privacy (mandatory)

The user runs PrismBrief against their personal FolioPrism and SignalPrism stacks. Every brief describes what they hold.

- Percent-only applies to the user's portfolio. Public insider amounts from SignalPrism (value_usd) are allowed in fixtures and briefs.
- Develop, test and demo only on fixtures, the fake prism-mcp, and prism-mcp pointed at the **sample** stacks (FolioPrism `:8420`, SignalPrism `:8500`).
- Never read the user's personal PrismBrief config, their personal prism-mcp config, `BRIEF_DIR`, `~/.prismbrief/` (state and logs) or any `.env.personal`. Never run PrismBrief or prism-mcp against personal stacks (`:8430`, `:8510`) unless the user explicitly asks in the current session, and then only `prismbrief status`.
- Never put `8430` or `8510` in committed code, config, fixtures or tests; the README may mention each once, in prose.
- Never ask for, read or write `PUSHOVER_APP_TOKEN` or `PUSHOVER_USER_KEY` values. Tests use a fake Pushover server; sample mode logs would-be messages and never calls `api.pushover.net`.
- Fixtures are tool results captured from prism-mcp against the sample stacks only. Never use the user's holdings as examples, and never ask what they hold.
- The committed `docs/sample-brief.md` and screenshots come only from fixtures or the sample stacks.

## App rules

- **Data access:** only through prism-mcp tools over stdio. Never call FolioPrism, SignalPrism or any other HTTP API directly, and never open the apps' database files.
- **Contract:** read each tool's `structuredContent` through zod; never parse the plain-text part. A validation failure fails the run with a clear message; it never produces a guessed brief. The one exception: a validation failure or an isError result in `folioprism_stock_exposure`, `folioprism_drift` or the past-returns call of `signalprism_recent` (400 days; the 7-day call is core) degrades only that section ("exposure unavailable this week", no "Your rules" data; for exposure, an isError result skips only that ticker) and is flagged in Data health with counts only, never the error text. Timeouts and a dead prism-mcp still fail the run.
- **Percent only:** at start-up call `prism_status` and exit with code 2 unless the detail level is `percent`. No dollar amounts of the user's portfolio or portfolio totals in briefs, snapshots, logs or pushes. Public insider amounts from SignalPrism (value_usd, total_value_usd) are allowed.
- **Maths:** use `decimal.js` for every percentage and percentage-point difference; never JS `number`. Thresholds come from config as strings.
- **Exposure join:** at most 20 `folioprism_stock_exposure` calls per run (highest-scored signals first); the rest show "exposure not looked up".
- **Snapshots:** percentages and tickers only, in the state folder; keep the last 12 weekly snapshots. The first run has no earlier snapshot and must say so.
- **Business days and time zone:** all business-day, weekday and "today" maths uses `America/New_York`, never the system time zone; NYSE holidays come from a static 2025–2030 list. Only file names and Task Scheduler times use local time.
- **Status tools:** `prism_status` is only for reachability and the `percent` check; SignalPrism health comes from `signalprism_status` (`lastSuccessfulPollAt`, `parseErrorsTotal`, ...). If that tool is missing, stop and say so.
- **Snapshot comparison:** compare against the most recent earlier snapshot on disk, never "today − 7 days", and name its date in the brief. At most one snapshot per ET calendar day.
- **Parse-error baseline:** store `lastParseErrorCount` in `runs.json`; fail only when the count rises; a lower count becomes the new baseline.
- **Paths:** `BRIEF_DIR` and the state folder must resolve outside the repo in personal mode; refuse to start otherwise. Sample mode uses gitignored `./out/sample/` and `./.state-sample/`. Writes are atomic (temp file then rename). A lock file prevents overlapping runs.
- **Pushover:** `PUSH_DETAIL` = `counts` (default) / `tickers` / `detail`. Title ≤ 250, message ≤ 1024, URL ≤ 512 characters. Never emergency priority. Tokens only from environment variables. A scheduled run (not `--dry-run`, `status`, `test-push`) refused at start pushes "PrismBrief couldn't start" with the refusal text only, once per 23 h per message, when both tokens are set (even in sample mode or with an unreadable config; not when the parsed config has `pushover.enabled` false). `PRISMBRIEF_PUSHOVER_URL` is a test-only override of the Pushover URL, honoured only for hosts 127.0.0.1, localhost or [::1] (anything else is refused with a warning, never replaced by the default); never set it outside tests. Vitest sets it to a closed loopback port, and the client refuses api.pushover.net when `VITEST` is set.
- **Watchdog:** push only on failure or recovery; the same failing check pushes at most once per 24 hours.
- **Logs:** run type, tool names, durations, check results, push status. Never tool results, brief text, tokens or holdings.
- **Task Scheduler scripts:** resolve and store absolute paths for `node.exe`, `dist\cli.js` and `PRISMBRIEF_CONFIG`, set "Start in" to the repo, check each path exists before registering, and never put secrets on the command line.
- **Exit codes:** 0 ok, 1 run failed, 2 config or guard refused to start.

## Stack

TypeScript strict, Node 24, MCP TypeScript SDK client (same SDK line as prism-mcp), zod, decimal.js, Vitest. No database, no web framework, no Docker. Windows Task Scheduler via PowerShell scripts.

## Layout

- `src/mcp/`: stdio client, tool wrappers, zod schemas
- `src/facts/`: `BriefFacts` builder, exposure join, snapshot diff, business days
- `src/render/`: Markdown renderer
- `src/notify/`: Pushover client and formatter
- `src/watchdog/`: checks, dedup
- `src/state/`: snapshots, runs, lock
- `src/cli.ts`: `run weekly|daily`, `--dry-run`, `catch-up`, `test-push`, `status`
- `tests/fixtures/mcp/`: tool results from the sample stacks
- `tests/fakes/`: fake prism-mcp (stdio), fake Pushover
- `scripts/`: `register-tasks.ps1`, `unregister-tasks.ps1`, `privacy-scan.mjs`

## Working style

- One milestone at a time (PLAN section 15; Task Scheduler scripts, `catch-up` and the lock file are part of milestone 4); start in plan mode; stop at the end of each milestone for review.
- Before calling a milestone done: `npm test`, `npm run lint`, `npm run build`, and `prismbrief run weekly --dry-run` works on the sample config.
- Ask before adding a dependency.
- If a prism-mcp tool is missing or its output lacks a needed field, stop and propose the prism-mcp change; don't work around it by calling the apps directly.
- If a task seems to need personal data or personal stacks, stop and ask the user.
