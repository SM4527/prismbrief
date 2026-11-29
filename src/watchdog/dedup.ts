import type { Runs } from "../state/runs.ts";
import type { CheckResult } from "./checks.ts";

const DAY_MS = 86_400_000;
/** Daily runs start a little under 24 hours apart, so an interval counts as elapsed one hour early. */
const TOLERANCE_MS = 3_600_000;

export interface Pending {
  result: CheckResult;
  kind: "failing" | "recovered";
}

/**
 * Decide what to push and the new failure state. A failing check pushes when it starts and again once its
 * interval has passed less one hour (24 hours, or `slowRepushDays` for slow checks); a recovery pushes once.
 * A check that was not evaluated keeps its state.
 */
export function decide(
  results: CheckResult[],
  failures: Runs["failures"],
  now: Date,
  slowRepushDays: number,
): { pushes: Pending[]; failures: Runs["failures"] } {
  const next = { ...failures };
  const pushes: Pending[] = [];
  for (const result of results) {
    const open = next[result.id];
    if (result.ok && open) {
      pushes.push({ result, kind: "recovered" });
      delete next[result.id];
    } else if (!result.ok) {
      const interval = (result.slow ? slowRepushDays : 1) * DAY_MS - TOLERANCE_MS;
      if (open && now.getTime() - Date.parse(open.lastPushedAt) < interval) continue;
      pushes.push({ result, kind: "failing" });
      next[result.id] = { since: open?.since ?? now.toISOString(), lastPushedAt: now.toISOString() };
    }
  }
  return { pushes, failures: next };
}
