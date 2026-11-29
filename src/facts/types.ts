/**
 * `BriefFacts`: everything the brief says, computed in code. Percentages are decimal strings.
 * `valueUsd` and `totalValueUsd` are public Form 4 amounts from SignalPrism; the portfolio has no amounts.
 */

export type HeldVia = "direct" | "funds" | null;

export type Exposure =
  | { state: "top50"; pct: string; viaFunds: { ticker: string; pct: string }[] }
  | { state: "below-top50" }
  | { state: "not-held" }
  | { state: "not-looked-up" };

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
  enteredTop25: string[];
  leftTop25: string[];
  enteredTop50: string[];
  leftTop50: string[];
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
    fundCoveredPct: string;
  } | null;
  signalprism: {
    lastPollAt: string | null;
    lastSuccessfulPollAt: string | null;
    parseErrorsTotal: number | null;
    lastError: string | null;
  } | null;
  warnings: string[];
}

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
  clusters: ClusterFact[] | null;
  /** Null on a first run, when no earlier snapshot is comparable, or when FolioPrism did not answer. */
  comparison: Comparison | null;
  /** Why there is no comparison, when that is not simply a first run. */
  comparisonNote: string | null;
  health: Health;
}
