/**
 * `BriefFacts`: everything the brief says, computed in code. Percentages are decimal strings.
 * `valueUsd` and `totalValueUsd` are public Form 4 amounts from SignalPrism; the portfolio has no amounts.
 */

export type HeldVia = "direct" | "funds" | null;

export type Exposure =
  | { state: "ranked"; pct: string; viaFunds: { ticker: string; pct: string }[] }
  | { state: "below-top50" }
  | { state: "not-held" }
  | { state: "not-looked-up" }
  /** The exposure tool answered in a shape PrismBrief does not understand. */
  | { state: "unavailable" };

export interface SignalFact {
  ticker: string | null;
  company: string | null;
  insiders: string[];
  role: string;
  valueUsd: string;
  pctIncrease: string | null;
  newPosition: boolean;
  txnDate: string;
  filedAt: string;
  score: number;
  scoreParts: { label: string; points: number }[];
  badges: string[];
  heldVia: HeldVia;
  secUrl: string;
  exposure: Exposure;
}

export interface ClusterFact {
  ticker: string | null;
  company: string | null;
  windowStart: string;
  windowEnd: string;
  insiderCount: number;
  totalValueUsd: string;
  heldVia: HeldVia;
  exposure: Exposure;
}

export interface Mover {
  ticker: string;
  previousPct: string;
  currentPct: string;
  changePp: string;
}

/** Rank 1 is the largest look-through weight; null means not in the top 50 (new or out). */
export interface RankChange {
  ticker: string;
  previousRank: number | null;
  currentRank: number | null;
  /** Look-through percentages from the two snapshots; null when out of that week's top 50. */
  previousPct: string | null;
  currentPct: string | null;
}

export interface GapChange {
  name: string;
  previousGapPp: string;
  currentGapPp: string;
  changePp: string;
}

export interface Comparison {
  date: string;
  longGap: boolean;
  movers: Mover[];
  enteredTop25: RankChange[];
  leftTop25: RankChange[];
  enteredTop50: RankChange[];
  leftTop50: RankChange[];
  /** The tickers that rose the most places within the top 50 (at least `rankMinPlaces`), not in the lists above. */
  climbers: RankChange[];
  /** The tickers that fell the most places within the top 50, same rules. */
  fallers: RankChange[];
  concentration: { previousPct: string; currentPct: string; changePp: string };
  sectorGaps: GapChange[];
  regionGaps: GapChange[];
  gapNote: string | null;
}

export interface Health {
  folioprism: {
    pricesAsOf: string | null;
    staleTickers: string[];
    unpricedTickers: string[];
    oldestFundHoldings: { ticker: string; asOf: string } | null;
    staleFundHoldings: { ticker: string; asOf: string }[];
    unavailableFunds: string[];
    lookThroughPct: string;
    /** Null: no stocks held. Undefined: older prism-mcp or FolioPrism. */
    equityLookThroughPct: string | null | undefined;
    fundCoveredPct: string;
    /** US plus non-US stock allocation; null when the allocation view was not read. */
    stockSharePct: string | null;
  } | null;
  signalprism: {
    lastPollAt: string | null;
    lastSuccessfulPollAt: string | null;
    parseErrorsTotal: number | null;
    lastError: string | null;
  } | null;
  warnings: string[];
}

/** A breached or unknown portfolio rule. Names, tickers and days only; no numbers. */
export interface DriftRuleFact {
  label: string;
  recovering: boolean;
  /** `stale_prices`, `low_coverage`, `no_data` for an unknown rule. */
  reason: string | null;
  overCapTickers: string[];
  /** Whole ET days since the breach started; 0 on the day it began. Null unless breached. */
  daysBreached: number | null;
}

export interface DriftFacts {
  breached: DriftRuleFact[];
  unknown: DriftRuleFact[];
  inRange: number;
  total: number;
}

export interface PastSummary {
  /** Median of (stock return minus benchmark return), in percentage points. */
  medianExcessPp: string;
  /** How many beat the benchmark. */
  beat: number;
}

/** Finished results at one horizon. A summary is null when there are too few results. */
export interface PastHorizon {
  days: number;
  signals: number;
  companies: number;
  bySignal: PastSummary | null;
  /** Each company counted once, by the median of its signals. */
  byCompany: PastSummary | null;
  /** The company with the most finished signals. */
  largestCompany: { name: string; signals: number } | null;
}

export type PastSignals =
  | { state: "ok"; benchmark: string; lookBackDays: number; truncated: boolean; horizons: PastHorizon[] }
  /** prism-mcp or SignalPrism is too old to send returns. */
  | { state: "unsupported" }
  /** The tool returned an error or a shape PrismBrief does not understand. */
  | { state: "unavailable" };

export interface BriefFacts {
  generatedAt: string;
  date: string;
  stack: "sample" | "personal";
  portfolioName: string | null;
  benchmark: string | null;
  signalDays: number;
  clusterDays: number;
  /** Null when SignalPrism did not answer. */
  signals: SignalFact[] | null;
  signalsTruncated: boolean;
  /** Signals SignalPrism flagged `round_trip`; left out of `signals`. */
  roundTripsExcluded: number;
  clusters: ClusterFact[] | null;
  /** Null when SignalPrism did not answer. */
  pastSignals: PastSignals | null;
  /** Null on a first run, when no earlier snapshot is comparable, or when FolioPrism did not answer. */
  comparison: Comparison | null;
  /** Why there is no comparison, when that is not simply a first run. */
  comparisonNote: string | null;
  /** Null when the drift tool is not available (prism-mcp before 0.4.0, FolioPrism before 1.4.0, or FolioPrism down). */
  drift: DriftFacts | null;
  health: Health;
}
