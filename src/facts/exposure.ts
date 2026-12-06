import { SchemaError } from "../mcp/client.ts";
import type { StockExposure } from "../mcp/schemas.ts";
import { dec, str } from "./decimal.ts";
import type { Exposure, HeldVia } from "./types.ts";

export const MAX_EXPOSURE_CALLS = 20;
export const NOT_LOOKED_UP: Exposure = { state: "not-looked-up" };
const UNAVAILABLE: Exposure = { state: "unavailable" };

export interface Candidate {
  ticker: string | null;
  heldVia: HeldVia;
}

/** `found: false` only means outside FolioPrism's top 50, so `heldVia` decides between the two other states. */
function toExposure(result: StockExposure, heldVia: HeldVia): Exposure {
  if (result.found && result.portfolioPct !== undefined) {
    const viaFunds = (result.viaFunds ?? []).map((fund) => ({ ticker: fund.ticker, pct: str(dec(fund.portfolioPct)) }));
    return { state: "ranked", pct: str(dec(result.portfolioPct)), viaFunds };
  }
  return heldVia ? { state: "below-top50" } : { state: "not-held" };
}

/**
 * Look up exposure for the distinct tickers in the order given (highest-scored first), at most
 * MAX_EXPOSURE_CALLS of them. Tickers past the cap are absent from the map.
 */
export async function joinExposure(
  candidates: Candidate[],
  lookup: (ticker: string) => Promise<StockExposure>,
): Promise<Map<string, Exposure>> {
  const first = new Map<string, HeldVia>();
  for (const { ticker, heldVia } of candidates) if (ticker && !first.has(ticker)) first.set(ticker, heldVia);
  const found = new Map<string, Exposure>();
  for (const [ticker, heldVia] of [...first].slice(0, MAX_EXPOSURE_CALLS)) {
    found.set(ticker, toExposure(await lookup(ticker), heldVia));
  }
  return found;
}

/**
 * Like `joinExposure`, but a schema mismatch in the exposure tool does not fail the run: every candidate becomes
 * `unavailable` (the same tool would fail the same way) and `problems` gets one line for Data health.
 */
export async function joinExposureOrUnavailable(
  candidates: Candidate[],
  lookup: (ticker: string) => Promise<StockExposure>,
  problems: string[],
): Promise<Map<string, Exposure>> {
  try {
    return await joinExposure(candidates, lookup);
  } catch (error) {
    if (!(error instanceof SchemaError)) throw error;
    problems.push(`${error.message}; exposure unavailable this week.`);
    return new Map(candidates.flatMap(({ ticker }) => (ticker ? [[ticker, UNAVAILABLE] as const] : [])));
  }
}

export const exposureFor = (found: Map<string, Exposure>, ticker: string | null): Exposure =>
  (ticker && found.get(ticker)) || NOT_LOOKED_UP;

/** A held stock whose total weight (direct plus funds) is below the floor, `minPct` in percent of portfolio. */
export const isTrace = (exposure: Exposure, minPct: string): boolean => exposure.state === "ranked" && dec(exposure.pct).lt(minPct);
