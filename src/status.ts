import type { Config } from "./config.ts";
import { connect } from "./mcp/client.ts";
import { startupGuards } from "./mcp/guards.ts";

/** Start-up checks and a one-line summary per app. A refused guard throws ConfigError (exit 2). */
export async function runStatus(config: Config): Promise<number> {
  const client = await connect(config);
  try {
    const status = await startupGuards(client, config);
    console.log(`mode: ${config.mode}, detail: ${status.detail}`);
    for (const app of status.apps) {
      const state = !app.enabled ? "disabled" : app.reachable ? "reachable" : "not reachable";
      console.log(`${app.app}: ${state} (${app.stack} stack)`);
    }
    return 0;
  } finally {
    await client.close();
  }
}
