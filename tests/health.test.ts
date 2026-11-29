import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildHealth, fundHoldingsWarning } from "../src/facts/health.ts";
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
    const health = buildHealth(quality(), null, { maxDays: 120, todayEt: "2026-11-29" });
    expect(health.warnings).toContain("Oldest fund holdings are 152 days old (VTI, 2026-06-30); limit is 120 days.");
  });

  it("has no age warning when the limit is higher", () => {
    const health = buildHealth(quality(), null, { maxDays: 200, todayEt: "2026-11-29" });
    expect(health.warnings.some((warning) => warning.includes("days old"))).toBe(false);
  });
});
