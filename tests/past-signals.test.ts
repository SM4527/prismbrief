import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import { buildPastSignals, median } from "../src/facts/past-signals.ts";
import type { BriefFacts, PastSignals } from "../src/facts/types.ts";
import type { PastSignalsResult } from "../src/mcp/schemas.ts";
import { pastSignals } from "../src/render/sections.ts";

type Signal = PastSignalsResult["signals"][number];

/** A signal with a finished 30-day result; `null` is still pending. */
const signal = (ticker: string | null, excessPp: string | null, overrides: Partial<Signal> = {}): Signal => ({
  ticker,
  company: null,
  returns: { benchmark: "SPY", horizons: [{ days: 30, status: excessPp === null ? "pending" : "ok", excessPp }] },
  ...overrides,
});
const build = (signals: Signal[], truncated = false) => buildPastSignals({ truncated, signals });
const first = (signals: Signal[]) => {
  const past = build(signals);
  if (past.state !== "ok") throw new Error(past.state);
  return past.horizons[0]!;
};
const many = (n: number, excessPp: string) => Array.from({ length: n }, (_, i) => signal(`CO${i}`, excessPp));
const render = (past: PastSignals | null) => pastSignals({ pastSignals: past } as BriefFacts);

describe("median", () => {
  const of = (...values: string[]) => median(values.map((v) => new Decimal(v))).toFixed();
  it("takes the middle value, or the mean of the two middle ones, by number and not by text", () => {
    expect(of("10", "9", "-2")).toBe("9");
    expect(of("10", "0.1", "0.2", "-5")).toBe("0.15");
  });
});

describe("buildPastSignals", () => {
  it("counts each company once, so a company with many signals cannot decide the result", () => {
    const h = first([...many(10, "-1"), ...Array.from({ length: 15 }, () => signal("BIG", "8"))]);
    expect(h).toMatchObject({ signals: 25, companies: 11, largestCompany: { name: "BIG", signals: 15 } });
    expect(h.bySignal).toEqual({ medianExcessPp: "8", beat: 15 });
    expect(h.byCompany).toEqual({ medianExcessPp: "-1", beat: 1 });
  });

  it("needs 10 results for a median: 9 is too few, and zero excess is not a win", () => {
    expect(first(many(9, "1")).bySignal).toBeNull();
    expect(first(many(10, "0")).bySignal).toEqual({ medianExcessPp: "0", beat: 0 });
  });

  it("leaves out pending, unavailable, ineligible and round-trip signals", () => {
    const unavailable = signal("U", null, { returns: { benchmark: "SPY", horizons: [{ days: 30, status: "unavailable", excessPp: null }] } });
    const h = first([signal("A", "1"), signal("P", null), unavailable, signal("N", null, { returns: null }), signal("R", "5", { round_trip: true })]);
    expect(h).toMatchObject({ signals: 1, companies: 1 });
  });

  it("falls back to the company name without a ticker", () => {
    expect(first([signal(null, "1", { company: "One" }), signal(null, "1", { company: "Two" })]).companies).toBe(2);
  });

  it("sorts horizons shortest first and keeps one with nothing finished", () => {
    const returns = { benchmark: "SPY", horizons: [{ days: 90, status: "pending", excessPp: null }, { days: 30, status: "ok", excessPp: "1" }] };
    const past = build([signal("A", null, { returns })]);
    expect(past.state === "ok" && past.horizons.map((h) => [h.days, h.signals])).toEqual([[30, 1], [90, 0]]);
  });

  it("tells an older SignalPrism (no returns field) from no signals and from none eligible", () => {
    expect(build([{ ticker: "A", company: null }])).toEqual({ state: "unsupported" });
    expect(build([])).toMatchObject({ state: "ok", horizons: [] });
    expect(build([signal("A", null, { returns: null })])).toMatchObject({ state: "ok", horizons: [] });
  });
});

describe("the section", () => {
  it("names the largest company from 25% of the signals", () => {
    const big = (n: number) => Array.from({ length: n }, () => signal("BIG_A", "1"));
    expect(render(build([...many(9, "1"), ...big(3)]))).toContain("Largest share: BIG\\_A, 3 of 12 signals");
    expect(render(build([...many(10, "1"), ...big(3)]))).not.toContain("Largest share");
  });

  it("says when there are too few signals, or too few companies", () => {
    expect(render(build([signal("A", "1")]))).toContain("1 signal from 1 company · too few to compare");
    const two = [...Array.from({ length: 6 }, () => signal("A", "1")), ...Array.from({ length: 6 }, () => signal("B", "1"))];
    expect(render(build(two))).toContain("Each company counted once: too few companies to compare");
  });

  it("covers nothing finished, a truncated list, an older version, a failed call and SignalPrism down", () => {
    expect(render(build([signal("A", null)]))).toContain("No signal has a finished return yet.");
    expect(render(build(many(10, "1"), true))).toContain("the oldest signals are not counted");
    expect(render({ state: "unsupported" })).toContain("needs prism-mcp 0.8.0+ and SignalPrism 0.5.0+");
    expect(render({ state: "unavailable" })).toContain("Past returns unavailable this week.");
    expect(render(null)).toContain("SignalPrism did not answer.");
  });
});
