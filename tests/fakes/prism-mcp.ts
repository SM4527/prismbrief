/**
 * Fake prism-mcp: a stdio MCP server serving the fixtures in tests/fixtures/mcp. Run by Node's built-in type stripping.
 * Options: --stack sample|personal, --detail percent|full, --config (accepted, ignored),
 * --scenario signals|round-trip|null-poll|app-unreachable|no-signalprism-status|bad-shape|tool-error (folioprism_summary isError)|recent-error (signalprism_recent isError),
 * --exposure ok (default)|bad-shape (exposure data in the wrong shape)|trace (ZETA is ranked beyond the top 50 at 0.0042%)
 *   |error-one (isError for ZETA only)|error (isError for every ticker),
 * --past ok (default)|old (no returns field)|error|bad-shape: what signalprism_recent answers for the long look-back (watchedOnly false),
 * --drift ok (default)|breached|recovering|unknown|two|gone|error|missing|bad-shape.
 * The drift variants are derived from the captured breach (folioprism_drift.json): rule 12 is the single-stock cap.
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
    drift: { type: "string", default: "ok" },
    exposure: { type: "string", default: "ok" },
    past: { type: "string", default: "ok" },
    config: { type: "string" },
  },
});

const FIXTURES = path.join(import.meta.dirname, "..", "fixtures", "mcp");
const load = (name: string) => JSON.parse(readFileSync(path.join(FIXTURES, `${name}.json`), "utf8"));

const scenarioFile: Record<string, string> = {
  signals: "synthetic_signalprism_recent.with_signals",
  "round-trip": "synthetic_signalprism_recent.round_trip",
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
/** The long look-back for "How past signals did". */
function pastSignals() {
  if (values.past === "error") throw new Error("fake failure");
  const past = load("synthetic_signalprism_recent.past_returns");
  if (values.past === "bad-shape") past.signals[0].returns.horizons[0].excessPp = "high";
  if (values.past === "old") for (const signal of past.signals) delete signal.returns;
  return past;
}

serve("signalprism_recent", ({ watchedOnly }) => {
  if (String(watchedOnly) === "false") return pastSignals();
  if (scenario === "recent-error") throw new Error("fake failure");
  return load(pick("signalprism_recent", "signalprism_recent"));
}, {
  days: z.number().optional(),
  heldOnly: z.boolean().optional(),
  watchedOnly: z.boolean().optional(),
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
    if (values.exposure === "bad-shape") return { found: true, ticker, portfolioPct: "high" };
    if (values.exposure === "error" || (values.exposure === "error-one" && ticker.toUpperCase() === "ZETA")) throw new Error("fake failure");
    if (values.exposure === "trace" && ticker.toUpperCase() === "ZETA") return load("synthetic_folioprism_stock_exposure.trace");
    const held = load("folioprism_stock_exposure_held");
    return ticker.toUpperCase() === held.ticker ? held : { ...load("folioprism_stock_exposure_absent"), ticker };
  },
  { ticker: z.string() },
);

interface FakeRule {
  id: number;
  [key: string]: unknown;
}

/** The captured sample result, with the single-stock cap (id 12) and the Technology sector (id 9) changed per variant. */
function driftResult(variant: string) {
  const captured = load("folioprism_drift");
  const change = (id: number, fields: object) =>
    captured.rules.map((rule: FakeRule) => (rule.id === id ? { ...rule, ...fields } : rule));
  const rulesFor: Record<string, () => FakeRule[]> = {
    breached: () => captured.rules,
    ok: () => change(12, { status: "ok", actual: 9.8, subjects: [] }),
    recovering: () => change(12, { recovering: true, actual: 9.8, subjects: [{ ticker: "AAPL", pct: 9.8, overCap: false }] }),
    unknown: () => change(12, { status: "unknown", reason: "low_coverage", actual: null, subjects: [] }),
    two: () => captured.rules.map((rule: FakeRule) => (rule.id === 9 ? { ...rule, status: "breached", actual: 56.2 } : rule)),
    gone: () => captured.rules.filter((rule: FakeRule) => rule.id !== 12),
  };
  return { ...captured, rules: rulesFor[variant]() };
}

if (values.drift !== "missing") {
  serve("folioprism_drift", () => {
    if (values.drift === "error") throw new Error("fake failure");
    return values.drift === "bad-shape" ? { rules: "none" } : driftResult(values.drift);
  });
}

await server.connect(new StdioServerTransport());
