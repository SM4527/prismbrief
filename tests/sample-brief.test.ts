import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseConfig } from "../src/config.ts";
import { buildFacts } from "../src/facts/build.ts";
import * as mcp from "../src/mcp/client.ts";
import { REPO_ROOT } from "../src/paths.ts";
import { renderBrief } from "../src/render/index.ts";
import type { DriftState } from "../src/state/drift.ts";
import type { Snapshot } from "../src/state/snapshots.ts";

const NOW = new Date("2026-11-29T18:00:00Z");
const SAMPLE = path.join(REPO_ROOT, "docs", "sample-brief.md");
const NOTE = [
  "> Sample brief rendered from test fixtures. The sample stacks had no insider buys this week, so the insider section comes from",
  "> the synthetic signals fixture (placeholder names and amounts); every other section comes from the sample stacks.",
  "> The previous week's snapshot is a hand-written fixture (tests/fixtures/previous-week.json), so the changes section is illustrative.",
  "> ZETA's exposure is a synthetic trace holding (0.0042% of the portfolio, held only through index funds).",
  "> \"How past signals did\" uses made-up companies and returns (synthetic).",
  "> The single-stock cap breach is captured from the sample stack; the day it began is set by the test, so the days breached are illustrative.",
  "",
  "",
].join("\n");

/** The single-stock cap (rule 12 in the captured fixture) went breached on Thu Nov 26. */
const BREACH_STARTED: DriftState = {
  version: 1,
  rules: { "12": { status: "breached", breachedSince: "2026-11-26T15:00:00.000Z", label: "Single-stock cap" } },
};

let client: Client | undefined;
afterAll(async () => client?.close());

/**
 * The previous week: a hand-written top 50 (tests/fixtures/previous-week.json) within a few tenths of a point of the
 * current sample, so each rank case shows: PEP entering the top 25, MRK leaving it, ABBV new, OLDCO (synthetic) gone,
 * HD and QCOM climbing, ABT falling. Allocation, sectors and regions are the current ones, so no gap changes appear.
 */
function earlier(current: Snapshot): Snapshot {
  const previous = JSON.parse(readFileSync(path.join(REPO_ROOT, "tests", "fixtures", "previous-week.json"), "utf8"));
  return { ...current, ...previous };
}

async function sampleBrief(): Promise<string> {
  const config = parseConfig({
    mode: "sample",
    prismMcp: { command: "node", args: ["tests/fakes/prism-mcp.ts", "--scenario", "signals", "--exposure", "trace", "--drift", "breached"], configPath: "./tests/fixtures/prism-mcp.sample.json" },
    briefDir: "./out/sample",
    stateDir: "./.state-sample",
  });
  client = await mcp.connect(config);
  const first = await buildFacts(client, config, NOW, { snapshot: null, note: null });
  const { facts } = await buildFacts(client, config, NOW, { snapshot: earlier(first.snapshot!), note: null }, BREACH_STARTED);
  return NOTE + renderBrief(facts, { version: "0.0.0-sample", driftMinPp: config.weekly.driftMinPp, exposureMinPct: config.weekly.exposureMinPct });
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
    expect(brief).toContain("  Your exposure: trace, index funds only");
    expect(brief).toContain("changes since Sun Nov 22");
    expect(brief).toContain("- **Single-stock cap** (AAPL over the limit) · breached for 3 days");
    expect(brief).toContain("5 of 6 rules in range.");
    const lines = [
      "- Entered top 25: PEP #27 → #25 (+2), 0.52% → 0.59%",
      "- Entered top 50: ABBV new → #50 (0.32%)",
      "- Left top 25: MRK #24 → #26 (−2), 0.61% → 0.57%",
      "- Left top 50: OLDCO (synthetic) #48 → out (was 0.32%)",
      "- Climbers: QCOM #41 → #34 (+7), 0.40% → 0.49%; HD #35 → #29 (+6), 0.46% → 0.51%",
      "- Fallers: ABT #30 → #35 (−5), 0.51% → 0.45%",
    ];
    for (const line of lines) {
      expect(brief).toContain(line);
    }
  });
});
