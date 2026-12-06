/**
 * Capture prism-mcp tool results from the SAMPLE stacks into tests/fixtures/mcp/.
 * Run with: node scripts/capture-fixtures.ts (after restarting the sample stacks).
 * Refuses unless mode is sample, every enabled app reports the sample stack and detail is percent.
 * structuredContent is written exactly as returned.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadConfig } from "../src/config.ts";
import { connect, requireTools } from "../src/mcp/client.ts";
import { PrismStatus, TopStocksResult } from "../src/mcp/schemas.ts";
import { REPO_ROOT } from "../src/paths.ts";

const OUT_DIR = path.join(REPO_ROOT, "tests", "fixtures", "mcp");
/** FolioPrism 1.5.0 answers `found: false` only for a ticker that is not held at all. */
const ABSENT_TICKER = "ZZZZ";
/** Held below the top 50: 1.5.0 returns `found: true`, a `rank` and `viaFunds` entries without `name`. */
const RANKED_TICKER = "PFE";
const TOOLS = [
  "prism_status",
  "signalprism_status",
  "folioprism_summary",
  "folioprism_data_quality",
  "folioprism_top_stocks",
  "folioprism_prism_view",
  "folioprism_stock_exposure",
  "signalprism_recent",
  "signalprism_clusters",
  "folioprism_drift",
];

const config = loadConfig();
if (config.mode !== "sample") throw new Error("capture only runs in sample mode");

const client = await connect(config);
mkdirSync(OUT_DIR, { recursive: true });

async function capture(file: string, name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw new Error(`${name} returned an error`);
  writeFileSync(path.join(OUT_DIR, `${file}.json`), `${JSON.stringify(result.structuredContent, null, 2)}\n`);
  console.log(`captured ${file}`);
  return result.structuredContent;
}

try {
  await requireTools(client, TOOLS);
  const status = PrismStatus.parse(await capture("prism_status", "prism_status"));
  if (status.detail !== "percent") throw new Error("detail must be percent");
  const wrong = status.apps.find((app) => app.enabled && app.stack !== "sample");
  if (wrong) throw new Error(`${wrong.app} is not on the sample stack`);

  await capture("signalprism_status", "signalprism_status");
  await capture("folioprism_summary", "folioprism_summary");
  await capture("folioprism_data_quality", "folioprism_data_quality");
  const top = TopStocksResult.parse(await capture("folioprism_top_stocks", "folioprism_top_stocks", { limit: 50 }));
  for (const section of ["allocation", "sectors", "regions"]) {
    await capture(`folioprism_prism_view_${section}`, "folioprism_prism_view", { section });
  }
  const held = top.rows[0].ticker;
  console.log(`exposure tickers: held ${held}, absent ${ABSENT_TICKER}`);
  await capture("folioprism_stock_exposure_held", "folioprism_stock_exposure", { ticker: held });
  await capture("folioprism_stock_exposure_absent", "folioprism_stock_exposure", { ticker: ABSENT_TICKER });
  await capture("folioprism_stock_exposure_ranked", "folioprism_stock_exposure", { ticker: RANKED_TICKER });
  await capture("signalprism_recent", "signalprism_recent", { days: 7, heldOnly: true });
  await capture("signalprism_clusters", "signalprism_clusters", { days: 30 });
  await capture("folioprism_drift", "folioprism_drift");
} finally {
  await client.close();
}
