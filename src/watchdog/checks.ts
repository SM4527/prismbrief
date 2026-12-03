import type * as z from "zod";
import type { Config } from "../config.ts";
import { businessDaysBetween, isWeekday } from "../facts/business-days.ts";
import { etDate, etMinutes, latestSunday, weeklyDue } from "../facts/dates.ts";
import { fundHoldingsWarning } from "../facts/health.ts";
import type { DataQualityResult, DriftResult, PrismStatus, SignalPrismStatus } from "../mcp/schemas.ts";
import { type Runs, WEEKLY_RUN_ID } from "../state/runs.ts";

const POLL_WINDOW = { from: 7 * 60, to: 22 * 60 + 30 };
const HOUR_MS = 3_600_000;

/** One watchdog check. `text` describes the failure, or the recovery when `ok`. Never contains portfolio data. */
export interface CheckResult {
  id: string;
  ok: boolean;
  text: string;
  /** Re-pushes after `watchdog.slowRepushDays` instead of 24 hours. */
  slow: boolean;
  /** While this failure id is open the check is recorded but not pushed (its cause is already being reported). */
  suppressedBy?: string;
}

/** What the daily run saw. A null field was not collected (its app or prism-mcp was down). */
export interface Observation {
  mcpUp: boolean;
  status: PrismStatus | null;
  signal: SignalPrismStatus | null;
  quality: z.infer<typeof DataQualityResult> | null;
  /** The drift rules, or why they could not be read; null when not asked (FolioPrism down or detail not percent). */
  drift: { result: DriftResult } | { error: string } | null;
}

const check = (id: string, ok: boolean, failing: string, recovered: string, slow = false): CheckResult => ({
  id,
  ok,
  text: ok ? recovered : failing,
  slow,
});

const NAMES: Record<string, string> = { folioprism: "FolioPrism", signalprism: "SignalPrism" };

function appChecks(status: PrismStatus): CheckResult[] {
  return status.apps
    .filter((app) => app.enabled)
    .map((app) => {
      const name = NAMES[app.app] ?? app.app;
      return check(`${app.app}-reachable`, app.reachable, `${name} isn't answering`, `${name} is answering again`);
    });
}

function priceCheck(quality: NonNullable<Observation["quality"]>, now: Date, maxDays: number): CheckResult {
  const fresh = "FolioPrism prices fresh again";
  if (!quality.pricesAsOf) return check("prices-stale", false, "FolioPrism has no price time", fresh);
  const age = businessDaysBetween(etDate(new Date(quality.pricesAsOf)), etDate(now));
  return check("prices-stale", age <= maxDays, `FolioPrism prices are ${age} business days old`, fresh);
}

/** Only judged on an ET weekday between 07:00 and 22:30; outside that window the check is not evaluated. */
function pollCheck(signal: SignalPrismStatus, now: Date, maxHours: number): CheckResult[] {
  const minutes = etMinutes(now);
  if (!isWeekday(etDate(now)) || minutes < POLL_WINDOW.from || minutes > POLL_WINDOW.to) return [];
  const last = signal.lastSuccessfulPollAt;
  const ok = last !== null && now.getTime() - Date.parse(last) <= maxHours * HOUR_MS;
  const failing = last === null ? "SignalPrism has no successful poll" : `SignalPrism has not polled successfully in over ${maxHours} hours`;
  return [check("signalprism-polling", ok, failing, "SignalPrism is polling again")];
}

/** Fails only when the count is higher than at the last daily run; a lower count is simply the new baseline. */
function parseCheck(signal: SignalPrismStatus, baseline: number | null): CheckResult[] {
  const total = signal.parseErrorsTotal;
  if (total === null) return [];
  const rose = baseline !== null && total > baseline;
  return [check("parse-errors", !rose, `SignalPrism parse errors rose from ${baseline} to ${total}`, "SignalPrism parse errors steady again")];
}

/** Fails while the weekly brief is due: none since the most recent Sunday 00:00 ET. */
function weeklyCheck(runs: Runs, now: Date): CheckResult {
  const today = etDate(now);
  const due = weeklyDue(runs.lastWeekly?.date ?? null, today);
  const result = check("weekly-brief-missing", !due, `Weekly brief is due: none since ${latestSunday(today)}`, "Weekly brief is current again");
  return { ...result, suppressedBy: WEEKLY_RUN_ID };
}

/**
 * Run every check the observation allows. A check that could not be evaluated is left out, so it neither
 * fails nor recovers. Without a running prism-mcp only the prism-mcp check is reported.
 */
export function evaluate(observed: Observation, runs: Runs, config: Config, now: Date): CheckResult[] {
  const mcp = check("prism-mcp", observed.mcpUp, "prism-mcp is not starting or answering", "prism-mcp is answering again");
  const { status, signal, quality, drift } = observed;
  if (!observed.mcpUp || !status) return [mcp, weeklyCheck(runs, now)];
  const { watchdog, weekly } = config;
  return [
    mcp,
    check("detail-level", status.detail === "percent", "prism-mcp detail level is not percent", "prism-mcp detail level is percent again"),
    ...appChecks(status),
    ...(quality ? [priceCheck(quality, now, watchdog.priceStaleBusinessDays)] : []),
    ...(signal ? [...pollCheck(signal, now, watchdog.pollStaleHours), ...parseCheck(signal, runs.lastParseErrorCount)] : []),
    weeklyCheck(runs, now),
    ...(quality ? [fundCheck(quality, weekly.fundHoldingsMaxDays, etDate(now))] : []),
    ...(drift ? [driftCheck(drift)] : []),
  ];
}

/** The drift tool itself failing is a system failure; breaches are handled apart, in `driftTransitions`. */
function driftCheck(drift: NonNullable<Observation["drift"]>): CheckResult {
  const failing = "error" in drift ? `Drift check failed: ${drift.error}. Needs prism-mcp 0.4.0+ and FolioPrism 1.4.0+.` : "";
  return check("drift-unavailable", !("error" in drift), failing, "Drift check is working again");
}

function fundCheck(quality: NonNullable<Observation["quality"]>, maxDays: number, today: string): CheckResult {
  const warning = fundHoldingsWarning(quality, maxDays, today);
  return check("fund-holdings-age", warning === null, warning ?? "", "Fund holdings are fresh again", true);
}
