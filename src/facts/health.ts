import type { DataQualityResult, SignalPrismStatus } from "../mcp/schemas.ts";
import type * as z from "zod";
import { daysBetween } from "./dates.ts";
import { dec, str } from "./decimal.ts";
import type { Health } from "./types.ts";

type Quality = z.infer<typeof DataQualityResult>;

const list = (label: string, items: string[]) => (items.length > 0 ? [`${label}: ${items.join(", ")}`] : []);

/**
 * A warning when the oldest fund holdings date is more than `maxDays` before `todayEt` (YYYY-MM-DD, America/New_York),
 * unless FolioPrism already lists that fund in `staleFundHoldings`. Shared by the brief and the watchdog.
 */
export function fundHoldingsWarning(quality: Quality, maxDays: number, todayEt: string): string | null {
  const oldest = quality.oldestFundHoldings;
  if (!oldest || quality.staleFundHoldings.some((fund) => fund.ticker === oldest.ticker)) return null;
  const age = daysBetween(oldest.asOf, todayEt);
  return age > maxDays ? `Oldest fund holdings are ${age} days old (${oldest.ticker}, ${oldest.asOf}); limit is ${maxDays} days.` : null;
}

/** Data health for the brief; `null` for an app that did not answer. Warnings are plain text. */
export function buildHealth(
  quality: Quality | null,
  signal: SignalPrismStatus | null,
  fundHoldings: { maxDays: number; todayEt: string },
): Health {
  const fundAge = quality && fundHoldingsWarning(quality, fundHoldings.maxDays, fundHoldings.todayEt);
  const warnings = [
    ...(quality
      ? [
          ...list("Stale prices", quality.staleTickers),
          ...list("Unpriced tickers", quality.unpricedTickers),
          ...list("Stale fund holdings", quality.staleFundHoldings.map((fund) => fund.ticker)),
          ...list("Funds without holdings data", quality.unavailableFunds),
          ...(fundAge ? [fundAge] : []),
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
