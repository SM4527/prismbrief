import type { Config } from "./config.ts";
import type { RunLog } from "./log.ts";

export type Sleep = (ms: number) => Promise<void>;

export const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Failures that often just mean the machine woke a moment ago: prism-mcp or an app down, or SignalPrism not polling yet. */
export const isGraceCheck = (id: string): boolean => id === "prism-mcp" || id.endsWith("-reachable") || id === "signalprism-polling";

/**
 * Run `attempt`; while it reports failing grace check ids, wait `graceIntervalSec` and run it again, until
 * `graceMaxSec` has been waited. `attempt` gets the milliseconds waited so far. Only the check id and attempt number
 * are logged. Returns the last result, failing or not.
 */
export async function withGrace<T>(
  config: Config,
  log: RunLog,
  sleep: Sleep,
  attempt: (waitedMs: number) => Promise<T>,
  failing: (result: T) => string[],
): Promise<T> {
  const { graceIntervalSec, graceMaxSec } = config.watchdog;
  let waitedSec = 0;
  let result = await attempt(0);
  for (let n = 1; waitedSec + graceIntervalSec <= graceMaxSec; n++) {
    const ids = failing(result);
    if (ids.length === 0) break;
    for (const id of ids) log.line(`grace re-check ${id} attempt ${n}`);
    await sleep(graceIntervalSec * 1000);
    waitedSec += graceIntervalSec;
    result = await attempt(waitedSec * 1000);
  }
  return result;
}
