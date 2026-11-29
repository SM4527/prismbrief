import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { type Config, ConfigError } from "./config.ts";
import { etDate } from "./facts/dates.ts";
import { connect, folioprismDataQuality, prismStatus, REQUIRED_TOOLS, requireTools, signalprismStatus } from "./mcp/client.ts";
import { assertStack } from "./mcp/guards.ts";
import { watchdogPush } from "./notify/format.ts";
import { deliver, type PushMessage } from "./notify/pushover.ts";
import { withLock } from "./state/lock.ts";
import { readRuns, writeRuns } from "./state/runs.ts";
import { evaluate, type Observation } from "./watchdog/checks.ts";
import { decide } from "./watchdog/dedup.ts";

export interface DailyOptions {
  dryRun: boolean;
}

export type Send = (push: PushMessage) => Promise<boolean>;

/**
 * Collect what the checks need. A stack mismatch refuses to start (ConfigError); any other failure means
 * prism-mcp is not answering. Portfolio tools are skipped unless the detail level is `percent`.
 */
async function observe(config: Config): Promise<Observation> {
  let client: Client | undefined;
  try {
    client = await connect(config);
    await requireTools(client, REQUIRED_TOOLS);
    const status = await prismStatus(client);
    assertStack(status, config);
    const up = (name: string) => status.apps.some((app) => app.app === name && app.enabled && app.reachable);
    const signal = up("signalprism") ? await signalprismStatus(client) : null;
    const quality = up("folioprism") && status.detail === "percent" ? await folioprismDataQuality(client) : null;
    return { mcpUp: true, status, signal, quality };
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    console.error(`prism-mcp check failed: ${(error as Error).message}`);
    return { mcpUp: false, status: null, signal: null, quality: null };
  } finally {
    await client?.close();
  }
}

/**
 * Run the watchdog checks and push only failures, repeated failures past their interval, and recoveries.
 * Exit code 0 even when a check fails: the run itself worked. A dry run pushes and records nothing.
 */
export async function runDaily(
  config: Config,
  options: DailyOptions,
  now: Date = new Date(),
  send: Send = (push) => deliver(config, push, { dryRun: options.dryRun }),
): Promise<number> {
  return withLock(config.stateDir, async () => {
    const runs = await readRuns(config.stateDir);
    const observed = await observe(config);
    const results = evaluate(observed, runs, config, now);
    const { pushes, failures } = decide(results, runs.failures, now, config.watchdog.slowRepushDays);
    for (const result of results) console.log(`check ${result.id}: ${result.ok ? "ok" : "FAIL"}`);
    for (const { result, kind } of pushes) await send(watchdogPush(result.text, kind));
    console.log(`Watchdog done: ${results.filter((r) => !r.ok).length} failing, ${pushes.length} push(es).`);
    if (!options.dryRun) {
      const lastParseErrorCount = observed.signal?.parseErrorsTotal ?? runs.lastParseErrorCount;
      await writeRuns(config.stateDir, { ...runs, failures, lastParseErrorCount, lastDaily: { at: now.toISOString(), date: etDate(now) } });
    }
    return 0;
  }, now);
}
