import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { afterEach, describe, expect, it } from "vitest";
import { parseConfig } from "../src/config.ts";
import * as mcp from "../src/mcp/client.ts";

let client: Client | undefined;

/** Connect to the fake prism-mcp with extra fake options. */
async function fake(...fakeArgs: string[]): Promise<Client> {
  const config = parseConfig({
    mode: "sample",
    prismMcp: { command: "node", args: ["tests/fakes/prism-mcp.ts", ...fakeArgs], configPath: "./tests/fixtures/prism-mcp.sample.json" },
    briefDir: "./out/sample",
    stateDir: "./.state-sample",
  });
  client = await mcp.connect(config);
  return client;
}

afterEach(async () => {
  await client?.close();
  client = undefined;
});

describe("tool wrappers against the fake prism-mcp", () => {
  it("returns validated results for every tool", async () => {
    const c = await fake();
    expect((await mcp.prismStatus(c)).detail).toBe("percent");
    expect((await mcp.signalprismStatus(c)).parseErrorsTotal).toBe(2);
    expect((await mcp.folioprismSummary(c)).holdings.length).toBeGreaterThan(0);
    expect((await mcp.folioprismDataQuality(c)).lookThroughPct).toBeGreaterThan(0);
    expect((await mcp.folioprismTopStocks(c)).rows.length).toBeGreaterThan(0);
    expect((await mcp.folioprismAllocation(c)).sections.allocation.benchmark).not.toBeNull();
    expect(Object.keys((await mcp.folioprismSectors(c)).sections.sectors.portfolio.leaves)).toContain("technology");
    expect((await mcp.folioprismRegions(c)).sections.regions.portfolio.groups).toHaveProperty("americas");
    expect((await mcp.signalprismRecent(c, 7)).count).toBe(0);
    expect((await mcp.signalprismClusters(c, 30)).clusters[0]?.insider_count).toBe(3);
  });

  it("asks for past signals of removed companies too, which the tool leaves out by default", async () => {
    const calls: unknown[] = [];
    const stub = { callTool: async (request: unknown) => (calls.push(request), { structuredContent: { truncated: false, signals: [] } }) };
    await mcp.signalprismPastSignals(stub as unknown as Client, 400);
    expect(calls).toEqual([{ name: "signalprism_recent", arguments: { days: 400, watchedOnly: false } }]);
  });

  it("returns the held and the outside-top-50 exposure shapes", async () => {
    const c = await fake();
    expect((await mcp.folioprismStockExposure(c, "aapl")).found).toBe(true);
    expect(await mcp.folioprismStockExposure(c, "PFE")).toMatchObject({ found: false, ticker: "PFE" });
  });

  it("serves a scenario fixture", async () => {
    const c = await fake("--scenario", "signals");
    const recent = await mcp.signalprismRecent(c, 7);
    expect(recent.signals.map((s) => s.held_via)).toEqual(["direct", "funds"]);
  });

  it("throws when a tool returns an error", async () => {
    const c = await fake("--scenario", "tool-error");
    await expect(mcp.folioprismSummary(c)).rejects.toThrow("folioprism_summary returned an error");
  });

  it("throws naming the tool and the field on a schema mismatch", async () => {
    const c = await fake("--scenario", "bad-shape");
    await expect(mcp.signalprismStatus(c)).rejects.toThrow("signalprism_status returned data in an unexpected shape at reachable");
  });

  it("returns the captured drift breach, and an ok variant by default", async () => {
    const breached = await mcp.folioprismDrift(await fake("--drift", "breached"));
    expect(breached.rules.find((rule) => rule.status === "breached")).toMatchObject({ label: "Single-stock cap", subjects: [{ ticker: "AAPL", pct: 11.1562, overCap: true }] });
    await client?.close();
    expect((await mcp.folioprismDrift(await fake())).rules.every((rule) => rule.status === "ok")).toBe(true);
  });

  it("tells a drift tool error and a missing drift tool from a bad shape", async () => {
    await expect(mcp.folioprismDrift(await fake("--drift", "error"))).rejects.toBeInstanceOf(mcp.ToolError);
    await client?.close();
    await expect(mcp.folioprismDrift(await fake("--drift", "missing"))).rejects.toThrow("missing tool: folioprism_drift; needs prism-mcp 0.4.0");
    await client?.close();
    const bad = mcp.folioprismDrift(await fake("--drift", "bad-shape"));
    await expect(bad).rejects.toThrow("folioprism_drift returned data in an unexpected shape at asOf");
    await expect(bad).rejects.not.toBeInstanceOf(mcp.ToolError);
  });

  it("stops when signalprism_status is missing", async () => {
    const c = await fake("--scenario", "no-signalprism-status");
    await expect(mcp.requireTools(c, ["signalprism_status"])).rejects.toThrow("missing tool: signalprism_status");
  });
});
