import { runCatchUp } from "./catchup.ts";
import type { Config } from "./config.ts";
import { runDaily, type DailyOptions } from "./daily.ts";
import type { Send } from "./notify/pushover.ts";

/**
 * The daily task: watchdog checks first, then catch-up, so a failed or missed weekly brief is retried the next
 * morning. A dry run only checks. The exit code is the larger of the two.
 */
export async function runDailyTask(config: Config, options: DailyOptions, now: Date = new Date(), send?: Send): Promise<number> {
  const watchdog = await runDaily(config, options, now, send);
  if (options.dryRun) return watchdog;
  return Math.max(watchdog, await runCatchUp(config, now, send));
}
