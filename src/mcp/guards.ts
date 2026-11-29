import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { type Config, ConfigError } from "../config.ts";
import { prismStatus, REQUIRED_TOOLS, requireTools } from "./client.ts";
import type { PrismStatus } from "./schemas.ts";

const refuse = (reason: string): never => {
  throw new ConfigError(`Refusing to run: ${reason}`);
};

/** Refuse to start when an app's stack differs from the config mode (sample vs personal). */
export function assertStack(status: PrismStatus, config: Config): void {
  const mismatch = status.apps.find((app) => app.enabled && app.stack !== config.mode);
  if (mismatch) refuse(`${mismatch.app} reports stack ${mismatch.stack}; config mode is ${config.mode}`);
}

/** Start-up checks shared by every command. Throws ConfigError (exit 2) when one fails. */
export async function startupGuards(client: Client, config: Config): Promise<PrismStatus> {
  try {
    await requireTools(client, REQUIRED_TOOLS);
  } catch (error) {
    refuse(`${(error as Error).message}; update prism-mcp.`);
  }
  const status = await prismStatus(client);
  if (status.detail !== "percent") refuse(`prism-mcp detail is ${status.detail}; percent required`);
  assertStack(status, config);
  return status;
}
