import type { DriftResult, DriftRule } from "../mcp/schemas.ts";
import type { DriftState } from "../state/drift.ts";

export interface DriftTransitions {
  /** Rules that just went breached (or are breached with no stored state). */
  breached: DriftRule[];
  /** Rules that just went back to ok, under their current label. */
  recovered: DriftRule[];
  next: DriftState;
}

/**
 * Compare the rules with the last-seen state. A breach pushes once, a return to ok pushes once; a rule that stays
 * breached (recovering or not) is silent. `unknown` neither pushes nor changes the stored status, so
 * breached, unknown, ok is one recovery and breached, unknown, breached is none. A rule that no longer exists is
 * dropped silently. With no stored state, current breaches are new and ok rules become the baseline.
 */
export function driftTransitions(result: DriftResult, stored: DriftState, now: Date): DriftTransitions {
  const breached: DriftRule[] = [];
  const recovered: DriftRule[] = [];
  const rules: DriftState["rules"] = {};
  for (const rule of result.rules) {
    const key = String(rule.id);
    const before = stored.rules[key];
    if (rule.status === "unknown") {
      if (before) rules[key] = before;
    } else if (rule.status === "breached") {
      const since = before?.status === "breached" ? before.breachedSince : now.toISOString();
      if (before?.status !== "breached") breached.push(rule);
      rules[key] = { status: "breached", breachedSince: since, label: rule.label };
    } else {
      if (before?.status === "breached") recovered.push(rule);
      rules[key] = { status: "ok", breachedSince: null, label: rule.label };
    }
  }
  return { breached, recovered, next: { version: 1, rules } };
}
