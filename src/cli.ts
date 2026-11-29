#!/usr/bin/env node
import { parseArgs } from "node:util";
import { ConfigError, loadConfig } from "./config.ts";
import { testPush } from "./notify/format.ts";
import { deliver } from "./notify/pushover.ts";
import { runCatchUp } from "./catchup.ts";
import { runDailyTask } from "./scheduled.ts";
import { runStatus } from "./status.ts";
import { runWeekly } from "./weekly.ts";

const COMMANDS = ["run", "catch-up", "test-push", "status"];

async function main(): Promise<number> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { "dry-run": { type: "boolean" }, json: { type: "boolean" }, config: { type: "string" } },
  });
  const [command, kind] = positionals;
  if (!command || !COMMANDS.includes(command)) {
    console.error(`Usage: prismbrief <${COMMANDS.join("|")}>`);
    return 2;
  }
  if (values.json && !values["dry-run"]) throw new ConfigError("--json requires --dry-run");
  const config = loadConfig(values.config ? { ...process.env, PRISMBRIEF_CONFIG: values.config } : process.env);
  if (command === "status") return runStatus(config);
  if (command === "test-push") {
    const sent = await deliver(config, testPush(), { force: true });
    if (sent) console.log("Test push sent.");
    return 0;
  }
  if (command === "catch-up") return runCatchUp(config);
  if (command === "run" && kind === "daily") return runDailyTask(config, { dryRun: values["dry-run"] ?? false });
  if (command === "run" && kind === "weekly") {
    return runWeekly(config, { dryRun: values["dry-run"] ?? false, json: values.json ?? false });
  }
  console.error(`${command}: not implemented yet`);
  return 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = error instanceof ConfigError ? 2 : 1;
}
