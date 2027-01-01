import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { afterEach, describe, expect, it } from "vitest";
import { parseConfig } from "../src/config.ts";
import { buildFacts } from "../src/facts/build.ts";
import { isTrace } from "../src/facts/exposure.ts";
import { renderBrief } from "../src/render/index.ts";
import * as mcp from "../src/mcp/client.ts";
import { snap } from "./snapshot-helper.ts";

const NOW = new Date("2026-11-29T18:00:00Z");
const none = { snapshot: null, note: null };
let client: Client | undefined;

async function build(fakeArgs: string[], previous = none) {
  const config = parseConfig({
    mode: "sample",
    prismMcp: { command: "node", args: ["tests/fakes/prism-mcp.ts", ...fakeArgs], configPath: "./tests/fixtures/prism-mcp.sample.json" },
    briefDir: "./out/sample",
    stateDir: "./.state-sample",
  });
  client = await mcp.connect(config);
  return buildFacts(client, config, NOW, previous);
}

afterEach(async () => {
  await client?.close();
  client = undefined;
});

describe("buildFacts", () => {
  it("first run: no comparison, a snapshot to save, facts from the sample fixtures", async () => {
    const { facts, snapshot } = await build([]);
    expect(facts.comparison).toBeNull();
    expect(facts.comparisonNote).toBeNull();
    expect(facts.date).toBe("2026-11-29");
    expect(facts.signals).toEqual([]);
    expect(facts.clusters?.[0]?.insiderCount).toBe(3);
    expect(snapshot?.top50.length).toBeGreaterThan(0);
    expect(snapshot?.benchmark).toBe("SPY");
    expect(facts.health.signalprism?.parseErrorsTotal).toBe(2);
  });

  it("joins signals with exposure, highest score first", async () => {
    const { facts } = await build(["--scenario", "signals"]);
    expect(facts.signals?.map((s) => [s.ticker, s.score])).toEqual([["ZETA", 5], ["AAPL", 4]]);
    expect(facts.signals?.[0]?.exposure).toEqual({ state: "below-top50" });
    expect(facts.signals?.[1]?.exposure).toMatchObject({ state: "ranked", pct: "11.1562" });
  });

  it("keeps a stock ranked beyond the top 50 (FolioPrism 1.5.0) with its total and funds, for the renderer to call trace", async () => {
    const { facts } = await build(["--scenario", "signals", "--exposure", "trace"]);
    const zeta = facts.signals?.find((s) => s.ticker === "ZETA");
    expect(zeta?.exposure).toEqual({ state: "ranked", pct: "0.0042", viaFunds: [{ ticker: "VTI", pct: "0.003" }, { ticker: "FXAIX", pct: "0.0012" }] });
    expect(isTrace(zeta!.exposure, "0.01")).toBe(true);
    const text = renderBrief(facts, { version: "v", driftMinPp: "0.5", exposureMinPct: "0.01" });
    expect(text).toContain("Your exposure: trace, index funds only");
    const row = text.split("\n").findIndex((line) => line.startsWith("- **ZETA**"));
    expect(text.split("\n")[row + 2]).toBe("  Your exposure: trace, index funds only");
    expect(isTrace(facts.signals!.find((s) => s.ticker === "AAPL")!.exposure, "0.01")).toBe(false);
  });

  it("degrades only exposure on a schema mismatch in that tool and flags it in Data health", async () => {
    const { facts, snapshot } = await build(["--scenario", "signals", "--exposure", "bad-shape"]);
    expect(facts.signals?.map((s) => s.exposure)).toEqual([{ state: "unavailable" }, { state: "unavailable" }]);
    expect(facts.health.warnings).toContain(
      "folioprism_stock_exposure returned data in an unexpected shape at portfolioPct; exposure unavailable this week.",
    );
    expect(snapshot?.top50.length).toBeGreaterThan(0);
    expect(facts.health.folioprism).not.toBeNull();
  });

  it("skips one ticker whose exposure call errored and keeps the rest", async () => {
    const { facts } = await build(["--scenario", "signals", "--exposure", "error-one"]);
    expect(facts.signals?.map((s) => [s.ticker, s.exposure.state])).toEqual([["ZETA", "unavailable"], ["AAPL", "ranked"]]);
    expect(facts.health.warnings).toContain("Exposure unavailable for 1 ticker.");
    expect(facts.health.warnings.filter((w) => w.startsWith("Exposure"))).toHaveLength(1);
  });

  it("blanks exposure when every call errored, without failing", async () => {
    const { facts } = await build(["--scenario", "signals", "--exposure", "error"]);
    expect(facts.signals?.map((s) => s.exposure)).toEqual([{ state: "unavailable" }, { state: "unavailable" }]);
    expect(facts.health.warnings).toContain("Exposure unavailable this week.");
  });

  it("degrades only drift when that tool errors and flags it in Data health", async () => {
    const { facts } = await build(["--drift", "error"]);
    expect(facts.drift).toBeNull();
    expect(facts.health.warnings).toContain("folioprism_drift returned an error; drift unavailable this week.");
  });

  it("summarizes past signals, company by company", async () => {
    const { facts } = await build([]);
    expect(facts.pastSignals).toMatchObject({
      state: "ok",
      benchmark: "SPY",
      horizons: [
        { days: 30, signals: 14, companies: 11, largestCompany: { name: "RBTX", signals: 4 } },
        { days: 90, signals: 9, companies: 8, bySignal: null },
      ],
    });
  });

  it.each(["error", "bad-shape"])("degrades only past signals on %s and flags it in Data health, without the error text", async (past) => {
    const { facts } = await build(["--scenario", "signals", "--past", past]);
    expect(facts.pastSignals).toEqual({ state: "unavailable" });
    expect(facts.signals).toHaveLength(2);
    expect(facts.health.warnings).toContain("Past signal returns unavailable this week.");
  });

  it("does not warn when returns are missing (older SignalPrism)", async () => {
    const { facts } = await build(["--past", "old"]);
    expect(facts.pastSignals).toEqual({ state: "unsupported" });
    expect(facts.health.warnings.some((w) => w.includes("Past"))).toBe(false);
  });

  it("does not warn when the drift tool is missing", async () => {
    const { facts } = await build(["--drift", "missing"]);
    expect(facts.drift).toBeNull();
    expect(facts.health.warnings.some((w) => w.includes("drift"))).toBe(false);
  });

  it("still fails when a core tool errors", async () => {
    await expect(build(["--scenario", "recent-error"])).rejects.toThrow("signalprism_recent returned an error");
  });

  it("degrades only drift on a schema mismatch in that tool and flags it in Data health", async () => {
    const { facts } = await build(["--drift", "bad-shape"]);
    expect(facts.drift).toBeNull();
    expect(facts.health.warnings).toContain("folioprism_drift returned data in an unexpected shape at asOf; drift unavailable this week.");
    expect(facts.comparisonNote).toBeNull();
  });

  it("never counts a round-trip signal as a buy", async () => {
    const { facts } = await build(["--scenario", "round-trip"]);
    expect(facts.signals?.map((s) => s.ticker)).toEqual(["AAPL"]);
    expect(facts.roundTripsExcluded).toBe(1);
  });

  it("compares with the previous snapshot and names its date", async () => {
    const { snapshot } = await build([]);
    const previous = { snapshot: { ...snap({ date: "2026-11-22" }), top50: snapshot!.top50.map((r) => ({ ...r, pct: "0" })) }, note: null };
    const { facts } = await build([], previous);
    expect(facts.comparison?.date).toBe("2026-11-22");
    expect(facts.comparison?.movers.length).toBeGreaterThan(0);
  });

  it("passes on the note when the earlier snapshot is not comparable", async () => {
    const { facts } = await build([], { snapshot: null, note: "No comparable snapshot: x" });
    expect(facts.comparison).toBeNull();
    expect(facts.comparisonNote).toBe("No comparable snapshot: x");
  });

  it("leaves an unreachable app's sections empty and warns", async () => {
    const { facts, snapshot } = await build(["--scenario", "app-unreachable"]);
    expect(snapshot).toBeNull();
    expect(facts.health.folioprism).toBeNull();
    expect(facts.benchmark).toBeNull();
    expect(facts.comparisonNote).toContain("FolioPrism did not answer");
    expect(facts.health.warnings).toContain("FolioPrism did not answer.");
    expect(facts.clusters).not.toBeNull();
  });

  it("fails with no facts on a schema mismatch", async () => {
    await expect(build(["--scenario", "bad-shape"])).rejects.toThrow("signalprism_status returned data in an unexpected shape");
  });

  it("refuses to run when the detail level is not percent", async () => {
    await expect(build(["--detail", "full"])).rejects.toThrow("prism-mcp detail is full; percent required");
  });
});
