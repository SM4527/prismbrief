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
 *
 * A check with `suppressedBy` does not push while that failure is open: it is still recorded (with no push time),
 * so it shows in `runs.json` and `status`, and its recovery is silent because nothing was ever pushed for it.
 * `suppressed` lists those check ids, for the log.
 */
export function decide(
  results: CheckResult[],
  failures: Runs["failures"],
  now: Date,
  slowRepushDays: number,
): { pushes: Pending[]; failures: Runs["failures"]; suppressed: string[] } {
  const next = { ...failures };
  const pushes: Pending[] = [];
  const suppressed: string[] = [];
  for (const result of results) {
    const open = next[result.id];
    if (result.ok) {
      if (open) {
        if (open.lastPushedAt !== null) pushes.push({ result, kind: "recovered" });
        delete next[result.id];
      }
      continue;
    }
    if (result.suppressedBy && next[result.suppressedBy]) {
      next[result.id] = { since: open?.since ?? now.toISOString(), lastPushedAt: open?.lastPushedAt ?? null };
      suppressed.push(result.id);
      continue;
    }
    const interval = (result.slow ? slowRepushDays : 1) * DAY_MS - TOLERANCE_MS;
    if (open?.lastPushedAt && now.getTime() - Date.parse(open.lastPushedAt) < interval) continue;
    pushes.push({ result, kind: "failing" });
    next[result.id] = { since: open?.since ?? now.toISOString(), lastPushedAt: now.toISOString() };
  }
  return { pushes, failures: next, suppressed };
}
