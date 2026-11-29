import type { Config } from "./config.ts";
import { etDate, latestSunday, weeklyDue } from "./facts/dates.ts";
import type { Sleep } from "./grace.ts";
import type { Send } from "./notify/pushover.ts";
import { readRuns } from "./state/runs.ts";
import { runWeekly } from "./weekly.ts";

/** Run the weekly brief when it is due: none since the most recent Sunday 00:00 ET, or none at all. */
export async function runCatchUp(config: Config, now: Date = new Date(), send?: Send, sleep?: Sleep): Promise<number> {
  const { lastWeekly } = await readRuns(config.stateDir);
  const today = etDate(now);
  if (!weeklyDue(lastWeekly?.date ?? null, today)) {
    console.log(`Weekly brief for the week from ${latestSunday(today)} already exists; nothing to do.`);
    return 0;
  }
  return runWeekly(config, { dryRun: false, json: false }, now, send, sleep);
}
