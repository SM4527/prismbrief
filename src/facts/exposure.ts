import type { StockExposure } from "../mcp/schemas.ts";
import { dec, str } from "./decimal.ts";
import type { Exposure, HeldVia } from "./types.ts";

export const MAX_EXPOSURE_CALLS = 20;
export const NOT_LOOKED_UP: Exposure = { state: "not-looked-up" };

export interface Candidate {
  ticker: string | null;
  heldVia: HeldVia;
}

/** `found: false` only means outside FolioPrism's top 50, so `heldVia` decides between the two other states. */
function toExposure(result: StockExposure, heldVia: HeldVia): Exposure {
  if (result.found && result.portfolioPct !== undefined) {
    const viaFunds = (result.viaFunds ?? []).map((fund) => ({ ticker: fund.ticker, pct: str(dec(fund.portfolioPct)) }));
    return { state: "top50", pct: str(dec(result.portfolioPct)), viaFunds };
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

export const exposureFor = (found: Map<string, Exposure>, ticker: string | null): Exposure =>
  (ticker && found.get(ticker)) || NOT_LOOKED_UP;
