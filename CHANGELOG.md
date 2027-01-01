# Changelog

## 0.3.0

New section in the weekly brief, "How past signals did": how insider buys at the companies on your watch list (now or earlier) did against SPY, 30 and 90 days after filing. Needs prism-mcp 0.8.0+ and SignalPrism 0.5.0+; with older versions the section says so and the rest of the brief is unchanged.

- Each horizon shows the finished signals and the number of companies behind them, the median excess return and the share that beat the benchmark. Fewer than 10 results show no median, as in SignalPrism's Score check.
- A second line counts each company once, by the median of its signals, because signals in one company move together. A company that supplies 25% or more of the signals is named.
- One more `signalprism_recent` call (400 days, held or not, including companies since removed from the watch list). An error or an unexpected shape in that call blanks only this section with a Data health warning. The push has no new text.

## 0.2.5

An error from the exposure or drift tool now blanks only that section (Data health shows a warning, and the push says so) instead of failing the weekly brief. Core tools still fail the run.

- One failing `folioprism_stock_exposure` call skips that ticker ("Exposure unavailable for N tickers." in Data health, counts only); if every call fails the section shows "Exposure unavailable this week."
- A `folioprism_drift` error blanks "Your rules" with a Data health warning. A missing drift tool (older prism-mcp) still shows "not available" with no warning.
- The weekly push already counts Data health warnings ("1 data warning"); exit code stays 0.

## 0.2.4

Quieter exposure lines and a fuller rank section. No change to what is stored: ranks are derived from the saved top 50, so existing snapshots work.

- New `weekly.exposureMinPct` (default "0.01", percent of portfolio). A stock whose total look-through weight is below it shows "Your exposure: trace, index funds only" ("trace, direct holding" when you hold it directly), with no fund list. The signal or cluster stays. This covers stocks ranked beyond the top 50 (FolioPrism 1.5.0) as well.
- Above the floor, funds that round to 0.0% are left out and at most 3 funds show, then "+N more".
- The push's "insider buys in your holdings" count, and the tickers at the `tickers` and `detail` levels, skip signals below the floor.
- "How your exposure moved": entered or left the top 25 and top 50 now show rank and percentage ("ACME #31 → #18 (+13), 0.42% → 0.61%"), with "No stocks entered or left the top 25" when there are none. New Fallers line. Climbers show up to 5 (was 3); fallers up to 3. Both need at least 3 places, shown within the top 50, ties sorted by ticker. A stock already listed as entering or leaving a cut-off is not repeated. Added the note "Rank changes with no trades usually mean relative price moves."
- New `weekly.rankMinPlaces` (3), `maxClimbers` (5) and `maxFallers` (3). `rankClimbMin` is still accepted as the old name of `rankMinPlaces`. The default is now 3 (it was 5); a config that sets `rankClimbMin` keeps its value.
- Data health shows "Stock share of portfolio (look-through)": US plus non-US stock allocation. "Look-through coverage (whole portfolio)" is unchanged; it is a different number.
- Renamed the internal exposure state `top50` to `ranked` (it covers any ranked held stock). `--json` dry-run output uses the new name.
- Tests for each rule; new synthetic fixture `synthetic_folioprism_stock_exposure.trace.json`. `docs/sample-brief.md` regenerated.

## 0.2.3

Fixes the weekly run failing with `folioprism_stock_exposure returned data in an unexpected shape at viaFunds.0.name` on FolioPrism 1.5.0 (prism-mcp 0.6.0+). Older versions keep working.

- FolioPrism 1.5.0 leaves `name` out of each `viaFunds` entry for stocks outside the top 50. `name` is now optional; it was never used.
- 1.5.0 also returns `found: true` with the real percentage and a `rank` for any held stock, so a stock held below the top 50 now shows its exposure instead of "held, below top 50". `found: false` now means not held at all.
- A schema mismatch in `folioprism_stock_exposure` no longer fails the weekly run: each signal and cluster shows "exposure unavailable this week" and Data health says which field was wrong. The same applies to `folioprism_drift`. Every other tool still fails the run, so a brief is never guessed.
- Fixtures recaptured from prism-mcp 0.7.3 against the sample stacks; new fixture `folioprism_stock_exposure_ranked.json`. `prism_ticker_overview` is not used by PrismBrief.

## 0.2.2

Preventive compatibility with prism-mcp 0.5.0 to 0.5.2 and SignalPrism 0.3.2. Brief behaviour is unchanged, except round trips.

- Fixtures recaptured from prism-mcp 0.5.2 against the sample stacks. New optional fields are accepted (`round_trip` on signals, `parseErrors` in `prism_status`); nothing new is required, so older prism-mcp versions still work.
- A signal with `round_trip: true` is never counted as a buy. It is left out of the brief and the push counts, and the insider-buys section says how many were not counted. SignalPrism 0.3.2 already hides them by default.
- Contract test: every captured tool has a schema and a fixture, and a signal without the new fields still parses.
- `docs/sample-brief.md` regenerated from the new fixtures (dates and prices only).

## 0.2.1

- The coverage warning now uses equity look-through coverage (`equityLookThroughPct`, prism-mcp 0.4.1+ and FolioPrism 1.4.0+) against `weekly.minLookThroughPct` (60). Null means no stocks held and never warns. If the field is missing, the old whole-portfolio check runs and its warning ends with "(equity coverage needs prism-mcp 0.4.1+ and FolioPrism 1.4.0+)".
- Data health shows "Equity look-through coverage" and "Look-through coverage (whole portfolio)". With no stocks held the first reads "n/a (no stocks held)"; with older versions it is omitted.
- `weekly.fundHoldingsMaxDays` defaults to 150 (was 120): quarterly SEC holdings filings arrive up to 60 days after quarter end. Config overrides are unchanged.
- The watchdog does not check coverage.

## 0.2.0

Needs prism-mcp 0.4.0+ and FolioPrism 1.4.0+ for drift; without them everything else keeps working.

- Drift alerts in the daily watchdog: reads `folioprism_drift` and pushes once when a portfolio rule goes in range to breached (one push for all new breaches) and once when it is back in range. Normal priority; no repeats while breached. `unknown` rules (stale prices, low coverage, no data) never push and never change the last-seen status. The first run pushes current breaches and baselines the rest. Text follows `pushover.detail`. Last-seen status is kept in `drift-status.json` in the state folder.
- If the drift tool itself fails, that is a system failure (high priority, repeats every 24 hours), apart from breaches.
- New "Your rules" section in the weekly brief, after "How your exposure moved": breached rules with days breached, over-limit tickers and "recovering", unknown rules with their reason, and "N of M rules in range". If drift is not available the section says so and the brief still renders.
- `folioprism_drift` is not a required tool, so an older prism-mcp does not stop the run.

## 0.1.1

- The scheduled task runs without a visible console window: `register-tasks.ps1` launches node through `scripts/run-hidden.vbs` (window style 0), which passes PrismBrief's exit code to Task Scheduler's Last Run Result. `conhost.exe --headless` was rejected because it always returns 0 and loses the exit code.
- `register-tasks.ps1` reports each missing path specifically (config, env file, `node.exe`, `dist\cli.js`); only the `dist\cli.js` message suggests `npm run build`.

## 0.1.0

First release. The brief is fully deterministic; no model is involved.

- Milestone 0: repo skeleton, config with guards (sample and personal modes, paths outside the repo, no secrets in config), `status` command, privacy scan, CI.
- Milestone 1: prism-mcp stdio client, zod schemas for every tool result, fixtures captured from the sample stacks, percent-only start-up check.
- Milestone 2: facts builder, exposure join (at most 20 lookups per run), snapshots (last 12) and week-over-week diff with `decimal.js`.
- Milestone 3: Markdown brief renderer, atomic writes, sample brief and screenshot.
- Milestone 4: daily watchdog with dedup and recovery pushes, Pushover client with `counts`, `tickers` and `detail` levels, NYSE business days, run state and lock file, `catch-up`, `test-push`, Task Scheduler scripts.
- Rank changes and climbers in the exposure section.
- Fund-holdings age warning and a look-through coverage warning (`weekly.minLookThroughPct`).
- Compact whole-dollar insider amounts and `<0.1%` for tiny exposures.
- Stocks you do not hold render as "not held · on your watchlist".
- Single daily task: `run daily` writes the weekly brief when it is due (none since the most recent Sunday 00:00 ET), then runs the watchdog; the separate weekly task is removed on registration.
- Weekly-due push suppressed while a weekly failure is open.
- Start-failure push: a scheduled run refused at config load or by a start-up guard sends one high-priority "PrismBrief couldn't start" push with the refusal text, once per 23 hours per message.
- `register-tasks.ps1 -At` (default 20:10) for the daily trigger; a missed start runs after the next wake.
- Grace period for a laptop that has just woken: prism-mcp, app reachability and SignalPrism polling are re-checked every `watchdog.graceIntervalSec` (120) for up to `watchdog.graceMaxSec` (600) before a failure is recorded or pushed.
- Optional `-EnvFile` for `register-tasks.ps1`.
- The unused `narrator` config key was removed; a config that still has it is refused as an unknown key.
