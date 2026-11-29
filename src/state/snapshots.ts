import { readdir, readFile, unlink } from "node:fs/promises";
import path from "node:path";
import * as z from "zod";
import { writeAtomic } from "./atomic.ts";

export const SNAPSHOT_VERSION = 1;
const KEEP = 12;
const FILE = /^snapshot-(\d{4}-\d{2}-\d{2})\.json$/;

const Percents = z.record(z.string(), z.string());
const Breakdown = z.object({ portfolio: Percents, benchmark: Percents.nullable() });

/** Percentages and tickers only; no amounts, no names. */
export const Snapshot = z.object({
  version: z.literal(SNAPSHOT_VERSION),
  date: z.string(),
  benchmark: z.string(),
  top10ConcentrationPct: z.string(),
  top50: z.array(z.object({ ticker: z.string(), pct: z.string() })),
  allocation: Breakdown,
  sectors: Breakdown,
  regions: Breakdown,
});
export type Snapshot = z.infer<typeof Snapshot>;

/** The previous snapshot, or why there is none to compare with. */
export interface Previous {
  snapshot: Snapshot | null;
  note: string | null;
}

const fileFor = (dir: string, date: string) => path.join(dir, `snapshot-${date}.json`);

async function dates(dir: string): Promise<string[]> {
  const names = await readdir(dir).catch(() => []);
  return names.flatMap((name) => FILE.exec(name)?.[1] ?? []).sort();
}

/** Save the snapshot for its ET date (a second run that day replaces it) and keep the newest 12. */
export async function saveSnapshot(dir: string, snapshot: Snapshot): Promise<void> {
  await writeAtomic(fileFor(dir, snapshot.date), `${JSON.stringify(snapshot, null, 2)}\n`);
  for (const old of (await dates(dir)).slice(0, -KEEP)) await unlink(fileFor(dir, old));
}

/**
 * The most recent snapshot strictly before `date`. A snapshot of another version is skipped with a note;
 * an unparseable or invalid file of the current version fails the run.
 */
export async function latestBefore(dir: string, date: string): Promise<Previous> {
  const earlier = (await dates(dir)).filter((d) => d < date);
  const latest = earlier.at(-1);
  if (!latest) return { snapshot: null, note: null };
  const file = fileFor(dir, latest);
  let raw: { version?: unknown };
  try {
    raw = JSON.parse(await readFile(file, "utf8"));
  } catch {
    throw new Error(`Snapshot ${path.basename(file)} is not valid JSON`);
  }
  if (raw.version !== SNAPSHOT_VERSION) {
    return { snapshot: null, note: `No comparable snapshot: ${path.basename(file)} is from another PrismBrief version.` };
  }
  const parsed = Snapshot.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Snapshot ${path.basename(file)} has an unexpected shape at ${parsed.error.issues[0]?.path.join(".")}`);
  }
  return { snapshot: parsed.data, note: null };
}
