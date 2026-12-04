import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { joinExposure, MAX_EXPOSURE_CALLS } from "../src/facts/exposure.ts";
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
    expect(result.get("AAPL")).toMatchObject({ state: "top50", pct: "11.1562" });
    expect(result.get("AAPL")).toMatchObject({ viaFunds: [{ ticker: "AAPL", pct: "6.0417" }, { ticker: "QQQ" }, { ticker: "VTI" }, { ticker: "FXAIX" }] });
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
