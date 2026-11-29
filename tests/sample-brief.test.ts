import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { Decimal } from "decimal.js";
import { parseConfig } from "../src/config.ts";
import { buildFacts } from "../src/facts/build.ts";
import * as mcp from "../src/mcp/client.ts";
import { REPO_ROOT } from "../src/paths.ts";
import { renderBrief } from "../src/render/index.ts";
import type { Snapshot } from "../src/state/snapshots.ts";

const NOW = new Date("2026-11-29T18:00:00Z");
const SAMPLE = path.join(REPO_ROOT, "docs", "sample-brief.md");
const NOTE = [
  "> Sample brief rendered from test fixtures. The sample stacks had no insider buys this week, so the insider section comes from",
  "> the synthetic signals fixture (placeholder names and amounts); every other section comes from the sample stacks.",
  "> The previous week's snapshot is derived in the test (weights 10% lower, one holding swapped), so the changes section is illustrative.",
  "",
  "",
].join("\n");

let client: Client | undefined;
afterAll(async () => client?.close());

/** An earlier week: every weight 10% lower, the smallest top-50 holding gone, one ticker no longer held. */
function earlier(current: Snapshot): Snapshot {
  const top50 = current.top50.slice(0, -1).map((row, i) => ({
    ticker: i === 2 ? "OLDCO (synthetic)" : row.ticker,
    pct: new Decimal(row.pct).times("0.9").toFixed(),
  }));
  return { ...current, date: "2026-11-22", top50, top10ConcentrationPct: "37.9" };
}

async function sampleBrief(): Promise<string> {
  const config = parseConfig({
    mode: "sample",
    prismMcp: { command: "node", args: ["tests/fakes/prism-mcp.ts", "--scenario", "signals"], configPath: "./tests/fixtures/prism-mcp.sample.json" },
    briefDir: "./out/sample",
    stateDir: "./.state-sample",
  });
  client = await mcp.connect(config);
  const first = await buildFacts(client, config, NOW, { snapshot: null, note: null });
  const { facts } = await buildFacts(client, config, NOW, { snapshot: earlier(first.snapshot!), note: null });
  return NOTE + renderBrief(facts, { version: "0.0.0-sample", driftMinPp: config.weekly.driftMinPp });
}

describe("docs/sample-brief.md", () => {
  it("matches the brief rendered from the synthetic signals fixture (UPDATE_SAMPLE=1 rewrites it)", async () => {
    const brief = await sampleBrief();
    if (process.env.UPDATE_SAMPLE) writeFileSync(SAMPLE, brief);
    expect(readFileSync(SAMPLE, "utf8")).toBe(brief);
  });

  it("shows the synthetic insider buys with their exposure", async () => {
    const brief = await sampleBrief();
    expect(brief).toContain("**AAPL**");
    expect(brief).toContain("**ZETA**");
    const rows = brief.split("\n").filter((line) => line.startsWith("- **ZETA**") || line.startsWith("- **AAPL**"));
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.match(/\(synthetic\)/g)).toHaveLength(1);
    expect(brief).toContain("held, below top 50");
    expect(brief).toContain("changes since Sun Nov 22");
  });
});
