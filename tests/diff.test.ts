import { describe, expect, it } from "vitest";
import { compare } from "../src/facts/diff.ts";
import { rows, snap } from "./snapshot-helper.ts";

const thresholds = { moverMinPp: "0.10", driftMinPp: "0.5", rankMinPlaces: 3, maxClimbers: 5, maxFallers: 3 };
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

/** A snapshot whose top 50 is `order`, first = largest; percentages fall by 1 from 100. */
const ordered = (order: string[], date = "2026-11-29") => snap({ date, top50: order.map((ticker, i) => ({ ticker, pct: String(100 - i) })) });
const names = (count: number) => rows(count).map((r) => r.ticker);
/** `order` with `ticker` moved to 1-based position `to`. */
const moved = (order: string[], ticker: string, to: number) => {
  const rest = order.filter((t) => t !== ticker);
  return [...rest.slice(0, to - 1), ticker, ...rest.slice(to - 1)];
};

describe("rank moves", () => {
  it("reports a ticker absent from the current top 50 as left top 50, never a move to 0", () => {
    const old = snap({ top50: rows(30) });
    const now = snap({ date: "2026-11-29", top50: rows(30).filter((r) => r.ticker !== "T40" && r.ticker !== "T28") });
    const result = compare(old, now, thresholds);
    expect(result.leftTop50).toEqual([{ ticker: "T28", previousRank: 28, currentRank: null, previousPct: "73", currentPct: null }]);
    expect(result.movers.map((m) => m.ticker)).not.toContain("T28");
  });

  it("separates top-25 and top-50 entries and exits, with ranks and percentages", () => {
    const old = snap({ top50: rows(30) });
    const swapped = rows(30).map((r) => (r.ticker === "T26" ? { ...r, pct: "76.5" } : r.ticker === "T25" ? { ...r, pct: "75.5" } : r));
    const now = snap({ date: "2026-11-29", top50: [...swapped.slice(0, 29), { ticker: "NEW", pct: "1" }] });
    const result = compare(old, now, thresholds);
    expect(result.enteredTop25).toEqual([{ ticker: "T26", previousRank: 26, currentRank: 25, previousPct: "75", currentPct: "76.5" }]);
    expect(result.leftTop25).toEqual([{ ticker: "T25", previousRank: 25, currentRank: 26, previousPct: "76", currentPct: "75.5" }]);
    expect(result.enteredTop50).toEqual([{ ticker: "NEW", previousRank: null, currentRank: 30, previousPct: null, currentPct: "1" }]);
    expect(result.leftTop50).toEqual([{ ticker: "T30", previousRank: 30, currentRank: null, previousPct: "71", currentPct: null }]);
  });

  it("has empty crossing lists when nothing crosses a cut-off", () => {
    const result = compare(ordered(names(40)), ordered(names(40)), thresholds);
    for (const list of [result.enteredTop25, result.leftTop25, result.enteredTop50, result.leftTop50, result.climbers, result.fallers]) {
      expect(list).toEqual([]);
    }
  });

  it("ranks by percentage, not array order, and breaks ties by ticker", () => {
    const old = snap({ top50: [{ ticker: "ZZZ", pct: "5" }, { ticker: "AAA", pct: "5" }, { ticker: "MMM", pct: "9" }] });
    const now = snap({ date: "2026-11-29", top50: [{ ticker: "MMM", pct: "9" }] });
    const { leftTop50 } = compare(old, now, thresholds);
    expect(leftTop50.map((c) => [c.ticker, c.previousRank])).toEqual([["AAA", 2], ["ZZZ", 3]]);
  });

  it("keeps a tied pair in the same order week to week, so a tie is not a move", () => {
    const tied = (date: string) => snap({ date, top50: [{ ticker: "ZZZ", pct: "5" }, { ticker: "AAA", pct: "5" }, ...rows(10).map((r, i) => ({ ...r, pct: String(4 - i * 0.1) }))] });
    const result = compare(tied("2026-11-22"), tied("2026-11-29"), thresholds);
    expect([result.climbers, result.fallers]).toEqual([[], []]);
  });
});

describe("climbers and fallers", () => {
  const base = names(40);

  it("includes a rise of exactly rankMinPlaces and drops one place fewer", () => {
    const climb = (places: number) => compare(ordered(base), ordered(moved(base, "T40", 40 - places)), thresholds).climbers;
    expect(tickers(climb(3))).toEqual(["T40"]);
    expect(climb(3)[0]).toMatchObject({ previousRank: 40, currentRank: 37, previousPct: "61", currentPct: "64" });
    expect(climb(2)).toEqual([]);
  });

  it("includes a fall of exactly rankMinPlaces and drops one place fewer", () => {
    const fall = (places: number) => compare(ordered(base), ordered(moved(base, "T10", 10 + places)), thresholds).fallers;
    expect(tickers(fall(3))).toEqual(["T10"]);
    expect(fall(3)[0]).toMatchObject({ previousRank: 10, currentRank: 13 });
    expect(fall(2)).toEqual([]);
  });

  it("honours a larger rankMinPlaces", () => {
    const now = ordered(moved(base, "T40", 35));
    expect(compare(ordered(base), now, { ...thresholds, rankMinPlaces: 6 }).climbers).toEqual([]);
    expect(tickers(compare(ordered(base), now, { ...thresholds, rankMinPlaces: 5 }).climbers)).toEqual(["T40"]);
  });

  /** T33..T39 each rise 7 places past T26..T32, which each fall 7; all other ranks are unchanged. */
  const swapBlocks = () => ordered([...base.slice(0, 25), ...base.slice(32, 39), ...base.slice(25, 32), base[39]!]);

  it("keeps at most 5 climbers; equal rises sort by ticker", () => {
    const { climbers } = compare(ordered(base), swapBlocks(), thresholds);
    expect(tickers(climbers)).toEqual(["T33", "T34", "T35", "T36", "T37"]);
    expect(climbers[0]).toMatchObject({ previousRank: 33, currentRank: 26 });
  });

  it("keeps at most 3 fallers; equal drops sort by ticker", () => {
    const { fallers } = compare(ordered(base), swapBlocks(), thresholds);
    expect(tickers(fallers)).toEqual(["T26", "T27", "T28"]);
  });

  it("honours maxClimbers and maxFallers", () => {
    const result = compare(ordered(base), swapBlocks(), { ...thresholds, maxClimbers: 2, maxFallers: 1 });
    expect([result.climbers.length, result.fallers.length]).toEqual([2, 1]);
  });

  it("never repeats a ticker already shown as entering or leaving a cut-off", () => {
    const result = compare(ordered(base), ordered(moved(base, "T40", 1)), thresholds);
    expect(tickers(result.enteredTop25)).toEqual(["T40"]);
    expect(result.climbers).toEqual([]);
    expect(result.fallers.map((c) => c.ticker)).not.toContain("T25");
    const listed = [...result.enteredTop25, ...result.enteredTop50, ...result.leftTop25, ...result.leftTop50, ...result.climbers, ...result.fallers].map((c) => c.ticker);
    expect(new Set(listed).size).toBe(listed.length);
  });

  it("does not count a new entry or a ticker that left as a climber or faller", () => {
    const now = ordered([...base.slice(0, 39), "NEW"]);
    const result = compare(ordered(base), now, thresholds);
    expect(tickers(result.enteredTop50)).toEqual(["NEW"]);
    expect(tickers(result.leftTop50)).toEqual(["T40"]);
    expect([result.climbers, result.fallers]).toEqual([[], []]);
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
