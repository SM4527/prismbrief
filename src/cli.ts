#!/usr/bin/env node
import { parseArgs } from "node:util";
import { ConfigError, loadConfig } from "./config.ts";
import { runStatus } from "./status.ts";

const COMMANDS = ["run", "catch-up", "test-push", "status"];

async function main(): Promise<number> {
  const { positionals } = parseArgs({ allowPositionals: true, options: { "dry-run": { type: "boolean" } } });
  const [command] = positionals;
  if (!command || !COMMANDS.includes(command)) {
    console.error(`Usage: prismbrief <${COMMANDS.join("|")}>`);
    return 2;
  }
  const config = loadConfig();
  if (command === "status") return runStatus(config);
  console.error(`${command}: not implemented yet`);
  return 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = error instanceof ConfigError ? 2 : 1;
}
