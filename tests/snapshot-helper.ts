import type { Snapshot } from "../src/state/snapshots.ts";

/** A small snapshot with overrides, for diff and snapshot-store tests. */
export function snap(overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    version: 1,
    date: "2026-11-22",
    benchmark: "SPY",
    top10ConcentrationPct: "38.31",
    top50: [
      { ticker: "AAA", pct: "10" },
      { ticker: "BBB", pct: "5" },
    ],
    allocation: { portfolio: { cash: "1" }, benchmark: { cash: "1" } },
    sectors: { portfolio: { technology: "49.2", energy: "3.4" }, benchmark: { technology: "38.2", energy: "3.9" } },
    regions: { portfolio: { americas: "98.1" }, benchmark: { americas: "97.5" } },
    ...overrides,
  };
}

/** `count` rows named T1..Tn with falling percentages. */
export const rows = (count: number) => Array.from({ length: count }, (_, i) => ({ ticker: `T${i + 1}`, pct: String(100 - i) }));
