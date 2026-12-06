import path from "node:path";
import { type Config, ConfigError } from "./config.ts";
import { buildFacts, type Built } from "./facts/build.ts";
import { etDate } from "./facts/dates.ts";
import type { BriefFacts } from "./facts/types.ts";
import { realSleep, type Sleep, withGrace } from "./grace.ts";
import { openLog, type RunLog } from "./log.ts";
import { connect, observeCalls } from "./mcp/client.ts";
import { weeklyPush, watchdogPush } from "./notify/format.ts";
import { deliver, type Send, sendLogged } from "./notify/pushover.ts";
import { renderBrief } from "./render/index.ts";
import { writeAtomic } from "./state/atomic.ts";
import { readDriftState } from "./state/drift.ts";
import { withLock } from "./state/lock.ts";
import { readRuns, type Runs, WEEKLY_RUN_ID, writeRuns } from "./state/runs.ts";
import { latestBefore, saveSnapshot } from "./state/snapshots.ts";
import { VERSION } from "./version.ts";
import { decide } from "./watchdog/dedup.ts";

export interface WeeklyOptions {
  dryRun: boolean;
  json: boolean;
}

const PRISM_MCP_DOWN = "prism-mcp is not starting or answering";

/** File names use the local date (the ET date is in the brief itself). */
const LOCAL_DATE = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" });

const render = (facts: BriefFacts, config: Config) => renderBrief(facts, { version: VERSION, driftMinPp: config.weekly.driftMinPp, exposureMinPct: config.weekly.exposureMinPct });

async function build(config: Config, now: Date): Promise<Built> {
  const previous = await latestBefore(config.stateDir, etDate(now));
  const driftState = await readDriftState(config.stateDir);
  const client = await connect(config).catch(() => {
    throw new Error(PRISM_MCP_DOWN);
  });
  try {
    return await buildFacts(client, config, now, previous, driftState);
  } finally {
    await client.close();
  }
}

/** Which app did not answer, as a reason for the failure push; null when both did. */
function unanswered(facts: BriefFacts): string | null {
  const down = [facts.health.folioprism ? null : "FolioPrism", facts.health.signalprism ? null : "SignalPrism"].filter(Boolean);
  return down.length === 0 ? null : `${down.join(" and ")} ${down.length > 1 ? "aren't" : "isn't"} answering`;
}

/**
 * Build the weekly facts and render the brief. A dry run prints it (or the facts with `json`) and the would-be push,
 * and writes nothing. Otherwise both files are written atomically, then the snapshot and `runs.json`, then the push,
 * so a failed write never advances the baseline. Any failure after the guards sends a high-priority push with the
 * reason only (deduped), records it and exits 1; no partial brief is written.
 */
export async function runWeekly(
  config: Config,
  options: WeeklyOptions,
  now: Date = new Date(),
  send: Send = (push) => deliver(config, push, { dryRun: options.dryRun }),
  sleep: Sleep = realSleep,
): Promise<number> {
  const log = openLog(config, "weekly", now, options.dryRun);
  if (options.dryRun) return dryRun(config, options, now, send, log);
  observeCalls((name, ms) => log.line(`tool ${name} ${ms} ms`));
  try {
    return await withLock(config.stateDir, () => weekly(config, now, send, log, sleep), now, log.line);
  } finally {
    observeCalls(undefined);
  }
}

async function dryRun(config: Config, options: WeeklyOptions, now: Date, send: Send, log: RunLog): Promise<number> {
  const { facts } = await build(config, now);
  console.log(options.json ? JSON.stringify(facts, null, 2) : render(facts, config));
  if (!options.json) await sendLogged(send, weeklyPush(facts, config.pushover.detail, config.weekly.exposureMinPct), log);
  return 0;
}

interface Attempt {
  built: Built;
  missing: string | null;
}

/** Build the facts, re-trying while prism-mcp or an app is not answering (the machine may just have woken). */
async function buildWithGrace(config: Config, now: Date, log: RunLog, sleep: Sleep): Promise<Attempt> {
  const attempt = async (): Promise<Attempt | Error> => {
    try {
      const built = await build(config, now);
      return { built, missing: unanswered(built.facts) };
    } catch (error) {
      if ((error as Error).message === PRISM_MCP_DOWN) return error as Error;
      throw error;
    }
  };
  const failing = (result: Attempt | Error) => (result instanceof Error ? ["prism-mcp"] : result.missing ? ["apps-reachable"] : []);
  const result = await withGrace(config, log, sleep, attempt, failing);
  if (result instanceof Error) throw result;
  return result;
}

async function weekly(config: Config, now: Date, send: Send, log: RunLog, sleep: Sleep): Promise<number> {
  log.line("start");
  const runs = await readRuns(config.stateDir);
  let facts: BriefFacts;
  try {
    const { built, missing } = await buildWithGrace(config, now, log, sleep);
    if (missing) throw new Error(missing);
    const brief = render(built.facts, config);
    await writeAtomic(path.join(config.briefDir, `${LOCAL_DATE.format(now)}-weekly.md`), brief);
    await writeAtomic(path.join(config.briefDir, "latest.md"), brief);
    if (built.snapshot) await saveSnapshot(config.stateDir, built.snapshot);
    facts = built.facts;
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    return failed(config, runs, (error as Error).message, now, send, log);
  }
  const working = { id: WEEKLY_RUN_ID, ok: true, text: "PrismBrief weekly is working again", slow: false };
  const outcome = decide([working], runs.failures, now, config.watchdog.slowRepushDays);
  await writeRuns(config.stateDir, { ...runs, failures: outcome.failures, lastWeekly: { at: now.toISOString(), date: etDate(now) } });
  log.line(`brief written: ${facts.signals?.length ?? 0} signals, ${facts.health.warnings.length} warnings`);
  await sendLogged(send, weeklyPush(facts, config.pushover.detail, config.weekly.exposureMinPct), log);
  for (const { result } of outcome.pushes) await sendLogged(send, watchdogPush(result.text, "recovered"), log);
  return 0;
}

/** Record the failure and push the reason (once a day at most); the exit code is 1. */
async function failed(config: Config, runs: Runs, reason: string, now: Date, send: Send, log: RunLog): Promise<number> {
  log.line(`failed: ${reason}`);
  const failing = { id: WEEKLY_RUN_ID, ok: false, text: `PrismBrief weekly failed: ${reason}`, slow: false };
  const { pushes, failures } = decide([failing], runs.failures, now, config.watchdog.slowRepushDays);
  for (const { result } of pushes) await sendLogged(send, watchdogPush(result.text, "failing"), log);
  await writeRuns(config.stateDir, { ...runs, failures });
  return 1;
}
