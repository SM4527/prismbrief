import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildDriftFacts } from "../src/facts/drift.ts";
import type { BriefFacts, DriftFacts } from "../src/facts/types.ts";
import { type DriftResult, type DriftRule, DriftResult as DriftSchema } from "../src/mcp/schemas.ts";
import { driftPush } from "../src/notify/format.ts";
import { yourRules } from "../src/render/sections.ts";
import type { DriftState } from "../src/state/drift.ts";
import { REPO_ROOT } from "../src/paths.ts";
import { driftTransitions } from "../src/watchdog/drift.ts";

const captured: DriftResult = DriftSchema.parse(
  JSON.parse(readFileSync(path.join(REPO_ROOT, "tests", "fixtures", "mcp", "folioprism_drift.json"), "utf8")),
);
const NOW = new Date("2026-11-29T18:00:00Z");
const EMPTY: DriftState = { version: 1, rules: {} };

const withRule = (id: number, fields: Partial<DriftRule>): DriftResult => ({
  ...captured,
  rules: captured.rules.map((rule) => (rule.id === id ? { ...rule, ...fields } : rule)),
});
const rule = (id: number): DriftRule => captured.rules.find((r) => r.id === id)!;
const stored = (status: "ok" | "breached", since: string | null = null): DriftState["rules"][string] => ({ status, breachedSince: since, label: "x" });

describe("driftTransitions", () => {
  it("pushes the current breach on a first run and baselines the ok rules", () => {
    const { breached, recovered, next } = driftTransitions(captured, EMPTY, NOW);
    expect(breached.map((r) => r.label)).toEqual(["Single-stock cap"]);
    expect(recovered).toEqual([]);
    expect(Object.keys(next.rules)).toHaveLength(6);
    expect(next.rules["12"]).toEqual({ status: "breached", breachedSince: NOW.toISOString(), label: "Single-stock cap" });
    expect(next.rules["7"]).toEqual({ status: "ok", breachedSince: null, label: "US stocks" });
  });

  it("is silent while a rule stays breached, recovering or not, and keeps breachedSince", () => {
    const state: DriftState = { version: 1, rules: { "12": stored("breached", "2026-11-20T15:00:00.000Z") } };
    for (const result of [captured, withRule(12, { recovering: true })]) {
      const { breached, recovered, next } = driftTransitions(result, state, NOW);
      expect([breached, recovered]).toEqual([[], []]);
      expect(next.rules["12"]?.breachedSince).toBe("2026-11-20T15:00:00.000Z");
    }
  });

  it("reports a recovery once, under the current label", () => {
    const state: DriftState = { version: 1, rules: { "12": { status: "breached", breachedSince: "2026-11-20T15:00:00.000Z", label: "Old name" } } };
    const { recovered, next } = driftTransitions(withRule(12, { status: "ok", label: "Single-stock limit" }), state, NOW);
    expect(recovered.map((r) => r.label)).toEqual(["Single-stock limit"]);
    expect(next.rules["12"]).toEqual({ status: "ok", breachedSince: null, label: "Single-stock limit" });
    expect(driftTransitions(withRule(12, { status: "ok" }), next, NOW).recovered).toEqual([]);
  });

  it("ignores unknown: the stored status stays, a new unknown rule is not stored", () => {
    const state: DriftState = { version: 1, rules: { "12": stored("breached", "2026-11-20T15:00:00.000Z") } };
    const unknown = withRule(12, { status: "unknown", reason: "stale_prices" });
    const { breached, recovered, next } = driftTransitions(unknown, state, NOW);
    expect([breached, recovered]).toEqual([[], []]);
    expect(next.rules["12"]).toEqual(state.rules["12"]);
    expect(driftTransitions(unknown, EMPTY, NOW).next.rules["12"]).toBeUndefined();
  });

  it("drops a rule that no longer exists without a push", () => {
    const state: DriftState = { version: 1, rules: { "99": stored("breached", "2026-11-20T15:00:00.000Z") } };
    const { breached, recovered, next } = driftTransitions(withRule(12, { status: "ok" }), state, NOW);
    expect(next.rules["99"]).toBeUndefined();
    expect(recovered).toEqual([]);
    expect(breached).toEqual([]);
  });

  it("lists two new breaches together", () => {
    const two = withRule(9, { status: "breached", actual: 56.2 });
    expect(driftTransitions(two, EMPTY, NOW).breached.map((r) => r.label)).toEqual(["Technology", "Single-stock cap"]);
  });
});

describe("driftPush", () => {
  const cap = rule(12);
  const breachedAssetClass = { ...rule(7), status: "breached" as const, actual: 87.3 };

  it("counts: no names", () => {
    expect(driftPush([cap], "breached", "counts")).toEqual({ title: "PrismBrief · drift", message: "1 portfolio rule breached. Open FolioPrism.", priority: 0 });
    expect(driftPush([cap, breachedAssetClass], "breached", "counts").message).toBe("2 portfolio rules breached. Open FolioPrism.");
    expect(driftPush([cap], "recovered", "counts")).toEqual({ title: "PrismBrief · drift", message: "1 portfolio rule back in range.", priority: 0 });
  });

  it("tickers: labels, and over-limit tickers for single-stock rules", () => {
    expect(driftPush([cap, breachedAssetClass], "breached", "tickers").message).toBe(
      "2 portfolio rules breached: Single-stock cap (AAPL), US stocks. Open FolioPrism.",
    );
    expect(driftPush([cap], "recovered", "tickers").message).toBe("Single-stock cap back in range.");
  });

  it("detail: numbers, with 'limit' for caps and a band for asset classes", () => {
    expect(driftPush([cap], "breached", "detail").message).toBe("1 portfolio rule breached: Single-stock cap (AAPL 11.16% vs limit 10.00%). Open FolioPrism.");
    expect(driftPush([breachedAssetClass], "breached", "detail").message).toBe("1 portfolio rule breached: US stocks (87.30%, band 82.00–92.00%). Open FolioPrism.");
    const sector = { ...rule(9), status: "breached" as const, actual: 56.2 };
    expect(driftPush([sector], "breached", "detail").message).toContain("Technology (56.20% vs limit 55.00%)");
    expect(driftPush([cap], "recovered", "detail").message).toBe("Single-stock cap back in range.");
  });

  it("lists every over-limit ticker of a single-stock rule", () => {
    const many = { ...cap, subjects: [...cap.subjects, { ticker: "MSFT", pct: 10.5, overCap: true }, { ticker: "NVDA", pct: 9.9, overCap: false }] };
    expect(driftPush([many], "breached", "tickers").message).toContain("Single-stock cap (AAPL, MSFT)");
    expect(driftPush([many], "breached", "detail").message).toContain("AAPL 11.16% vs limit 10.00%, MSFT 10.50% vs limit 10.00%");
  });
});

describe("buildDriftFacts", () => {
  it("counts whole ET days from the stored breach start, and 0 for a breach the daily check has not seen", () => {
    const state: DriftState = { version: 1, rules: { "12": stored("breached", "2026-11-26T15:00:00.000Z") } };
    expect(buildDriftFacts(captured, state, NOW).breached[0]).toMatchObject({ label: "Single-stock cap", daysBreached: 3, overCapTickers: ["AAPL"] });
    expect(buildDriftFacts(captured, EMPTY, NOW).breached[0]?.daysBreached).toBe(0);
  });

  it("separates breached, unknown and in-range rules", () => {
    const unknown = withRule(9, { status: "unknown", reason: "low_coverage" });
    const facts = buildDriftFacts(unknown, EMPTY, NOW);
    expect(facts).toMatchObject({ inRange: 4, total: 6 });
    expect(facts.unknown).toEqual([{ label: "Technology", recovering: false, reason: "low_coverage", overCapTickers: [], daysBreached: null }]);
  });
});

describe("Your rules section", () => {
  const section = (drift: DriftFacts | null) => yourRules({ drift } as BriefFacts);
  const fact = { label: "Single-stock cap", recovering: false, reason: null, overCapTickers: ["AAPL"], daysBreached: 3 };

  it("lists a breached rule with days and over-limit tickers, then the count", () => {
    expect(section({ breached: [fact], unknown: [], inRange: 5, total: 6 })).toBe(
      "## Your rules\n\n- **Single-stock cap** (AAPL over the limit) · breached for 3 days\n\n5 of 6 rules in range.",
    );
  });

  it("words today, one day, and recovering", () => {
    expect(section({ breached: [{ ...fact, daysBreached: 0 }], unknown: [], inRange: 5, total: 6 })).toContain("breached today");
    expect(section({ breached: [{ ...fact, daysBreached: 1, recovering: true }], unknown: [], inRange: 5, total: 6 })).toContain(
      "breached for 1 day · recovering",
    );
  });

  it("lists unknown rules with their reason after the breached ones", () => {
    const unknown = { label: "Technology", recovering: false, reason: "stale_prices", overCapTickers: [], daysBreached: null };
    const text = section({ breached: [fact], unknown: [unknown], inRange: 4, total: 6 });
    expect(text).toContain("- Technology: unknown (prices are stale)");
    expect(text.indexOf("Single-stock cap")).toBeLessThan(text.indexOf("Technology"));
    expect(text).toContain("4 of 6 rules in range.");
  });

  it("says so when everything is in range, nothing is set, or drift is not available", () => {
    expect(section({ breached: [], unknown: [], inRange: 6, total: 6 })).toBe("## Your rules\n\nAll rules in range.");
    expect(section({ breached: [], unknown: [], inRange: 0, total: 0 })).toContain("No rules set in FolioPrism.");
    expect(section(null)).toBe("## Your rules\n\nDrift rules are not available (needs prism-mcp 0.4.0+ and FolioPrism 1.4.0+).");
  });
});
