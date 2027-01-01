import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Decimal } from "decimal.js";
import { SchemaError, signalprismPastSignals, ToolError } from "../mcp/client.ts";
import type { PastSignalsResult } from "../mcp/schemas.ts";
import { dec, str } from "./decimal.ts";
import type { PastHorizon, PastSignals, PastSummary } from "./types.ts";

/** SignalPrism's longest look-back; its price cache ends at about the same age. */
export const PAST_SIGNAL_DAYS = 400;
/** Fewer results than this show no median, the same limit as SignalPrism's Score check. */
export const MIN_RESULTS = 10;

interface Finished {
  /** The ticker, else the company name. */
  company: string;
  excess: Decimal;
}

/** The middle value, or the mean of the two middle ones. Needs at least one value. */
export function median(values: Decimal[]): Decimal {
  const sorted = [...values].sort((a, b) => a.cmp(b));
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : sorted[mid - 1]!.plus(sorted[mid]!).div(2);
}

/** Median and number above zero (beat the benchmark), or null when there are too few results to say anything. */
const summarize = (values: Decimal[]): PastSummary | null =>
  values.length < MIN_RESULTS ? null : { medianExcessPp: str(median(values)), beat: values.filter((value) => value.gt(0)).length };

function horizon(days: number, finished: Finished[]): PastHorizon {
  const byCompany = new Map<string, Decimal[]>();
  for (const { company, excess } of finished) byCompany.set(company, [...(byCompany.get(company) ?? []), excess]);
  const [largest] = [...byCompany].sort(([a, x], [b, y]) => y.length - x.length || (a < b ? -1 : 1));
  return {
    days,
    signals: finished.length,
    companies: byCompany.size,
    bySignal: summarize(finished.map(({ excess }) => excess)),
    byCompany: summarize([...byCompany.values()].map(median)),
    largestCompany: largest ? { name: largest[0], signals: largest[1].length } : null,
  };
}

/**
 * How finished signals did against the benchmark, per horizon. Signals in one company share most of their price
 * moves, so each horizon also counts every company once, by its median. Round trips, signals without returns and
 * unfinished horizons are left out.
 */
export function buildPastSignals(result: PastSignalsResult): PastSignals {
  const { signals, truncated } = result;
  if (signals.length > 0 && signals.every((signal) => signal.returns === undefined)) return { state: "unsupported" };
  const finished = new Map<number, Finished[]>();
  let benchmark: string | null = null;
  for (const signal of signals) {
    if (signal.round_trip || !signal.returns) continue;
    benchmark ??= signal.returns.benchmark;
    for (const { days, status, excessPp } of signal.returns.horizons) {
      const list = finished.get(days) ?? [];
      if (status === "ok" && excessPp !== null) list.push({ company: signal.ticker ?? signal.company ?? "no ticker", excess: dec(excessPp) });
      finished.set(days, list);
    }
  }
  return {
    state: "ok",
    benchmark: benchmark ?? "the benchmark",
    lookBackDays: PAST_SIGNAL_DAYS,
    truncated,
    horizons: [...finished].sort(([a], [b]) => a - b).map(([days, list]) => horizon(days, list)),
  };
}

/**
 * Background, not this week's news, so a tool error or a bad shape blanks only this section, with a line added to
 * `problems` for Data health. Timeouts and a dead prism-mcp still fail the run.
 */
export async function readPastSignals(client: Client, problems: string[]): Promise<PastSignals> {
  try {
    return buildPastSignals(await signalprismPastSignals(client, PAST_SIGNAL_DAYS));
  } catch (error) {
    if (!(error instanceof ToolError || error instanceof SchemaError)) throw error;
    problems.push("Past signal returns unavailable this week.");
    return { state: "unavailable" };
  }
}
