/**
 * Fake prism-mcp: a stdio MCP server serving the fixtures in tests/fixtures/mcp. Run by Node's built-in type stripping.
 * Options: --stack sample|personal, --detail percent|full, --config (accepted, ignored),
 * --scenario signals|null-poll|app-unreachable|no-signalprism-status|bad-shape|tool-error.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import * as z from "zod";

const { values } = parseArgs({
  options: {
    stack: { type: "string", default: "sample" },
    detail: { type: "string", default: "percent" },
    scenario: { type: "string" },
    config: { type: "string" },
  },
});

const FIXTURES = path.join(import.meta.dirname, "..", "fixtures", "mcp");
const load = (name: string) => JSON.parse(readFileSync(path.join(FIXTURES, `${name}.json`), "utf8"));

const scenarioFile: Record<string, string> = {
  signals: "synthetic_signalprism_recent.with_signals",
  "null-poll": "synthetic_signalprism_status.null_poll",
  "app-unreachable": "synthetic_prism_status.app_unreachable",
};
const scenario = values.scenario;
const pick = (name: string, scenarioTool: string) =>
  scenario && scenarioFile[scenario]?.includes(scenarioTool) ? scenarioFile[scenario] : name;

const server = new McpServer({ name: "fake-prism-mcp", version: "0.0.0" });

function serve(name: string, fixture: (args: Record<string, string>) => unknown, inputSchema: z.ZodRawShape = {}) {
  server.registerTool(name, { description: `Fake ${name}.`, inputSchema }, (args: Record<string, string>) => ({
    content: [{ type: "text", text: `fake ${name}` }],
    structuredContent: fixture(args) as Record<string, unknown>,
  }));
}

serve("prism_status", () => {
  const status = load(pick("prism_status", "prism_status"));
  const apps = status.apps.map((app: object) => ({ ...app, stack: values.stack }));
  return { ...status, detail: values.detail, apps };
});
if (scenario !== "no-signalprism-status") {
  serve("signalprism_status", () => (scenario === "bad-shape" ? { reachable: "yes" } : load(pick("signalprism_status", "signalprism_status"))));
}
serve("signalprism_recent", () => load(pick("signalprism_recent", "signalprism_recent")), {
  days: z.number().optional(),
  heldOnly: z.boolean().optional(),
});
serve("signalprism_clusters", () => load("signalprism_clusters"), { days: z.number().optional() });
serve("folioprism_summary", () => {
  if (scenario === "tool-error") throw new Error("fake failure");
  return load("folioprism_summary");
});
serve("folioprism_data_quality", () => load("folioprism_data_quality"));
serve("folioprism_top_stocks", () => load("folioprism_top_stocks"), { limit: z.number().optional() });
serve("folioprism_prism_view", ({ section }) => load(`folioprism_prism_view_${section}`), { section: z.string() });
serve(
  "folioprism_stock_exposure",
  ({ ticker }) => {
    const held = load("folioprism_stock_exposure_held");
    return ticker.toUpperCase() === held.ticker ? held : { ...load("folioprism_stock_exposure_absent"), ticker };
  },
  { ticker: z.string() },
);

await server.connect(new StdioServerTransport());
