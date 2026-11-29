import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { Config } from "../config.ts";
import { REPO_ROOT } from "../paths.ts";
import { PrismStatus } from "./schemas.ts";

/** Start prism-mcp as a child process over stdio and connect to it. */
export async function connect(config: Config): Promise<Client> {
  const { command, args, configPath } = config.prismMcp;
  const transport = new StdioClientTransport({ command, args: [...args, "--config", configPath], cwd: REPO_ROOT });
  const client = new Client({ name: "prismbrief", version: "0.0.0" });
  await client.connect(transport);
  return client;
}

/** Call `prism_status` and validate its `structuredContent`; the text part is never read. */
export async function prismStatus(client: Client): Promise<PrismStatus> {
  const result = await client.callTool({ name: "prism_status", arguments: {} });
  if (result.isError) throw new Error("prism_status returned an error");
  return PrismStatus.parse(result.structuredContent);
}
