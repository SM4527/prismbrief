import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type * as z from "zod";
import type { Config } from "../config.ts";
import { REPO_ROOT } from "../paths.ts";
import { VERSION } from "../version.ts";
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
} from "./schemas.ts";

/** Start prism-mcp as a child process over stdio and connect to it. */
export async function connect(config: Config): Promise<Client> {
  const { command, args, configPath } = config.prismMcp;
  const transport = new StdioClientTransport({ command, args: [...args, "--config", configPath], cwd: REPO_ROOT });
  const client = new Client({ name: "prismbrief", version: VERSION });
  await client.connect(transport);
  return client;
}

let observer: ((name: string, ms: number) => void) | undefined;

/** Report each tool call's name and duration (never its arguments or result) to `fn`; `undefined` stops. */
export const observeCalls = (fn: typeof observer): void => {
  observer = fn;
};

/** A tool answered with an error (as opposed to returning data in the wrong shape). */
export class ToolError extends Error {}

/** prism-mcp does not offer the tool at all (an older version), as opposed to the tool answering with an error. */
export class ToolMissingError extends ToolError {}

/** A tool returned data that does not match its schema. */
export class SchemaError extends Error {}

/** Call a tool and validate its `structuredContent`; the text part is never read. */
async function call<S extends z.ZodType>(client: Client, name: string, args: Record<string, unknown>, schema: S): Promise<z.infer<S>> {
  const start = performance.now();
  try {
    const result = await client.callTool({ name, arguments: args });
    if (result.isError) throw new ToolError(`${name} returned an error`);
    const parsed = schema.safeParse(result.structuredContent);
    if (!parsed.success) {
      const path = parsed.error.issues[0]?.path.join(".") || "(root)";
      throw new SchemaError(`${name} returned data in an unexpected shape at ${path}`);
    }
    return parsed.data;
  } finally {
    observer?.(name, Math.round(performance.now() - start));
  }
}

/** Every prism-mcp tool PrismBrief calls. */
export const REQUIRED_TOOLS = [
  "prism_status",
  "signalprism_status",
  "signalprism_recent",
  "signalprism_clusters",
  "folioprism_summary",
  "folioprism_top_stocks",
  "folioprism_prism_view",
  "folioprism_stock_exposure",
  "folioprism_data_quality",
];

/** Throw a clear error when prism-mcp does not offer a tool PrismBrief needs. */
export async function requireTools(client: Client, names: string[]): Promise<void> {
  const offered = new Set((await client.listTools()).tools.map((tool) => tool.name));
  const missing = names.filter((name) => !offered.has(name));
  if (missing.length > 0) throw new Error(`missing tool: ${missing.join(", ")}`);
}

export const prismStatus = (client: Client) => call(client, "prism_status", {}, PrismStatus);
export const signalprismStatus = (client: Client) => call(client, "signalprism_status", {}, SignalPrismStatus);
export const folioprismSummary = (client: Client) => call(client, "folioprism_summary", {}, SummaryResult);
export const folioprismDataQuality = (client: Client) => call(client, "folioprism_data_quality", {}, DataQualityResult);
export const folioprismTopStocks = (client: Client, limit = 50) => call(client, "folioprism_top_stocks", { limit }, TopStocksResult);
export const folioprismAllocation = (client: Client) =>
  call(client, "folioprism_prism_view", { section: "allocation" }, AllocationViewResult);
export const folioprismSectors = (client: Client) =>
  call(client, "folioprism_prism_view", { section: "sectors" }, SectorsViewResult);
export const folioprismRegions = (client: Client) =>
  call(client, "folioprism_prism_view", { section: "regions" }, RegionsViewResult);
export const folioprismStockExposure = (client: Client, ticker: string) =>
  call(client, "folioprism_stock_exposure", { ticker }, StockExposureResult);
/**
 * Drift rules (prism-mcp 0.4.0, FolioPrism 1.4.0). Not in REQUIRED_TOOLS, so an older prism-mcp does not stop
 * every run: a missing tool is a ToolError, which callers report as "drift not available".
 */
export async function folioprismDrift(client: Client): Promise<DriftResult> {
  await requireTools(client, ["folioprism_drift"]).catch((error: Error) => {
    throw new ToolMissingError(`${error.message}; needs prism-mcp 0.4.0`);
  });
  return call(client, "folioprism_drift", {}, DriftResult);
}
export const signalprismRecent =(client: Client, days: number) =>
  call(client, "signalprism_recent", { days, heldOnly: true }, SignalsResult);
/**
 * Every signal in the window with its past returns, held or not. `watchedOnly: false` keeps companies since removed
 * from the watch list, as SignalPrism's Score check does; the default drops them and their results.
 */
export const signalprismPastSignals = (client: Client, days: number) =>
  call(client, "signalprism_recent", { days, watchedOnly: false }, PastSignalsResult);
export const signalprismClusters = (client: Client, days: number) =>
  call(client, "signalprism_clusters", { days }, ClustersResult);
