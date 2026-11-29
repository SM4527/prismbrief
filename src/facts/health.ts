import type { DataQualityResult, SignalPrismStatus } from "../mcp/schemas.ts";
import type * as z from "zod";
import { dec, str } from "./decimal.ts";
import type { Health } from "./types.ts";

type Quality = z.infer<typeof DataQualityResult>;

const list = (label: string, items: string[]) => (items.length > 0 ? [`${label}: ${items.join(", ")}`] : []);

/** Data health for the brief; `null` for an app that did not answer. Warnings are plain text. */
export function buildHealth(quality: Quality | null, signal: SignalPrismStatus | null): Health {
  const warnings = [
    ...(quality
      ? [
          ...list("Stale prices", quality.staleTickers),
          ...list("Unpriced tickers", quality.unpricedTickers),
          ...list("Stale fund holdings", quality.staleFundHoldings.map((fund) => fund.ticker)),
          ...list("Funds without holdings data", quality.unavailableFunds),
        ]
      : ["FolioPrism did not answer."]),
    ...(signal
      ? [
          ...(signal.lastSuccessfulPollAt ? [] : ["SignalPrism has no successful poll yet."]),
          ...(signal.lastError ? [`SignalPrism last error: ${signal.lastError}`] : []),
        ]
      : ["SignalPrism did not answer."]),
  ];
  return {
    folioprism: quality && {
      pricesAsOf: quality.pricesAsOf,
      staleTickers: quality.staleTickers,
      unpricedTickers: quality.unpricedTickers,
      oldestFundHoldings: quality.oldestFundHoldings,
      staleFundHoldings: quality.staleFundHoldings,
      unavailableFunds: quality.unavailableFunds,
      lookThroughPct: str(dec(quality.lookThroughPct)),
      fundCoveredPct: str(dec(quality.fundCoveredPct)),
    },
    signalprism: signal && {
      lastPollAt: signal.lastPollAt,
      lastSuccessfulPollAt: signal.lastSuccessfulPollAt,
      parseErrorsTotal: signal.parseErrorsTotal,
      lastError: signal.lastError,
    },
    warnings,
  };
}
