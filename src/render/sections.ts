import type { BriefFacts, ClusterFact, Comparison, DriftRuleFact, Exposure, GapChange, PastHorizon, PastSummary, RankChange, SignalFact } from "../facts/types.ts";
import { dec } from "../facts/decimal.ts";
import { isTrace } from "../facts/exposure.ts";
import { dayLabel, escapeMd, etTime, pct, pct2, pctWhole, pp, ppShown, usd } from "./format.ts";

export const DISCLAIMER = "A personal research tool, not investment advice.";
const MOVERS_NOTE = "Mostly price moves unless you traded; look-through weights move with prices. Rank changes with no trades usually mean relative price moves.";

const section = (title: string, lines: string[]): string => [`## ${title}`, "", ...lines].join("\n");

const MAX_FUNDS = 3;
/** Funds under this weight would show as 0.0% and are left out. */
const FUND_MIN_PCT = "0.05";

/**
 * A holding of the stock itself shows as "direct" and comes first; the rest are funds, at most three of them
 * (largest first, as FolioPrism returns them), then "+N more". Below the exposure floor only "trace" shows.
 */
function exposureText(exposure: Exposure, ticker: string | null, minPct: string): string {
  switch (exposure.state) {
    case "ranked": {
      // A viaFunds entry with the stock's own ticker is FolioPrism's direct holding.
      const isDirect = (fund: { ticker: string }) => fund.ticker === ticker;
      const direct = exposure.viaFunds.filter(isDirect);
      if (isTrace(exposure, minPct)) return direct.length > 0 ? "trace, direct holding" : "trace, index funds only";
      const funds = exposure.viaFunds.filter((fund) => !isDirect(fund) && dec(fund.pct).gte(FUND_MIN_PCT));
      const shown = funds.slice(0, MAX_FUNDS).map((fund) => `${escapeMd(fund.ticker)} ${pct(fund.pct)}`);
      const more = funds.length > MAX_FUNDS ? `, +${funds.length - MAX_FUNDS} more` : "";
      const parts = [...direct.map((fund) => `direct ${pct(fund.pct)}`), ...(shown.length > 0 ? [`via ${shown.join(", ")}${more}`] : [])];
      return [`${pct(exposure.pct)} of portfolio`, ...parts].join(" · ");
    }
    case "below-top50":
      return "held, below top 50";
    case "not-held":
      // Assumes SignalPrism v1 watch-list scope: every signal and cluster comes from holdings plus the manual
      // watchlist, so a stock you do not hold is on your watchlist. Revisit if SignalPrism adds market-wide discovery.
      return "not held · on your watchlist";
    case "not-looked-up":
      return "exposure not looked up";
    case "unavailable":
      return "exposure unavailable this week";
  }
}

const heldVia = (via: SignalFact["heldVia"]): string => (via ? ` · held ${via === "direct" ? "directly" : "via funds"}` : "");

export function header(facts: BriefFacts): string {
  const name = facts.portfolioName ? ` · ${escapeMd(facts.portfolioName)}` : "";
  const prices = etTime(facts.health.folioprism?.pricesAsOf ?? "unknown");
  const poll = etTime(facts.health.signalprism?.lastSuccessfulPollAt ?? "unknown");
  return [
    `# PrismBrief · week to ${dayLabel(facts.date)}`,
    "",
    `**${facts.stack.toUpperCase()}**${name} · FolioPrism prices as of ${escapeMd(prices)} · SignalPrism last good poll ${escapeMd(poll)}`,
  ].join("\n");
}

function signalRow(signal: SignalFact, minPct: string): string {
  const who = `${escapeMd(signal.insiders.join(", "))} (${escapeMd(signal.role)})`;
  const growth = signal.newPosition ? "insider's new position" : signal.pctIncrease ? `insider's stake +${pct(signal.pctIncrease)}` : null;
  const parts = signal.scoreParts.map((part) => `${escapeMd(part.label)} ${part.points > 0 ? "+" : ""}${part.points}`).join(", ");
  const head = `- **${escapeMd(signal.ticker ?? "no ticker")}** ${escapeMd(signal.company ?? "")} · ${who} · bought ${usd(signal.valueUsd)} on ${signal.txnDate}`;
  const detail = [growth, `score ${signal.score} (${parts})`, `[filing](${signal.secUrl})`].filter(Boolean).join(" · ");
  return `${head}\n  ${detail}${heldVia(signal.heldVia)}\n  Your exposure: ${exposureText(signal.exposure, signal.ticker, minPct)}`;
}

export function insiderBuys(facts: BriefFacts, minPct: string): string {
  const title = "Insider buys in what you hold";
  if (facts.signals === null) return section(title, ["SignalPrism did not answer."]);
  const n = facts.roundTripsExcluded;
  const roundTrips = n > 0 ? ["", `${n} round-trip ${n === 1 ? "trade" : "trades"} (bought and sold the same day) not counted as buys.`] : [];
  if (facts.signals.length === 0) return section(title, ["No qualifying buys this week.", ...roundTrips]);
  const truncated = facts.signalsTruncated ? ["", "The list was truncated; lower-scored signals are not shown."] : [];
  return section(title, [...facts.signals.map((signal) => signalRow(signal, minPct)), ...truncated, ...roundTrips]);
}

function clusterRow(cluster: ClusterFact, minPct: string): string {
  const name = `**${escapeMd(cluster.ticker ?? "no ticker")}** ${escapeMd(cluster.company ?? "")}`;
  const window = `${cluster.windowStart} to ${cluster.windowEnd}`;
  return `- ${name} · ${cluster.insiderCount} insiders · ${usd(cluster.totalValueUsd)} total · ${window}${heldVia(cluster.heldVia)}\n  Your exposure: ${exposureText(cluster.exposure, cluster.ticker, minPct)}`;
}

export function clusters(facts: BriefFacts, minPct: string): string {
  const title = `Clusters (last ${facts.clusterDays} days)`;
  if (facts.clusters === null) return section(title, ["SignalPrism did not answer."]);
  if (facts.clusters.length === 0) return section(title, ["No active clusters."]);
  return section(title, facts.clusters.map((cluster) => clusterRow(cluster, minPct)));
}

/** Gaps were compared and none passed the threshold; not the case when the comparison was skipped (gapNote). */
const noGapChanges = (c: Comparison): boolean => c.sectorGaps.length === 0 && c.regionGaps.length === 0 && c.gapNote === null;

const rankText = (rank: number | null, empty: string): string => (rank === null ? empty : `#${rank}`);

/** "ACME #31 → #18 (+13), 0.42% → 0.61%"; new and left tickers show the one percentage they have. */
function rankChange(c: RankChange): string {
  const ticker = escapeMd(c.ticker);
  const ranks = `${rankText(c.previousRank, "new")} → ${rankText(c.currentRank, "out")}`;
  if (c.previousRank === null) return `${ticker} ${ranks} (${pct2(c.currentPct!)})`;
  if (c.currentRank === null) return `${ticker} ${ranks} (was ${pct2(c.previousPct!)})`;
  const places = c.previousRank - c.currentRank;
  const shown = `${places < 0 ? "−" : "+"}${Math.abs(places)}`;
  return `${ticker} ${ranks} (${shown}), ${pct2(c.previousPct!)} → ${pct2(c.currentPct!)}`;
}

const rankLine = (label: string, list: RankChange[]): string => `- ${label}: ${list.length === 0 ? "none" : list.map(rankChange).join("; ")}`;

/** The entered and left lines for one cut-off; one "No stocks ..." line when both are empty. */
function crossingLines(top: number, entered: RankChange[], left: RankChange[]): string[] {
  if (entered.length === 0 && left.length === 0) return [`- No stocks entered or left the top ${top}`];
  return [
    ...(entered.length > 0 ? [rankLine(`Entered top ${top}`, entered)] : []),
    ...(left.length > 0 ? [rankLine(`Left top ${top}`, left)] : []),
  ];
}

const gapLines = (label: string, gaps: GapChange[]): string[] =>
  gaps.map((gap) => `- ${label} ${escapeMd(gap.name)}: gap ${pp(gap.previousGapPp)} to ${pp(gap.currentGapPp)} (${ppShown(gap.previousGapPp, gap.currentGapPp)})`);

function comparisonLines(c: Comparison, driftMinPp: string): string[] {
  const movers = c.movers.map((m) => `- ${escapeMd(m.ticker)}: ${pct(m.previousPct)} to ${pct(m.currentPct)} (${ppShown(m.previousPct, m.currentPct)})`);
  const crossings = [
    ...crossingLines(25, c.enteredTop25, c.leftTop25),
    ...crossingLines(50, c.enteredTop50, c.leftTop50),
    rankLine("Climbers", c.climbers),
    rankLine("Fallers", c.fallers),
  ];
  const { concentration } = c;
  return [
    ...(movers.length > 0 ? ["Top look-through movers:", ...movers] : ["No movers past the threshold."]),
    ...crossings,
    `- Top-10 concentration: ${pct(concentration.previousPct)} to ${pct(concentration.currentPct)} (${ppShown(concentration.previousPct, concentration.currentPct)})`,
    ...gapLines("Sector", c.sectorGaps),
    ...gapLines("Region", c.regionGaps),
    ...(noGapChanges(c) ? [`- No sector or region gap changes ≥ ${driftMinPp} pp`] : []),
    ...(c.gapNote ? [`- ${escapeMd(c.gapNote)}`] : []),
    "",
    MOVERS_NOTE,
  ];
}

export function exposureMoved(facts: BriefFacts, driftMinPp: string): string {
  const { comparison } = facts;
  if (!comparison) {
    return section("How your exposure moved", [escapeMd(facts.comparisonNote ?? "First brief; changes start next week.")]);
  }
  const gap = comparison.longGap ? " (longer gap than usual)" : "";
  return section(`How your exposure moved: changes since ${dayLabel(comparison.date)}${gap}`, comparisonLines(comparison, driftMinPp));
}

const DRIFT_REASONS: Record<string, string> = {
  stale_prices: "prices are stale",
  low_coverage: "look-through coverage is too low",
  no_data: "no data",
};

const daysText = (days: number): string => (days === 0 ? "breached today" : `breached for ${days} ${days === 1 ? "day" : "days"}`);

function breachedRule(rule: DriftRuleFact): string {
  const over = rule.overCapTickers.length > 0 ? ` (${rule.overCapTickers.map(escapeMd).join(", ")} over the limit)` : "";
  const parts = [`**${escapeMd(rule.label)}**${over}`, rule.daysBreached === null ? null : daysText(rule.daysBreached), rule.recovering ? "recovering" : null];
  return `- ${parts.filter(Boolean).join(" · ")}`;
}

const unknownRule = (rule: DriftRuleFact): string =>
  `- ${escapeMd(rule.label)}: unknown (${escapeMd(DRIFT_REASONS[rule.reason ?? ""] ?? rule.reason ?? "no reason given")})`;

export function yourRules(facts: BriefFacts): string {
  const title = "Your rules";
  const { drift } = facts;
  if (drift === null) return section(title, ["Drift rules are not available (needs prism-mcp 0.4.0+ and FolioPrism 1.4.0+)."]);
  if (drift.total === 0) return section(title, ["No rules set in FolioPrism."]);
  if (drift.inRange === drift.total) return section(title, ["All rules in range."]);
  return section(title, [...drift.breached.map(breachedRule), ...drift.unknown.map(unknownRule), "", `${drift.inRange} of ${drift.total} rules in range.`]);
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Name the largest company when it supplies at least this percent of the finished signals. */
const LARGE_SHARE_PCT = 25;

const summaryText = ({ medianExcessPp, beat }: PastSummary, of: number, benchmark: string): string =>
  `median ${pp(medianExcessPp)} vs ${benchmark} · ${pctWhole(beat, of)} beat it (${beat} of ${of})`;

function pastHorizon(h: PastHorizon, benchmark: string): string {
  const label = `- **${h.days} days after filing:**`;
  if (h.signals === 0) return `${label} none finished yet`;
  const head = `${label} ${count(h.signals, "signal", "signals")} from ${count(h.companies, "company", "companies")}`;
  if (!h.bySignal) return `${head} · too few to compare`;
  const { largestCompany: top } = h;
  const isLarge = top !== null && h.companies > 1 && top.signals * 100 >= h.signals * LARGE_SHARE_PCT;
  return [
    `${head} · ${summaryText(h.bySignal, h.signals, benchmark)}`,
    `  Each company counted once: ${h.byCompany ? summaryText(h.byCompany, h.companies, benchmark) : "too few companies to compare"}`,
    ...(isLarge ? [`  Largest share: ${escapeMd(top.name)}, ${top.signals} of ${h.signals} signals`] : []),
  ].join("\n");
}

export function pastSignals(facts: BriefFacts): string {
  const title = "How past signals did";
  const past = facts.pastSignals;
  if (past === null) return section(title, ["SignalPrism did not answer."]);
  if (past.state === "unsupported") return section(title, ["Past returns are not available (needs prism-mcp 0.8.0+ and SignalPrism 0.5.0+)."]);
  if (past.state === "unavailable") return section(title, ["Past returns unavailable this week."]);
  const truncated = past.truncated ? ["", "The signal list was truncated; the oldest signals are not counted."] : [];
  if (past.horizons.every((h) => h.signals === 0)) return section(title, ["No signal has a finished return yet.", ...truncated]);
  const benchmark = escapeMd(past.benchmark);
  return section(title, [
    ...past.horizons.map((h) => pastHorizon(h, benchmark)),
    ...truncated,
    "",
    `Insider buys at every company on your watch list now or earlier, held or not, filed in the last ${past.lookBackDays} days. Price return from the first close after filing, without dividends. Signals in one company move together, so the company count says more than the signal count. Past results, not a prediction.`,
  ]);
}

export function dataHealth(facts: BriefFacts): string {
  const { folioprism, signalprism, warnings } = facts.health;
  const lines = [
    ...(folioprism
      ? [
          `- Prices as of ${escapeMd(etTime(folioprism.pricesAsOf ?? "unknown"))}`,
          `- Oldest fund holdings: ${folioprism.oldestFundHoldings ? `${escapeMd(folioprism.oldestFundHoldings.ticker)} (${escapeMd(folioprism.oldestFundHoldings.asOf)})` : "none"}`,
          ...(folioprism.equityLookThroughPct === undefined
            ? []
            : [`- Equity look-through coverage: ${folioprism.equityLookThroughPct === null ? "n/a (no stocks held)" : pct(folioprism.equityLookThroughPct)}`]),
          ...(folioprism.stockSharePct === null ? [] : [`- Stock share of portfolio (look-through): ${pct(folioprism.stockSharePct)}`]),
          `- Look-through coverage (whole portfolio): ${pct(folioprism.lookThroughPct)}`,
        ]
      : []),
    ...(signalprism ? [`- SignalPrism parse errors: ${signalprism.parseErrorsTotal ?? "unknown"}`] : []),
    ...warnings.map((warning) => `- ⚠ ${escapeMd(warning)}`),
  ];
  return section("Data health", warnings.length === 0 ? [...lines, "- All checks OK."] : lines);
}

export function footer(facts: BriefFacts, version: string): string {
  const answered = [facts.health.folioprism && "FolioPrism", facts.health.signalprism && "SignalPrism"].filter(Boolean).join(", ");
  return ["---", "", `${DISCLAIMER} PrismBrief ${escapeMd(version)} · generated ${etTime(facts.generatedAt)} · apps answered: ${answered || "none"}`].join("\n");
}
