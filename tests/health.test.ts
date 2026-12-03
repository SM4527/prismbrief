import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildHealth, coverageWarning, fundHoldingsWarning } from "../src/facts/health.ts";
import { DataQualityResult } from "../src/mcp/schemas.ts";
import { REPO_ROOT } from "../src/paths.ts";

const fixture = JSON.parse(readFileSync(path.join(REPO_ROOT, "tests", "fixtures", "mcp", "folioprism_data_quality.json"), "utf8"));
const quality = (overrides: object = {}) => DataQualityResult.parse({ ...fixture, ...overrides });

const oldest = (asOf: string) => ({ oldestFundHoldings: { ticker: "VTI", asOf } });

describe("fundHoldingsWarning", () => {
  it("is silent at the limit and warns one day past it", () => {
    expect(fundHoldingsWarning(quality(oldest("2026-07-31")), 120, "2026-11-28")).toBeNull();
    expect(fundHoldingsWarning(quality(oldest("2026-07-30")), 120, "2026-11-28")).toBe(
      "Oldest fund holdings are 121 days old (VTI, 2026-07-30); limit is 120 days.",
    );
  });

  it("does not repeat a fund FolioPrism already lists as stale", () => {
    const listed = quality({ ...oldest("2026-01-01"), staleFundHoldings: [{ ticker: "VTI", asOf: "2026-01-01" }] });
    expect(fundHoldingsWarning(listed, 120, "2026-11-28")).toBeNull();
  });

  it("still warns when only a different fund is listed as stale", () => {
    const other = quality({ ...oldest("2026-01-01"), staleFundHoldings: [{ ticker: "QQQ", asOf: "2026-02-01" }] });
    expect(fundHoldingsWarning(other, 120, "2026-11-28")).toContain("VTI");
  });

  it("is silent without an oldest date", () => {
    expect(fundHoldingsWarning(quality({ oldestFundHoldings: null }), 120, "2026-11-28")).toBeNull();
  });
});

describe("buildHealth", () => {
  it("adds the fund age warning to the brief's warnings", () => {
    const health = buildHealth(quality(), null, { maxDays: 120, todayEt: "2026-11-29", minLookThroughPct: "60" });
    expect(health.warnings).toContain("Oldest fund holdings are 152 days old (VTI, 2026-06-30); limit is 120 days.");
  });

  it("has no age warning when the limit is higher", () => {
    const health = buildHealth(quality(), null, { maxDays: 200, todayEt: "2026-11-29", minLookThroughPct: "60" });
    expect(health.warnings.some((warning) => warning.includes("days old"))).toBe(false);
  });
});

describe("coverageWarning", () => {
  it("is silent at exactly the minimum and warns just below it", () => {
    expect(coverageWarning(60, "60")).toBeNull();
    expect(coverageWarning(60.0001, "60")).toBeNull();
    expect(coverageWarning(59.99, "60")).toBe("Look-through coverage is 59.9%; below 60%");
  });

  it("shows the value rounded down, never as the limit itself", () => {
    expect(coverageWarning(42.56, "60")).toBe("Look-through coverage is 42.5%; below 60%");
  });

  it("uses the configured minimum", () => {
    expect(coverageWarning(89.3237, "90")).toBe("Look-through coverage is 89.3%; below 90%");
    expect(coverageWarning(89.3237, "60")).toBeNull();
  });
});

describe("buildHealth coverage", () => {
  const limits = { maxDays: 999, todayEt: "2026-11-29", minLookThroughPct: "60" };
  const warnings = (overrides: object) => buildHealth(quality(overrides), null, limits).warnings.filter((w) => w.includes("ook-through"));
  const withoutEquity = () => {
    const rest = { ...fixture, lookThroughPct: 42.56 };
    delete rest.equityLookThroughPct;
    return DataQualityResult.parse(rest);
  };

  it("warns on equity coverage below the minimum, and not at or above it", () => {
    expect(warnings({ equityLookThroughPct: 59.99 })).toEqual(["Equity look-through coverage is 59.9%; below 60%"]);
    expect(warnings({ equityLookThroughPct: 60 })).toEqual([]);
    expect(warnings({ equityLookThroughPct: 99.8 })).toEqual([]);
  });

  it("ignores low whole-portfolio coverage when equity coverage is fine", () => {
    expect(warnings({ equityLookThroughPct: 95, lookThroughPct: 20 })).toEqual([]);
  });

  it("does not warn when no stocks are held (null)", () => {
    expect(warnings({ equityLookThroughPct: null, lookThroughPct: 0 })).toEqual([]);
  });

  it("falls back to whole-portfolio coverage with a version hint when the field is missing", () => {
    expect(buildHealth(withoutEquity(), null, limits).warnings).toContain(
      "Look-through coverage is 42.5%; below 60% (equity coverage needs prism-mcp 0.4.1+ and FolioPrism 1.4.0+)",
    );
    expect(buildHealth(withoutEquity(), null, limits).folioprism?.equityLookThroughPct).toBeUndefined();
  });

  it("keeps the fixture's equity field and stays silent on it", () => {
    expect(typeof fixture.equityLookThroughPct).toBe("number");
    expect(warnings({})).toEqual([]);
  });
});

describe("fund holdings age at the 150-day limit", () => {
  const today = "2026-11-29";
  it("is silent at 149 and 150 days and warns at 151", () => {
    expect(fundHoldingsWarning(quality(oldest("2026-07-03")), 150, today)).toBeNull();
    expect(fundHoldingsWarning(quality(oldest("2026-07-02")), 150, today)).toBeNull();
    expect(fundHoldingsWarning(quality(oldest("2026-07-01")), 150, today)).toBe(
      "Oldest fund holdings are 151 days old (VTI, 2026-07-01); limit is 150 days.",
    );
  });
});
