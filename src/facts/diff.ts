import type { Decimal } from "decimal.js";
import type { Snapshot } from "../state/snapshots.ts";
import { daysBetween } from "./dates.ts";
import { dec, str } from "./decimal.ts";
import type { Comparison, GapChange, Mover, RankChange } from "./types.ts";

const MAX_MOVERS = 5;
const LONG_GAP_DAYS = 21;
const TOP = 25;

export interface Thresholds {
  moverMinPp: string;
  driftMinPp: string;
  rankMinPlaces: number;
  maxClimbers: number;
  maxFallers: number;
}

type Breakdown = Snapshot["sectors"];

function movers(previous: Snapshot, current: Snapshot, min: Decimal): Mover[] {
  const before = new Map(previous.top50.map((row) => [row.ticker, row.pct]));
  const changes = current.top50.flatMap((row) => {
    const old = before.get(row.ticker);
    return old === undefined ? [] : [{ row, old, change: dec(row.pct).minus(old) }];
  });
  return changes
    .filter(({ change }) => change.abs().gte(min))
    .sort((a, b) => b.change.abs().comparedTo(a.change.abs()))
    .slice(0, MAX_MOVERS)
    .map(({ row, old, change }) => ({ ticker: row.ticker, previousPct: old, currentPct: row.pct, changePp: str(change) }));
}

/** Rank 1 = largest percentage; ties go to the ticker that sorts first. */
function ranks(snapshot: Snapshot): Map<string, number> {
  const sorted = [...snapshot.top50].sort((a, b) => dec(b.pct).comparedTo(a.pct) || a.ticker.localeCompare(b.ticker));
  return new Map(sorted.map((row, index) => [row.ticker, index + 1]));
}

/**
 * Ticker moves between ranks. Absent from the current top 50 means "left top 50", never a change to 0.
 * Climbers and fallers are tickers in both top 50s that moved at least `rankMinPlaces` places and are not already listed.
 */
function rankMoves(previous: Snapshot, current: Snapshot, limits: Pick<Thresholds, "rankMinPlaces" | "maxClimbers" | "maxFallers">) {
  const old = ranks(previous);
  const now = ranks(current);
  const oldPct = new Map(previous.top50.map((row) => [row.ticker, row.pct]));
  const nowPct = new Map(current.top50.map((row) => [row.ticker, row.pct]));
  const change = (ticker: string): RankChange => ({
    ticker,
    previousRank: old.get(ticker) ?? null,
    currentRank: now.get(ticker) ?? null,
    previousPct: oldPct.get(ticker) ?? null,
    currentPct: nowPct.get(ticker) ?? null,
  });
  const byRank = (list: [string, number][]) => list.sort((a, b) => a[1] - b[1]).map(([t]) => change(t));
  const enteredTop25 = byRank([...now].filter(([t, r]) => r <= TOP && (old.get(t) ?? Infinity) > TOP));
  const enteredTop50 = byRank([...now].filter(([t, r]) => !old.has(t) && r > TOP));
  const leftTop25 = byRank([...old].filter(([t, r]) => r <= TOP && (now.get(t) ?? 0) > TOP));
  const leftTop50 = byRank([...old].filter(([t]) => !now.has(t)));
  const listed = new Set([...enteredTop25, ...enteredTop50, ...leftTop25, ...leftTop50].map((c) => c.ticker));
  /** Places gained (positive) or lost (negative) by tickers in both top 50s. */
  const gained = (ticker: string): number => old.get(ticker)! - now.get(ticker)!;
  const both = [...now.keys()].filter((t) => old.has(t) && !listed.has(t));
  const top = (pick: (t: string) => number, max: number) =>
    both
      .filter((t) => pick(t) >= limits.rankMinPlaces)
      .sort((a, b) => pick(b) - pick(a) || a.localeCompare(b))
      .slice(0, max)
      .map(change);
  return {
    enteredTop25,
    enteredTop50,
    leftTop25,
    leftTop50,
    climbers: top(gained, limits.maxClimbers),
    fallers: top((t) => -gained(t), limits.maxFallers),
  };
}

function gapChanges(previous: Breakdown, current: Breakdown, min: Decimal): GapChange[] {
  if (!previous.benchmark || !current.benchmark) return [];
  const gap = (side: Breakdown, name: string) =>
    dec(side.portfolio[name] ?? "0").minus(side.benchmark?.[name] ?? "0");
  const names = new Set([...Object.keys(previous.portfolio), ...Object.keys(current.portfolio)]);
  return [...names]
    .map((name) => ({ name, before: gap(previous, name), now: gap(current, name) }))
    .map((gaps) => ({ ...gaps, change: gaps.now.minus(gaps.before) }))
    .filter(({ change }) => change.abs().gte(min))
    .sort((a, b) => b.change.abs().comparedTo(a.change.abs()))
    .map(({ name, before, now, change }) => ({
      name,
      previousGapPp: str(before),
      currentGapPp: str(now),
      changePp: str(change),
    }));
}

/** Week-over-week changes; gap changes are skipped when the benchmark changed. */
export function compare(previous: Snapshot, current: Snapshot, thresholds: Thresholds): Comparison {
  const moverMin = dec(thresholds.moverMinPp);
  const driftMin = dec(thresholds.driftMinPp);
  const sameBenchmark = previous.benchmark === current.benchmark;
  return {
    date: previous.date,
    longGap: daysBetween(previous.date, current.date) > LONG_GAP_DAYS,
    movers: movers(previous, current, moverMin),
    ...rankMoves(previous, current, thresholds),
    concentration: {
      previousPct: previous.top10ConcentrationPct,
      currentPct: current.top10ConcentrationPct,
      changePp: str(dec(current.top10ConcentrationPct).minus(previous.top10ConcentrationPct)),
    },
    sectorGaps: sameBenchmark ? gapChanges(previous.sectors, current.sectors, driftMin) : [],
    regionGaps: sameBenchmark ? gapChanges(previous.regions, current.regions, driftMin) : [],
    gapNote: sameBenchmark
      ? null
      : `Benchmark changed from ${previous.benchmark} to ${current.benchmark}; sector and region gap changes skipped.`,
  };
}
