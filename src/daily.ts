import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { type Config, ConfigError } from "./config.ts";
import { etDate } from "./facts/dates.ts";
import { openLog, type RunLog } from "./log.ts";
import {
  connect,
  folioprismDataQuality,
  folioprismDrift,
  observeCalls,
  prismStatus,
  REQUIRED_TOOLS,
  requireTools,
  signalprismStatus,
} from "./mcp/client.ts";
import { isGraceCheck, realSleep, type Sleep, withGrace } from "./grace.ts";
import { assertStack } from "./mcp/guards.ts";
import { driftPush, watchdogPush } from "./notify/format.ts";
import { deliver, type Send, sendLogged } from "./notify/pushover.ts";
import { readDriftState, writeDriftState } from "./state/drift.ts";
import { withLock } from "./state/lock.ts";
import { readRuns, writeRuns } from "./state/runs.ts";
import { evaluate, type Observation } from "./watchdog/checks.ts";
import { decide } from "./watchdog/dedup.ts";
import { driftTransitions } from "./watchdog/drift.ts";

/** A dry run is a manual look; it never waits. */
const noGrace = (config: Config): Config => ({ ...config, watchdog: { ...config.watchdog, graceMaxSec: 0 } });

export interface DailyOptions {
  dryRun: boolean;
}

/**
 * Collect what the checks need. A stack mismatch refuses to start (ConfigError); any other failure means
 * prism-mcp is not answering. Portfolio tools are skipped unless the detail level is `percent`.
 */
async function observe(config: Config, log: RunLog): Promise<Observation> {
  let client: Client | undefined;
  try {
    client = await connect(config);
    await requireTools(client, REQUIRED_TOOLS);
    const status = await prismStatus(client);
    assertStack(status, config);
    const up = (name: string) => status.apps.some((app) => app.app === name && app.enabled && app.reachable);
    const signal = up("signalprism") ? await signalprismStatus(client) : null;
    const folio = up("folioprism") && status.detail === "percent";
    const quality = folio ? await folioprismDataQuality(client) : null;
    const drift = folio ? await observeDrift(client, log) : null;
    return { mcpUp: true, status, signal, quality, drift };
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    log.line(`prism-mcp check failed: ${(error as Error).message}`);
    return { mcpUp: false, status: null, signal: null, quality: null, drift: null };
  } finally {
    await client?.close();
  }
}

/** Any drift failure (tool missing, app error, wrong shape) is reported by its own check, never as prism-mcp being down. */
async function observeDrift(client: Client, log: RunLog): Promise<Observation["drift"]> {
  try {
    return { result: await folioprismDrift(client) };
  } catch (error) {
    const reason = (error as Error).message;
    log.line(`drift failed: ${reason}`);
    return { error: reason };
  }
}

/**
 * Push each rule that just breached, and each that just recovered, one push per kind per run. The stored state
 * advances after the pushes, and not at all on a dry run or when the drift tool failed.
 */
async function driftWatch(config: Config, drift: Observation["drift"], now: Date, send: Send, log: RunLog, dryRun: boolean): Promise<void> {
  if (!drift || "error" in drift) return;
  const { breached, recovered, next } = driftTransitions(drift.result, await readDriftState(config.stateDir), now);
  log.line(`drift: ${drift.result.rules.length} rules, ${breached.length} newly breached, ${recovered.length} recovered`);
  if (breached.length > 0) await sendLogged(send, driftPush(breached, "breached", config.pushover.detail), log);
  if (recovered.length > 0) await sendLogged(send, driftPush(recovered, "recovered", config.pushover.detail), log);
  if (!dryRun) await writeDriftState(config.stateDir, next);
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
  sleep: Sleep = realSleep,
): Promise<number> {
  const log = openLog(config, "daily", now, options.dryRun);
  observeCalls((name, ms) => log.line(`tool ${name} ${ms} ms`));
  try {
    const work = () => watchdog(config, options, now, send, log, sleep);
    return options.dryRun ? await work() : await withLock(config.stateDir, work, now, log.line);
  } finally {
    observeCalls(undefined);
  }
}

async function watchdog(config: Config, options: DailyOptions, now: Date, send: Send, log: RunLog, sleep: Sleep): Promise<number> {
  log.line(`start${options.dryRun ? " (dry run)" : ""}`);
  const runs = await readRuns(config.stateDir);
  const attempt = async (waitedMs: number) => {
    const observed = await observe(config, log);
    return { observed, results: evaluate(observed, runs, config, new Date(now.getTime() + waitedMs)) };
  };
  const failingIds = ({ results }: Awaited<ReturnType<typeof attempt>>) => results.filter((r) => !r.ok && isGraceCheck(r.id)).map((r) => r.id);
  const { observed, results } = await withGrace(options.dryRun ? noGrace(config) : config, log, sleep, attempt, failingIds);
  const { pushes, failures, suppressed } = decide(results, runs.failures, now, config.watchdog.slowRepushDays);
  for (const result of results) log.line(`check ${result.id}: ${result.ok ? "ok" : "FAIL"}`);
  for (const id of suppressed) log.line(`push suppressed for ${id}: a weekly failure is open`);
  for (const { result, kind } of pushes) await sendLogged(send, watchdogPush(result.text, kind), log);
  await driftWatch(config, observed.drift, now, send, log, options.dryRun);
  log.line(`done: ${results.filter((r) => !r.ok).length} failing, ${pushes.length} push(es)`);
  if (!options.dryRun) {
    const lastParseErrorCount = observed.signal?.parseErrorsTotal ?? runs.lastParseErrorCount;
    await writeRuns(config.stateDir, { ...runs, failures, lastParseErrorCount, lastDaily: { at: now.toISOString(), date: etDate(now) } });
  }
  return 0;
}
