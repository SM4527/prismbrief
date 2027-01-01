import type { BriefFacts } from "../facts/types.ts";
import { clusters, dataHealth, exposureMoved, footer, header, insiderBuys, pastSignals, yourRules } from "./sections.ts";

export interface RenderOptions {
  version: string;
  /** The configured gap threshold, shown when no sector or region gap passes it. */
  driftMinPp: string;
  /** Below this total weight (percent of portfolio) a stock's exposure shows as trace. */
  exposureMinPct: string;
}

/** The weekly brief as Markdown. Percentages are rounded to one decimal here and nowhere else. */
export function renderBrief(facts: BriefFacts, options: RenderOptions): string {
  const parts = [
    header(facts),
    insiderBuys(facts, options.exposureMinPct),
    clusters(facts, options.exposureMinPct),
    exposureMoved(facts, options.driftMinPp),
    yourRules(facts),
    pastSignals(facts),
    dataHealth(facts),
    footer(facts, options.version),
  ];
  return `${parts.join("\n\n")}\n`;
}
