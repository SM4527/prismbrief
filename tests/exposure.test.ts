import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { joinExposure, joinExposureOrUnavailable, MAX_EXPOSURE_CALLS } from "../src/facts/exposure.ts";
import { SchemaError, ToolError } from "../src/mcp/client.ts";
import { StockExposureResult } from "../src/mcp/schemas.ts";
import { REPO_ROOT } from "../src/paths.ts";

const fixture = (name: string) =>
  StockExposureResult.parse(JSON.parse(readFileSync(path.join(REPO_ROOT, "tests", "fixtures", "mcp", `${name}.json`), "utf8")));
const held = fixture("folioprism_stock_exposure_held");
const absent = fixture("folioprism_stock_exposure_absent");
const lookup = async (ticker: string) => (ticker === held.ticker ? held : { ...absent, ticker });

describe("joinExposure states", () => {
  it("found gives the percentage and the funds", async () => {
    const result = await joinExposure([{ ticker: "AAPL", heldVia: "direct" }], lookup);
    expect(result.get("AAPL")).toMatchObject({ state: "ranked", pct: "11.1562" });
    expect(result.get("AAPL")).toMatchObject({ viaFunds: [{ ticker: "AAPL", pct: "6.0417" }, { ticker: "QQQ" }, { ticker: "VTI" }, { ticker: "FXAIX" }] });
  });

  it("accepts the FolioPrism 1.5.0 shape: a ranked ticker whose funds have no name", async () => {
    const ranked = fixture("folioprism_stock_exposure_ranked");
    expect(ranked.viaFunds?.every((fund) => fund.name === undefined)).toBe(true);
    const result = await joinExposure([{ ticker: "PFE", heldVia: "funds" }], async () => ranked);
    expect(result.get("PFE")).toMatchObject({ state: "ranked", pct: "0.1044", viaFunds: [{ ticker: "VTI", pct: "0.053" }, { ticker: "FXAIX" }] });
  });

  it("not found but held is below the top 50", async () => {
    const result = await joinExposure([{ ticker: "PFE", heldVia: "funds" }], lookup);
    expect(result.get("PFE")).toEqual({ state: "below-top50" });
  });

  it("not found and not held is not in portfolio", async () => {
    const result = await joinExposure([{ ticker: "PFE", heldVia: null }], lookup);
    expect(result.get("PFE")).toEqual({ state: "not-held" });
  });
});

describe("joinExposureOrUnavailable", () => {
  const candidates = [{ ticker: "AAPL", heldVia: "direct" as const }, { ticker: "PFE", heldVia: "funds" as const }, { ticker: null, heldVia: null }];

  it("marks every ticker unavailable after one schema error and says why", async () => {
    const asked: string[] = [];
    const problems: string[] = [];
    const result = await joinExposureOrUnavailable(
      candidates,
      async (ticker) => {
        asked.push(ticker);
        throw new SchemaError("folioprism_stock_exposure returned data in an unexpected shape at viaFunds.0.name");
      },
      problems,
    );
    expect(asked).toEqual(["AAPL"]);
    expect([...result]).toEqual([["AAPL", { state: "unavailable" }], ["PFE", { state: "unavailable" }]]);
    expect(problems).toEqual(["folioprism_stock_exposure returned data in an unexpected shape at viaFunds.0.name; exposure unavailable this week."]);
  });

  it("skips only the ticker whose lookup errored and counts it", async () => {
    const problems: string[] = [];
    const result = await joinExposureOrUnavailable(
      candidates,
      async (ticker) => {
        if (ticker === "PFE") throw new ToolError("folioprism_stock_exposure returned an error");
        return lookup(ticker);
      },
      problems,
    );
    expect(result.get("AAPL")).toMatchObject({ state: "ranked" });
    expect(result.get("PFE")).toEqual({ state: "unavailable" });
    expect(problems).toEqual(["Exposure unavailable for 1 ticker."]);
  });

  it("blanks the section when every lookup errored", async () => {
    const problems: string[] = [];
    const failing = async () => {
      throw new ToolError("folioprism_stock_exposure returned an error");
    };
    const result = await joinExposureOrUnavailable(candidates, failing, problems);
    expect([...result]).toEqual([["AAPL", { state: "unavailable" }], ["PFE", { state: "unavailable" }]]);
    expect(problems).toEqual(["Exposure unavailable this week."]);
  });

  it("adds no warning when nothing was looked up", async () => {
    const problems: string[] = [];
    await joinExposureOrUnavailable([{ ticker: null, heldVia: null }], lookup, problems);
    expect(problems).toEqual([]);
  });

  it("still throws any other error", async () => {
    const failing = async () => {
      throw new Error("boom");
    };
    await expect(joinExposureOrUnavailable(candidates, failing, [])).rejects.toThrow("boom");
  });
});

describe("joinExposure cap", () => {
  it("looks up 20 distinct tickers in the order given and skips the rest", async () => {
    const asked: string[] = [];
    const candidates = Array.from({ length: 25 }, (_, i) => ({ ticker: `T${i}`, heldVia: "direct" as const }));
    const result = await joinExposure([...candidates, { ticker: "T0", heldVia: "direct" }], async (ticker) => {
      asked.push(ticker);
      return lookup(ticker);
    });
    expect(asked).toHaveLength(MAX_EXPOSURE_CALLS);
    expect(asked[0]).toBe("T0");
    expect(result.has("T20")).toBe(false);
  });

  it("ignores null tickers", async () => {
    const result = await joinExposure([{ ticker: null, heldVia: "direct" }], lookup);
    expect(result.size).toBe(0);
  });
});
