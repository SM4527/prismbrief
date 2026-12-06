import type { DataQualityResult, SignalPrismStatus } from "../mcp/schemas.ts";
import type * as z from "zod";
import { daysBetween } from "./dates.ts";
import { Decimal } from "decimal.js";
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

/** A warning when `label` coverage is below `min` (a decimal string). Shown rounded down so it never reads as the limit. */
export function coverageWarning(coveragePct: number, min: string, label = "Look-through coverage"): string | null {
  const coverage = dec(coveragePct);
  if (coverage.gte(min)) return null;
  return `${label} is ${coverage.toDecimalPlaces(1, Decimal.ROUND_DOWN).toFixed(1)}%; below ${min}%`;
}

const STALE_HINT = " (equity coverage needs prism-mcp 0.4.1+ and FolioPrism 1.4.0+)";

/**
 * Coverage warning on equity look-through. Null (no stocks held) never warns. A missing field (older prism-mcp or
 * FolioPrism) falls back to whole-portfolio coverage with a hint about the versions needed.
 */
export function equityCoverageWarning(quality: Quality, min: string): string | null {
  const equity = quality.equityLookThroughPct;
  if (equity === null) return null;
  if (equity !== undefined) return coverageWarning(equity, min, "Equity look-through coverage");
  const fallback = coverageWarning(quality.lookThroughPct, min);
  return fallback && fallback + STALE_HINT;
}

/** US plus non-US stock allocation, in percent of portfolio (decimal string). */
export const stockSharePct = (portfolio: { usStock: number; nonUsStock: number }): string => str(dec(portfolio.usStock).plus(portfolio.nonUsStock));

/** Data health for the brief; `null` for an app that did not answer. Warnings are plain text. */
export function buildHealth(
  quality: Quality | null,
  signal: SignalPrismStatus | null,
  limits: { maxDays: number; todayEt: string; minLookThroughPct: string },
  stockShare: string | null = null,
): Health {
  const fundAge = quality && fundHoldingsWarning(quality, limits.maxDays, limits.todayEt);
  const coverage = quality && equityCoverageWarning(quality, limits.minLookThroughPct);
  const warnings = [
    ...(quality
      ? [
          ...list("Stale prices", quality.staleTickers),
          ...list("Unpriced tickers", quality.unpricedTickers),
          ...list("Stale fund holdings", quality.staleFundHoldings.map((fund) => fund.ticker)),
          ...list("Funds without holdings data", quality.unavailableFunds),
          ...(fundAge ? [fundAge] : []),
          ...(coverage ? [coverage] : []),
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
      equityLookThroughPct: quality.equityLookThroughPct == null ? quality.equityLookThroughPct : str(dec(quality.equityLookThroughPct)),
      fundCoveredPct: str(dec(quality.fundCoveredPct)),
      stockSharePct: stockShare,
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
