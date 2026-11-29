import type { Config } from "./config.ts";
import { connect } from "./mcp/client.ts";
import { startupGuards } from "./mcp/guards.ts";
import { readRuns } from "./state/runs.ts";

/** Start-up checks and a one-line summary per app. A refused guard throws ConfigError (exit 2). */
export async function runStatus(config: Config): Promise<number> {
  const client = await connect(config);
  try {
    const status = await startupGuards(client, config);
    console.log(`mode: ${config.mode}, detail: ${status.detail}`);
    for (const app of status.apps) {
      const state = !app.enabled ? "disabled" : app.reachable ? "reachable" : "not reachable";
      console.log(`${app.app}: ${state} (${app.stack} stack)`);
    }
    await printRuns(config);
    return 0;
  } finally {
    await client.close();
  }
}

/** Last runs and the failures the watchdog has pushed and not yet seen recover. */
async function printRuns(config: Config): Promise<void> {
  const runs = await readRuns(config.stateDir);
  console.log(`last weekly: ${runs.lastWeekly?.date ?? "never"}`);
  console.log(`last daily: ${runs.lastDaily?.date ?? "never"}`);
  const open = Object.entries(runs.failures);
  console.log(open.length === 0 ? "open failures: none" : "open failures:");
  for (const [id, failure] of open) console.log(`  ${id} since ${failure.since}${failure.lastPushedAt === null ? " (push suppressed)" : ""}`);
}
