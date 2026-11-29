import { runCatchUp } from "./catchup.ts";
import type { Config } from "./config.ts";
import type { Sleep } from "./grace.ts";
import { runDaily, type DailyOptions } from "./daily.ts";
import type { Send } from "./notify/pushover.ts";

/**
 * The one scheduled task. A due weekly brief is caught up first (a missed or failed Sunday is retried the next
 * morning), then the watchdog checks run, so "brief missing" is judged after the retry. A dry run only checks.
 * The exit code is the larger of the two.
 */
export async function runDailyTask(config: Config, options: DailyOptions, now: Date = new Date(), send?: Send, sleep?: Sleep): Promise<number> {
  const catchUp = options.dryRun ? 0 : await runCatchUp(config, now, send, sleep);
  return Math.max(catchUp, await runDaily(config, options, now, send, sleep));
}
