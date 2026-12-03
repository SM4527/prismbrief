import { readFile } from "node:fs/promises";
import path from "node:path";
import * as z from "zod";
import { writeAtomic } from "./atomic.ts";

const FILE = "drift-status.json";

const StoredRule = z.object({
  status: z.enum(["ok", "breached"]),
  /** ISO time the rule went breached; null while ok. */
  breachedSince: z.string().nullable(),
  label: z.string(),
});

/** Last-seen status per drift rule id (never `unknown`). Labels and times only, no numbers or tickers. */
export const DriftState = z.object({
  version: z.literal(1),
  rules: z.record(z.string(), StoredRule),
});
export type DriftState = z.infer<typeof DriftState>;
export type StoredRule = z.infer<typeof StoredRule>;

export const emptyDriftState = (): DriftState => ({ version: 1, rules: {} });

/** `drift-status.json` from the state folder; empty when there is none yet. */
export async function readDriftState(dir: string): Promise<DriftState> {
  const text = await readFile(path.join(dir, FILE), "utf8").catch(() => null);
  return text === null ? emptyDriftState() : DriftState.parse(JSON.parse(text));
}

export const writeDriftState = (dir: string, state: DriftState): Promise<void> =>
  writeAtomic(path.join(dir, FILE), `${JSON.stringify(state, null, 2)}\n`);
