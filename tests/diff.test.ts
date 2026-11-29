import { describe, expect, it } from "vitest";
import { compare } from "../src/facts/diff.ts";
import { rows, snap } from "./snapshot-helper.ts";

const thresholds = { moverMinPp: "0.10", driftMinPp: "0.5", rankClimbMin: 5 };
const tickers = (list: { ticker: string }[]) => list.map((c) => c.ticker);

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
    expect(result.leftTop50).toEqual([{ ticker: "T28", previousRank: 28, currentRank: null }]);
    expect(result.movers.map((m) => m.ticker)).not.toContain("T28");
  });

  it("separates top-25 and top-50 entries and exits, with ranks", () => {
    const old = snap({ top50: rows(30) });
    const swapped = rows(30).map((r) => (r.ticker === "T26" ? { ...r, pct: "76.5" } : r.ticker === "T25" ? { ...r, pct: "75.5" } : r));
    const now = snap({ date: "2026-11-29", top50: [...swapped.slice(0, 29), { ticker: "NEW", pct: "1" }] });
    const result = compare(old, now, thresholds);
    expect(result.enteredTop25).toEqual([{ ticker: "T26", previousRank: 26, currentRank: 25 }]);
    expect(result.leftTop25).toEqual([{ ticker: "T25", previousRank: 25, currentRank: 26 }]);
    expect(result.enteredTop50).toEqual([{ ticker: "NEW", previousRank: null, currentRank: 30 }]);
    expect(result.leftTop50).toEqual([{ ticker: "T30", previousRank: 30, currentRank: null }]);
  });

  it("ranks by percentage, not array order, and breaks ties by ticker", () => {
    const old = snap({ top50: [{ ticker: "ZZZ", pct: "5" }, { ticker: "AAA", pct: "5" }, { ticker: "MMM", pct: "9" }] });
    const now = snap({ date: "2026-11-29", top50: [{ ticker: "MMM", pct: "9" }] });
    const { leftTop50 } = compare(old, now, thresholds);
    expect(leftTop50).toEqual([
      { ticker: "AAA", previousRank: 2, currentRank: null },
      { ticker: "ZZZ", previousRank: 3, currentRank: null },
    ]);
  });
});

describe("climbers", () => {
  /** 40 tickers; `riser` sits at rank 40 before and `places` higher after, everyone else shifts down one. */
  const climb = (places: number, min = 5) => {
    const old = snap({ top50: rows(40) });
    const others = rows(40).filter((r) => r.ticker !== "T40");
    const now = snap({ date: "2026-11-29", top50: [...others.slice(0, 40 - 1 - places), { ticker: "T40", pct: "0" }, ...others.slice(40 - 1 - places)] });
    const pcts = now.top50.map((r, i) => ({ ...r, pct: String(100 - i) }));
    return compare(old, { ...now, top50: pcts }, { ...thresholds, rankClimbMin: min });
  };

  it("includes a rise of exactly the minimum and drops one place fewer", () => {
    expect(climb(5).climbers).toEqual([{ ticker: "T40", previousRank: 40, currentRank: 35 }]);
    expect(climb(4).climbers).toEqual([]);
  });

  it("keeps at most 3, biggest rise first, and never repeats a listed ticker", () => {
    const old = snap({ top50: rows(50) });
    const names = rows(50).map((r) => r.ticker);
    const order = [...names.slice(0, 25), "T50", "T49", "T48", "T47", ...names.slice(25, 46)];
    const now = snap({ date: "2026-11-29", top50: order.map((ticker, i) => ({ ticker, pct: String(100 - i) })) });
    const result = compare(old, now, thresholds);
    expect(tickers(result.climbers)).toEqual(["T50", "T49", "T48"]);
    const listed = [...result.enteredTop25, ...result.enteredTop50, ...result.leftTop25, ...result.leftTop50, ...result.climbers].map((c) => c.ticker);
    expect(new Set(listed).size).toBe(listed.length);
  });

  it("leaves out a ticker already shown as entering the top 25", () => {
    const old = snap({ top50: rows(40) });
    const order = ["T40", ...rows(40).filter((r) => r.ticker !== "T40").map((r) => r.ticker)];
    const now = snap({ date: "2026-11-29", top50: order.map((ticker, i) => ({ ticker, pct: String(100 - i) })) });
    const result = compare(old, now, thresholds);
    expect(tickers(result.enteredTop25)).toEqual(["T40"]);
    expect(result.climbers).toEqual([]);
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
