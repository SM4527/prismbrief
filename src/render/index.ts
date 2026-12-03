import type { BriefFacts } from "../facts/types.ts";
import { clusters, dataHealth, exposureMoved, footer, header, insiderBuys, yourRules } from "./sections.ts";

export interface RenderOptions {
  version: string;
  /** The configured gap threshold, shown when no sector or region gap passes it. */
  driftMinPp: string;
}

/** The weekly brief as Markdown. Percentages are rounded to one decimal here and nowhere else. */
export function renderBrief(facts: BriefFacts, options: RenderOptions): string {
  const parts = [
    header(facts),
    insiderBuys(facts),
    clusters(facts),
    exposureMoved(facts, options.driftMinPp),
    yourRules(facts),
    dataHealth(facts),
    footer(facts, options.version),
  ];
  return `${parts.join("\n\n")}\n`;
}
