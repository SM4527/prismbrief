import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { folioprismDrift, ToolError } from "../mcp/client.ts";
import type { DriftResult, DriftRule } from "../mcp/schemas.ts";
import type { DriftState } from "../state/drift.ts";
import { driftTransitions } from "../watchdog/drift.ts";
import { daysBetween, etDate } from "./dates.ts";
import type { DriftFacts, DriftRuleFact } from "./types.ts";

/** The drift rules, or null when the tool is missing or errors (an older prism-mcp or FolioPrism). A bad shape still throws. */
export async function readDrift(client: Client): Promise<DriftResult | null> {
  return folioprismDrift(client).catch((error: unknown) => {
    if (error instanceof ToolError) return null;
    throw error;
  });
}

/**
 * Days breached count from the stored `breachedSince`; a rule the daily check has not seen yet counts from now,
 * so the order of the daily and weekly runs does not matter. The state is only read here, never written.
 */
export function buildDriftFacts(result: DriftResult, stored: DriftState, now: Date): DriftFacts {
  const { next } = driftTransitions(result, stored, now);
  const today = etDate(now);
  const fact = (rule: DriftRule): DriftRuleFact => {
    const since = next.rules[String(rule.id)]?.breachedSince;
    return {
      label: rule.label,
      recovering: rule.recovering,
      reason: rule.reason,
      overCapTickers: rule.subjects.filter((subject) => subject.overCap).map((subject) => subject.ticker),
      daysBreached: rule.status === "breached" && since ? daysBetween(etDate(new Date(since)), today) : null,
    };
  };
  const withStatus = (status: DriftRule["status"]) => result.rules.filter((rule) => rule.status === status);
  return {
    breached: withStatus("breached").map(fact),
    unknown: withStatus("unknown").map(fact),
    inRange: withStatus("ok").length,
    total: result.rules.length,
  };
}
