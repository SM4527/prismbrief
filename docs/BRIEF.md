# The weekly brief and daily watchdog

[← Back to README](../README.md)

## What's in a brief

- Insider buys in stocks you hold, with your look-through exposure (direct plus via funds), ranked by signal score. Below `weekly.exposureMinPct` the exposure reads "trace, index funds only" ("trace, direct holding" if you hold the stock itself) with no fund list; the signal stays. Above it, funds that round to 0.0% are left out and at most 3 funds show, then "+N more". The push counts only signals above the floor. A stock you do not hold shows as "not held · on your watchlist". Signals SignalPrism flags as round trips (bought and sold the same day) are never counted as buys; the section says how many were left out.
- Insider clusters over the last 30 days.
- What changed since the most recent earlier snapshot: top movers, entered and left the top 25 and top 50, climbers and fallers (rank and percentage, at least `weekly.rankMinPlaces` places; up to `maxClimbers` and `maxFallers`), concentration, sector and region gaps. The first run says it has nothing to compare with.
- Your rules: the portfolio rules you set in FolioPrism (targets, caps) that are breached, with days breached, over-limit tickers and "recovering", then any unknown rules and "N of M rules in range". If drift is not available the section says so in one line and the brief still renders.
- How past signals did: for insider buys at every company on the watch list now or earlier (held or not) filed in the last 400 days, the price return after filing against SPY at 30 and 90 days. Each line gives the number of signals and companies, the median difference and the share that beat SPY; the line below counts each company once, by its median, since signals in one company move together. A company with 25% or more of the signals is named. Fewer than 10 results show no median. These are past results, not a prediction, and nothing in the brief is ranked by them.
- Data health: price and poll freshness, parse errors, fund-holdings age, and a warning when equity look-through coverage is low (no stocks held: no warning). Equity coverage, the stock share of the portfolio (US plus non-US stock allocation) and whole-portfolio coverage are shown.

Equity coverage needs prism-mcp 0.4.1+ and FolioPrism 1.4.0+; with older versions the warning falls back to whole-portfolio coverage and says so.

Past returns need prism-mcp 0.8.0+ and SignalPrism 0.5.0+. SignalPrism computes each return; PrismBrief only summarizes them. At most 200 signals are read (the newest), and the section says so when older ones are cut off. Counts can differ slightly from SignalPrism's Score check, which has no 400-day limit.

Drift needs prism-mcp 0.4.0+ and FolioPrism 1.4.0+. PrismBrief only reads the result; FolioPrism owns the rules and the math. The Data health "Stock share of portfolio" line is the combined US + non-US stock figure.

## Daily watchdog

- **What it checks:** prism-mcp and each app are reachable; detail level `percent`; prices stale (over `watchdog.priceStaleBusinessDays` NYSE business days); SignalPrism polling (no good poll in `watchdog.pollStaleHours`, judged on ET weekdays 07:00 to 22:30); rising parse errors; weekly brief due; fund-holdings age.
- **Wake-from-sleep grace:** checks that often fail only because the machine just woke (prism-mcp or an app not answering, SignalPrism not polling yet) are re-checked every `watchdog.graceIntervalSec` (default 120) for up to `watchdog.graceMaxSec` (default 600) before they count as a failure. `run weekly` does the same for prism-mcp and the apps. Other checks never wait, and a dry run never waits.
- **Alert cadence:** a failing check pushes when it starts and again after 24 hours; the fund-holdings check repeats every `watchdog.slowRepushDays` (default 7).
- **Drift alerts:** one normal-priority push when portfolio rules go from in range to breached (all new breaches in one push), and one when they are back in range. No repeats while a rule stays breached; the weekly brief reminds you. A rule with unknown status (stale prices, low coverage, no data) never pushes and never changes the last-seen status. The first run pushes current breaches and takes the rest as the baseline. Text follows `pushover.detail`: counts only, plus rule labels and over-limit tickers, or plus the numbers. Last-seen status is kept in `drift-status.json` in the state folder. If the drift tool itself fails (prism-mcp before 0.4.0, FolioPrism before 1.4.0, app down), that is a system failure and follows the cadence above. Editing a rule while it is breached does not send a new push unless it recovers first.
