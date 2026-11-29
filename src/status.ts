import type { Config } from "./config.ts";
import { connect, prismStatus, REQUIRED_TOOLS, requireTools } from "./mcp/client.ts";

/** Start-up checks and a one-line summary per app. Returns the exit code: 0 ok, 2 guard refused. */
export async function runStatus(config: Config): Promise<number> {
  const client = await connect(config);
  try {
    try {
      await requireTools(client, REQUIRED_TOOLS);
    } catch (error) {
      console.error(`Refusing to run: ${(error as Error).message}. Stop and update prism-mcp.`);
      return 2;
    }
    const status = await prismStatus(client);
    console.log(`mode: ${config.mode}, detail: ${status.detail}`);
    for (const app of status.apps) {
      const state = !app.enabled ? "disabled" : app.reachable ? "reachable" : "not reachable";
      console.log(`${app.app}: ${state} (${app.stack} stack)`);
    }
    if (status.detail !== "percent") {
      console.error("Refusing to run: prism-mcp detail level must be percent.");
      return 2;
    }
    const mismatch = status.apps.find((app) => app.enabled && app.stack !== config.mode);
    if (mismatch) {
      console.error(`Refusing to run: ${mismatch.app} is on the ${mismatch.stack} stack but mode is ${config.mode}.`);
      return 2;
    }
    return 0;
  } finally {
    await client.close();
  }
}
