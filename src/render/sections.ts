import type { BriefFacts, ClusterFact, Comparison, Exposure, GapChange, RankChange, SignalFact } from "../facts/types.ts";
import { dayLabel, escapeMd, etTime, pct, pp, ppShown, usd } from "./format.ts";

export const DISCLAIMER = "A personal research tool, not investment advice.";
const MOVERS_NOTE = "Mostly price moves unless you traded; look-through weights move with prices.";

const section = (title: string, lines: string[]): string => [`## ${title}`, "", ...lines].join("\n");

/** A holding of the stock itself shows as "direct" and comes first; the rest are funds. */
function exposureText(exposure: Exposure, ticker: string | null): string {
  switch (exposure.state) {
    case "top50": {
      // A viaFunds entry with the stock's own ticker is FolioPrism's direct holding.
      const direct =exposure.viaFunds.filter((fund) => fund.ticker === ticker).map((fund) => `direct ${pct(fund.pct)}`);
      const funds = exposure.viaFunds.filter((fund) => fund.ticker !== ticker).map((fund) => `${escapeMd(fund.ticker)} ${pct(fund.pct)}`);
      const parts = [...direct, ...(funds.length > 0 ? [`via ${funds.join(", ")}`] : [])];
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

function signalRow(signal: SignalFact): string {
  const who = `${escapeMd(signal.insiders.join(", "))} (${escapeMd(signal.role)})`;
  const growth = signal.newPosition ? "insider's new position" : signal.pctIncrease ? `insider's stake +${pct(signal.pctIncrease)}` : null;
  const parts = signal.scoreParts.map((part) => `${escapeMd(part.label)} ${part.points > 0 ? "+" : ""}${part.points}`).join(", ");
  const head = `- **${escapeMd(signal.ticker ?? "no ticker")}** ${escapeMd(signal.company ?? "")} · ${who} · bought ${usd(signal.valueUsd)} on ${signal.txnDate}`;
  const detail = [growth, `score ${signal.score} (${parts})`, `[filing](${signal.secUrl})`].filter(Boolean).join(" · ");
  return `${head}\n  ${detail}${heldVia(signal.heldVia)}\n  Your exposure: ${exposureText(signal.exposure, signal.ticker)}`;
}

export function insiderBuys(facts: BriefFacts): string {
  const title = "Insider buys in what you hold";
  if (facts.signals === null) return section(title, ["SignalPrism did not answer."]);
  if (facts.signals.length === 0) return section(title, ["No qualifying buys this week."]);
  const truncated = facts.signalsTruncated ? ["", "The list was truncated; lower-scored signals are not shown."] : [];
  return section(title, [...facts.signals.map(signalRow), ...truncated]);
}

function clusterRow(cluster: ClusterFact): string {
  const name = `**${escapeMd(cluster.ticker ?? "no ticker")}** ${escapeMd(cluster.company ?? "")}`;
  const window = `${cluster.windowStart} to ${cluster.windowEnd}`;
  return `- ${name} · ${cluster.insiderCount} insiders · ${usd(cluster.totalValueUsd)} total · ${window}${heldVia(cluster.heldVia)}\n  Your exposure: ${exposureText(cluster.exposure, cluster.ticker)}`;
}

export function clusters(facts: BriefFacts): string {
  const title = `Clusters (last ${facts.clusterDays} days)`;
  if (facts.clusters === null) return section(title, ["SignalPrism did not answer."]);
  if (facts.clusters.length === 0) return section(title, ["No active clusters."]);
  return section(title, facts.clusters.map(clusterRow));
}

/** Gaps were compared and none passed the threshold; not the case when the comparison was skipped (gapNote). */
const noGapChanges = (c: Comparison): boolean => c.sectorGaps.length === 0 && c.regionGaps.length === 0 && c.gapNote === null;

const rankText = (rank: number | null, empty: string): string => (rank === null ? empty : `#${rank}`);

const rankChanges = (list: RankChange[]): string =>
  list.map((c) => `${escapeMd(c.ticker)} (${rankText(c.previousRank, "new")} → ${rankText(c.currentRank, "out")})`).join(", ");

const climbers = (list: RankChange[]): string =>
  list.map((c) => `${escapeMd(c.ticker)} ${rankText(c.previousRank, "new")} → ${rankText(c.currentRank, "out")}`).join(", ");

const gapLines = (label: string, gaps: GapChange[]): string[] =>
  gaps.map((gap) => `- ${label} ${escapeMd(gap.name)}: gap ${pp(gap.previousGapPp)} to ${pp(gap.currentGapPp)} (${ppShown(gap.previousGapPp, gap.currentGapPp)})`);

function comparisonLines(c: Comparison, driftMinPp: string): string[] {
  const movers = c.movers.map((m) => `- ${escapeMd(m.ticker)}: ${pct(m.previousPct)} to ${pct(m.currentPct)} (${ppShown(m.previousPct, m.currentPct)})`);
  const crossings = [
    ...(c.enteredTop25.length > 0 ? [`- Entered top 25: ${rankChanges(c.enteredTop25)}`] : []),
    ...(c.leftTop25.length > 0 ? [`- Left top 25: ${rankChanges(c.leftTop25)}`] : []),
    ...(c.enteredTop50.length > 0 ? [`- Entered top 50: ${rankChanges(c.enteredTop50)}`] : []),
    ...(c.leftTop50.length > 0 ? [`- Left top 50: ${rankChanges(c.leftTop50)}`] : []),
    ...(c.climbers.length > 0 ? [`- Climbing: ${climbers(c.climbers)}`] : []),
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

export function dataHealth(facts: BriefFacts): string {
  const { folioprism, signalprism, warnings } = facts.health;
  const lines = [
    ...(folioprism
      ? [
          `- Prices as of ${escapeMd(etTime(folioprism.pricesAsOf ?? "unknown"))}`,
          `- Oldest fund holdings: ${folioprism.oldestFundHoldings ? `${escapeMd(folioprism.oldestFundHoldings.ticker)} (${escapeMd(folioprism.oldestFundHoldings.asOf)})` : "none"}`,
          `- Look-through coverage: ${pct(folioprism.lookThroughPct)}`,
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
