import * as z from "zod";

/**
 * `structuredContent` of the prism-mcp tools PrismBrief uses, mirrored from prism-mcp's output schemas.
 * Objects are not strict, so a field added in prism-mcp never breaks a run. SignalPrism's
 * `value_usd` fields are public Form 4 amounts and are declared; FolioPrism schemas have no dollar fields.
 */

const AppStatus = z.object({
  app: z.string(),
  enabled: z.boolean(),
  baseUrl: z.string(),
  stack: z.enum(["sample", "personal"]),
  reachable: z.boolean(),
  tools: z.array(z.string()),
  lastPoll: z.string().nullable().optional(),
  pausedUntil: z.string().nullable().optional(),
  parseErrors: z.number().int().nullable().optional(),
});

export const PrismStatus = z.object({
  detail: z.enum(["percent", "full"]),
  apps: z.array(AppStatus),
});

const isoTime = z.iso.datetime({ offset: true });

export const SignalPrismStatus = z.object({
  reachable: z.boolean(),
  stack: z.enum(["sample", "personal"]).nullable(),
  lastPollAt: isoTime.nullable(),
  lastSuccessfulPollAt: isoTime.nullable(),
  parseErrorsTotal: z.number().int().nullable(),
  companiesWatched: z.number().int().nullable(),
  backoffUntil: isoTime.nullable(),
  lastError: z.string().nullable(),
  checkedAt: isoTime,
});

const heldVia = z.enum(["direct", "funds"]).nullable();

const Signal = z.object({
  ticker: z.string().nullable(),
  company: z.string().nullable(),
  insiders: z.array(z.string()),
  role: z.string(),
  value_usd: z.string(),
  pct_increase: z.string().nullable(),
  new_position: z.boolean(),
  txn_date: z.string(),
  filed_at: z.string(),
  score: z.number().int(),
  score_parts: z.array(z.object({ label: z.string(), points: z.number() })),
  badges: z.array(z.string()),
  held_via: heldVia,
  sec_url: z.string(),
  /** prism-mcp 0.5.0+: bought and sold the same day; never counted as a buy. */
  round_trip: z.boolean().optional(),
});

export const SignalsResult = z.object({
  as_of: z.string(),
  count: z.number().int(),
  truncated: z.boolean(),
  signals: z.array(Signal),
});

/**
 * The same tool read for past returns (prism-mcp 0.8.0+, SignalPrism 0.5.0+). Kept apart from `SignalsResult`, so a
 * problem in `returns` never touches this week's signals. `returns` is null for a signal that is not eligible.
 */
export const PastSignalsResult = z.object({
  truncated: z.boolean(),
  signals: z.array(
    z.object({
      ticker: z.string().nullable(),
      company: z.string().nullable(),
      round_trip: z.boolean().optional(),
      returns: z
        .object({
          benchmark: z.string(),
          horizons: z.array(
            z.object({
              days: z.number().int(),
              status: z.string(),
              excessPp: z.string().regex(/^-?\d+(\.\d+)?$/).nullable(),
            }),
          ),
        })
        .nullable()
        .optional(),
    }),
  ),
});

const Cluster = z.object({
  ticker: z.string().nullable(),
  company: z.string().nullable(),
  window_start: z.string(),
  window_end: z.string(),
  insider_count: z.number().int(),
  total_value_usd: z.string(),
  held_via: heldVia,
  members: z.array(z.object({ insider: z.string(), role: z.string(), value_usd: z.string(), txn_date: z.string() })),
});

export const ClustersResult = z.object({
  as_of: z.string(),
  clusters: z.array(Cluster),
});

const Fund = z.object({ ticker: z.string(), name: z.string(), portfolioPct: z.number() });

export const TopStocksResult = z.object({
  rows: z.array(z.object({ ticker: z.string(), name: z.string(), portfolioPct: z.number(), funds: z.array(Fund) })),
});

/** FolioPrism 1.5.0 omits `name` for tickers outside the top 50; PrismBrief never uses it. */
const ExposureFund = Fund.extend({ name: z.string().nullish() });

export const StockExposureResult = z.object({
  found: z.boolean(),
  ticker: z.string(),
  name: z.string().nullish(),
  portfolioPct: z.number().optional(),
  viaFunds: z.array(ExposureFund).optional(),
});

export const SummaryResult = z.object({
  name: z.string(),
  benchmark: z.string(),
  asOf: z.string().nullable(),
  holdings: z.array(
    z.object({
      ticker: z.string(),
      name: z.string(),
      weightPct: z.number().nullable(),
      priceKind: z.string(),
      stale: z.boolean(),
    }),
  ),
  top10ConcentrationPct: z.number(),
  staleTickers: z.array(z.string()),
  unpricedTickers: z.array(z.string()),
});

const Allocation = z.object({
  cash: z.number(),
  usStock: z.number(),
  nonUsStock: z.number(),
  bond: z.number(),
  other: z.number(),
});

const Breakdown = z.object({
  leaves: z.record(z.string(), z.number()),
  groups: z.record(z.string(), z.number()),
  notClassified: z.number(),
});

const sides = <T extends z.ZodType>(value: T) => z.object({ portfolio: value, benchmark: value.nullable() });

export const AllocationViewResult = z.object({ sections: z.object({ allocation: sides(Allocation) }) });
export const SectorsViewResult = z.object({ sections: z.object({ sectors: sides(Breakdown) }) });
export const RegionsViewResult = z.object({ sections: z.object({ regions: sides(Breakdown) }) });

const FundDate =z.object({ ticker: z.string(), asOf: z.string() });

export const DataQualityResult = z.object({
  pricesAsOf: z.string().nullable(),
  staleTickers: z.array(z.string()),
  unpricedTickers: z.array(z.string()),
  oldestFundHoldings: FundDate.nullable(),
  staleFundHoldings: z.array(FundDate),
  benchmarkHoldingsAsOf: z.string().nullable(),
  lookThroughPct: z.number(),
  equityLookThroughPct: z.number().nullable().optional(),
  fundCoveredPct: z.number(),
  unavailableFunds: z.array(z.string()),
});

const DriftRule = z.object({
  id: z.number().int(),
  type: z.string(),
  label: z.string(),
  status: z.enum(["ok", "breached", "unknown"]),
  reason: z.string().nullable(),
  base: z.string(),
  target: z.number(),
  actual: z.number().nullable(),
  lower: z.number().nullable(),
  upper: z.number(),
  recoveryMargin: z.number(),
  marginClamped: z.boolean(),
  recovering: z.boolean(),
  subjects: z.array(z.object({ ticker: z.string(), pct: z.number(), overCap: z.boolean() })),
});

/** Percentages only. Calling the tool updates FolioPrism's stored drift status (derived state). */
export const DriftResult = z.object({
  asOf: z.string(),
  priceTime: z.string().nullable(),
  coveragePct: z.number().nullable(),
  bandMode: z.string(),
  rules: z.array(DriftRule),
});

export type DriftRule = z.infer<typeof DriftRule>;
export type DriftResult = z.infer<typeof DriftResult>;
export type PastSignalsResult = z.infer<typeof PastSignalsResult>;
export type PrismStatus = z.infer<typeof PrismStatus>;
export type SignalPrismStatus = z.infer<typeof SignalPrismStatus>;
export type StockExposure = z.infer<typeof StockExposureResult>;
