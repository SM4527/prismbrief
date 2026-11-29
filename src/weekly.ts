import path from "node:path";
import type { Config } from "./config.ts";
import { buildFacts } from "./facts/build.ts";
import { etDate } from "./facts/dates.ts";
import { connect } from "./mcp/client.ts";
import { renderBrief } from "./render/index.ts";
import { writeAtomic } from "./state/atomic.ts";
import { latestBefore, saveSnapshot } from "./state/snapshots.ts";
import { VERSION } from "./version.ts";

export interface WeeklyOptions {
  dryRun: boolean;
  json: boolean;
}

/** File names use the local date (the ET date is in the brief itself). */
const LOCAL_DATE = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" });

/**
 * Build the weekly facts and render the brief. A dry run prints it (or the facts with `json`) and writes nothing.
 * Otherwise both files are written atomically, then the snapshot is saved, so a failed write never advances the baseline.
 */
export async function runWeekly(config: Config, options: WeeklyOptions, now: Date = new Date()): Promise<number> {
  const previous = await latestBefore(config.stateDir, etDate(now));
  const client = await connect(config);
  try {
    const { facts, snapshot } = await buildFacts(client, config, now, previous);
    if (options.dryRun) {
      console.log(options.json ? JSON.stringify(facts, null, 2) : renderBrief(facts, { version: VERSION, driftMinPp: config.weekly.driftMinPp }));
      return 0;
    }
    const brief = renderBrief(facts, { version: VERSION, driftMinPp: config.weekly.driftMinPp });
    await writeAtomic(path.join(config.briefDir, `${LOCAL_DATE.format(now)}-weekly.md`), brief);
    await writeAtomic(path.join(config.briefDir, "latest.md"), brief);
    if (snapshot) await saveSnapshot(config.stateDir, snapshot);
    console.log(`Brief written to ${config.briefDir}`);
    return 0;
  } finally {
    await client.close();
  }
}
