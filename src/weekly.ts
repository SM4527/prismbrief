import type { Config } from "./config.ts";
import { buildFacts } from "./facts/build.ts";
import { etDate } from "./facts/dates.ts";
import { connect } from "./mcp/client.ts";
import { latestBefore } from "./state/snapshots.ts";

/** Build the weekly facts and print them as JSON. Writes nothing, so it never saves a snapshot. */
export async function runWeeklyDryRun(config: Config, now: Date = new Date()): Promise<number> {
  const previous = await latestBefore(config.stateDir, etDate(now));
  const client = await connect(config);
  try {
    const { facts } = await buildFacts(client, config, now, previous);
    console.log(JSON.stringify(facts, null, 2));
    return 0;
  } finally {
    await client.close();
  }
}
