import { readFile } from "node:fs/promises";
import path from "node:path";
import * as z from "zod";
import { writeAtomic } from "./atomic.ts";

const FILE = "runs.json";

const Success = z.object({ at: z.string(), date: z.string() });

/** A failing check: when it started and when it was last pushed (null while its push is suppressed). */
const Failure = z.object({ since: z.string(), lastPushedAt: z.string().nullable() });

/** The id under which a failed weekly run is recorded in `failures`. */
export const WEEKLY_RUN_ID = "weekly-run";

/** Run history and watchdog state. Check ids, timestamps and counts only. */
export const Runs = z.object({
  version: z.literal(1),
  lastWeekly: Success.nullable(),
  lastDaily: Success.nullable(),
  lastParseErrorCount: z.number().int().nullable(),
  failures: z.record(z.string(), Failure),
});
export type Runs = z.infer<typeof Runs>;

export const emptyRuns = (): Runs => ({ version: 1, lastWeekly: null, lastDaily: null, lastParseErrorCount: null, failures: {} });

/** `runs.json` from the state folder; empty when there is none yet. */
export async function readRuns(dir: string): Promise<Runs> {
  const text = await readFile(path.join(dir, FILE), "utf8").catch(() => null);
  return text === null ? emptyRuns() : Runs.parse(JSON.parse(text));
}

export const writeRuns = (dir: string, runs: Runs): Promise<void> =>
  writeAtomic(path.join(dir, FILE), `${JSON.stringify(runs, null, 2)}\n`);
