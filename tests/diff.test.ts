import { describe, expect, it } from "vitest";
import { compare } from "../src/facts/diff.ts";
import { rows, snap } from "./snapshot-helper.ts";

const thresholds = { moverMinPp: "0.10", driftMinPp: "0.5" };

describe("movers", () => {
  const previous = snap({ top50: [{ ticker: "AAA", pct: "10" }, { ticker: "BBB", pct: "5" }, { ticker: "CCC", pct: "3" }] });

  it("keeps a change exactly at the threshold and drops one just under it", () => {
    const current = snap({
      date: "2026-11-29",
      top50: [{ ticker: "AAA", pct: "10.1" }, { ticker: "BBB", pct: "5.09" }, { ticker: "CCC", pct: "3" }],
    });
    const { movers } = compare(previous, current, thresholds);
    expect(movers).toEqual([{ ticker: "AAA", previousPct: "10", currentPct: "10.1", changePp: "0.1" }]);
  });

  it("returns at most 5, largest absolute change first", () => {
    const old = snap({ top50: Array.from({ length: 7 }, (_, i) => ({ ticker: `S${i}`, pct: "10" })) });
    const now = snap({ date: "2026-11-29", top50: Array.from({ length: 7 }, (_, i) => ({ ticker: `S${i}`, pct: String(10 + (i % 2 ? -(i + 1) : i + 1)) })) });
    const { movers } = compare(old, now, thresholds);
    expect(movers.map((m) => m.ticker)).toEqual(["S6", "S5", "S4", "S3", "S2"]);
  });

  it("is exact where JS numbers are not", () => {
    const old = snap({ top50: [{ ticker: "AAA", pct: "0.1" }] });
    const now = snap({ date: "2026-11-29", top50: [{ ticker: "AAA", pct: "0.4" }] });
    expect(compare(old, now, thresholds).movers[0]?.changePp).toBe("0.3");
  });
});

describe("rank moves", () => {
  it("reports a ticker absent from the current top 50 as left top 50, never a move to 0", () => {
    const old = snap({ top50: rows(30) });
    const now = snap({ date: "2026-11-29", top50: rows(30).filter((r) => r.ticker !== "T40" && r.ticker !== "T28") });
    const result = compare(old, now, thresholds);
    expect(result.leftTop50).toEqual(["T28"]);
    expect(result.movers.map((m) => m.ticker)).not.toContain("T28");
  });

  it("separates top-25 and top-50 entries and exits", () => {
    const old = snap({ top50: rows(30) });
    const swapped = [...rows(30)];
    [swapped[24], swapped[25]] = [swapped[25]!, swapped[24]!];
    const now = snap({ date: "2026-11-29", top50: [...swapped.slice(0, 29), { ticker: "NEW", pct: "1" }] });
    const result = compare(old, now, thresholds);
    expect(result.enteredTop25).toEqual(["T26"]);
    expect(result.leftTop25).toEqual(["T25"]);
    expect(result.enteredTop50).toEqual(["NEW"]);
    expect(result.leftTop50).toEqual(["T30"]);
  });
});

describe("gaps and concentration", () => {
  it("reports gap changes at or above the drift threshold with the right sign", () => {
    const now = snap({
      date: "2026-11-29",
      sectors: { portfolio: { technology: "50.2", energy: "3.5" }, benchmark: { technology: "38.2", energy: "3.9" } },
    });
    const { sectorGaps, concentration } = compare(snap(), now, thresholds);
    expect(sectorGaps).toEqual([{ name: "technology", previousGapPp: "11", currentGapPp: "12", changePp: "1" }]);
    expect(concentration.changePp).toBe("0");
  });

  it("skips gap changes with a note when the benchmark changed", () => {
    const now = snap({ date: "2026-11-29", benchmark: "VTI", sectors: { portfolio: { technology: "60" }, benchmark: { technology: "38.2" } } });
    const result = compare(snap(), now, thresholds);
    expect(result.sectorGaps).toEqual([]);
    expect(result.regionGaps).toEqual([]);
    expect(result.gapNote).toBe("Benchmark changed from SPY to VTI; sector and region gap changes skipped.");
  });
});

describe("comparison date", () => {
  it("flags a gap of more than 21 days", () => {
    expect(compare(snap({ date: "2026-11-01" }), snap({ date: "2026-11-23" }), thresholds).longGap).toBe(true);
    expect(compare(snap({ date: "2026-11-02" }), snap({ date: "2026-11-23" }), thresholds).longGap).toBe(false);
  });
});
