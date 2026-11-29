/**
 * Fake prism-mcp: a stdio MCP server serving fixture JSON. Run by Node's built-in type stripping.
 * Options: --stack sample|personal, --detail percent|full, and --config (accepted, ignored).
 * The prism_status payload is hand-written to the real shape; milestone 1 replaces it with a sample-stack capture.
 */
import { parseArgs } from "node:util";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import * as z from "zod";

const { values } = parseArgs({
  options: { stack: { type: "string", default: "sample" }, detail: { type: "string", default: "percent" }, config: { type: "string" } },
});

const app = (name: string, port: string, tools: string[]) => ({
  app: name,
  enabled: true,
  baseUrl: `http://127.0.0.1:${port}`,
  stack: values.stack,
  reachable: true,
  tools,
});

const output = {
  detail: values.detail,
  detailNotice: "Detail: percent. No dollar amounts or portfolio total are included.",
  apps: [app("folioprism", "8420", ["folioprism_summary"]), app("signalprism", "8500", ["signalprism_recent", "signalprism_status"])],
  notice: "Fake prism-mcp for tests.",
};

const server = new McpServer({ name: "fake-prism-mcp", version: "0.0.0" });
server.registerTool(
  "prism_status",
  { description: "Fake prism_status.", inputSchema: {}, outputSchema: { detail: z.string(), apps: z.array(z.looseObject({})) } },
  () => ({ content: [{ type: "text", text: "fake status" }], structuredContent: output }),
);
await server.connect(new StdioServerTransport());
