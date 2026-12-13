import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { folioprismDrift, SchemaError, ToolError, ToolMissingError } from "../mcp/client.ts";
import type { DriftResult, DriftRule } from "../mcp/schemas.ts";
import type { DriftState } from "../state/drift.ts";
import { driftTransitions } from "../watchdog/drift.ts";
import { daysBetween, etDate } from "./dates.ts";
import type { DriftFacts, DriftRuleFact } from "./types.ts";

/**
 * The drift rules, or null when the tool is missing (an older prism-mcp, not a fault). A tool error or a bad shape
 * also gives null, with a line added to `problems` for Data health.
 */
export async function readDrift(client: Client, problems: string[]): Promise<DriftResult | null> {
  return folioprismDrift(client).catch((error: unknown) => {
    if (error instanceof ToolMissingError) return null;
    if (!(error instanceof ToolError || error instanceof SchemaError)) throw error;
    problems.push(`${error.message}; drift unavailable this week.`);
    return null;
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
