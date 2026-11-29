import type { Config } from "./config.ts";
import { daysBetween, etDate } from "./facts/dates.ts";
import { readRuns } from "./state/runs.ts";
import { runWeekly } from "./weekly.ts";
import type { Send } from "./notify/pushover.ts";

const MAX_AGE_DAYS = 7;

/** Run the weekly brief when the last successful one is more than 7 days old, or there has been none. */
export async function runCatchUp(config: Config, now: Date = new Date(), send?: Send): Promise<number> {
  const { lastWeekly } = await readRuns(config.stateDir);
  const age = lastWeekly ? daysBetween(lastWeekly.date, etDate(now)) : null;
  if (age !== null && age <= MAX_AGE_DAYS) {
    console.log(`Last weekly brief is ${age} days old; nothing to do.`);
    return 0;
  }
  return runWeekly(config, { dryRun: false, json: false }, now, send);
}
