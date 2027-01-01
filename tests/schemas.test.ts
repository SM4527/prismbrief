import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AllocationViewResult,
  ClustersResult,
  DataQualityResult,
  DriftResult,
  PastSignalsResult,
  PrismStatus,
  RegionsViewResult,
  SectorsViewResult,
  SignalPrismStatus,
  SignalsResult,
  StockExposureResult,
  SummaryResult,
  TopStocksResult,
} from "../src/mcp/schemas.ts";
import { REPO_ROOT } from "../src/paths.ts";

const DIR = path.join(REPO_ROOT, "tests", "fixtures", "mcp");

const SCHEMAS = [
  ["prism_status", PrismStatus],
  ["signalprism_status", SignalPrismStatus],
  ["signalprism_recent.past", PastSignalsResult],
  ["signalprism_recent", SignalsResult],
  ["signalprism_clusters", ClustersResult],
  ["folioprism_summary", SummaryResult],
  ["folioprism_data_quality", DataQualityResult],
  ["folioprism_top_stocks", TopStocksResult],
  ["folioprism_stock_exposure", StockExposureResult],
  ["folioprism_prism_view_allocation", AllocationViewResult],
  ["folioprism_prism_view_sectors", SectorsViewResult],
  ["folioprism_prism_view_regions", RegionsViewResult],
  ["folioprism_drift", DriftResult],
] as const;

const files = readdirSync(DIR).filter((file) => file.endsWith(".json"));
const base = (file: string) => file.replace(/^synthetic_/, "");
const schemaFor = (file: string) => SCHEMAS.find(([prefix]) => base(file).startsWith(prefix))?.[1];

describe("fixtures", () => {
  it.each(files)("%s validates against its schema", (file) => {
    const schema = schemaFor(file);
    expect(schema, `no schema for ${file}`).toBeDefined();
    expect(schema!.safeParse(JSON.parse(readFileSync(path.join(DIR, file), "utf8"))).success).toBe(true);
  });

  it("every tool PrismBrief captures has a schema and a fixture", () => {
    const script = readFileSync(path.join(REPO_ROOT, "scripts", "capture-fixtures.ts"), "utf8");
    const tools = [...script.slice(script.indexOf("const TOOLS"), script.indexOf("];")).matchAll(/"([a-z_]+)"/g)].map((m) => m[1]!);
    for (const tool of tools) {
      expect(files.some((file) => base(file).startsWith(tool) && schemaFor(file)), tool).toBe(true);
    }
  });

  it("round_trip is optional: a signal without it still parses", () => {
    const recent = JSON.parse(readFileSync(path.join(DIR, "synthetic_signalprism_recent.with_signals.json"), "utf8"));
    expect(recent.signals[0].round_trip).toBeUndefined();
    expect(SignalsResult.safeParse(recent).success).toBe(true);
  });

  it("a corrupted fixture fails", () => {
    const status = JSON.parse(readFileSync(path.join(DIR, "prism_status.json"), "utf8"));
    status.detail = "everything";
    expect(PrismStatus.safeParse(status).success).toBe(false);
  });

  it("no fixture has a valueCents key", () => {
    for (const file of files) expect(readFileSync(path.join(DIR, file), "utf8"), file).not.toContain("valueCents");
  });

  it("FolioPrism fixtures hold no dollar amounts", () => {
    for (const file of files.filter((f) => base(f).startsWith("folioprism_"))) {
      expect(readFileSync(path.join(DIR, file), "utf8"), file).not.toMatch(/\$|usd/i);
    }
  });
});
