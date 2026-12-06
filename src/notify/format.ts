import { dayLabel, pct } from "../render/format.ts";
import { dec } from "../facts/decimal.ts";
import { isTrace } from "../facts/exposure.ts";
import type { BriefFacts, SignalFact } from "../facts/types.ts";
import type { DriftRule } from "../mcp/schemas.ts";
import type { PushMessage } from "./pushover.ts";

export type PushDetail = "counts" | "tickers" | "detail";

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

/** "ACME CEO", plus " 1.4%" at the detail level when the stock is in the look-through top 50. */
function signalText(signal: SignalFact, detail: PushDetail): string {
  const base = `${signal.ticker ?? "no ticker"} ${signal.role}`;
  return detail === "detail" && signal.exposure.state === "ranked" ? `${base} ${pct(signal.exposure.pct)}` : base;
}

/**
 * The weekly push. `counts` has no names; `tickers` adds tickers and roles; `detail` adds each ticker's exposure.
 * Signals in stocks below the exposure floor are not counted or named. Portfolio amounts never appear.
 */
export function weeklyPush(facts: BriefFacts, detail: PushDetail, exposureMinPct: string): PushMessage {
  const signals = (facts.signals ?? []).filter((signal) => !isTrace(signal.exposure, exposureMinPct));
  const warnings = facts.health.warnings.length;
  const counts = [
    plural(signals.length, "insider buy", "insider buys") + " in your holdings",
    plural(facts.clusters?.length ?? 0, "cluster"),
    warnings === 0 ? "data OK" : plural(warnings, "data warning"),
  ].join(" · ");
  const names = detail !== "counts" && signals.length > 0 ? `${signals.map((s) => signalText(s, detail)).join(", ")}. ` : "";
  return {
    title: `PrismBrief · week to ${dayLabel(facts.date)}`,
    message: `${counts}. ${names}Open your brief.`,
    priority: 0,
  };
}

/** A watchdog push: failures are high priority, recoveries normal. The text never contains portfolio data. */
export const watchdogPush = (text: string, kind: "failing" | "recovered"): PushMessage => ({
  title: kind === "failing" ? "PrismBrief watchdog" : "PrismBrief recovered",
  message: text,
  priority: kind === "failing" ? 1 : 0,
});

const fixed = (value: number): string => dec(value).toFixed(2);

/** The numbers of one breached rule: over-limit tickers for a single-stock rule, else the value against its limit or band. */
function driftNumbers(rule: DriftRule): string {
  const limit = fixed(rule.upper);
  if (rule.lower !== null) return `${fixed(rule.actual ?? 0)}%, band ${fixed(rule.lower)}–${limit}%`;
  const over = rule.subjects.filter((subject) => subject.overCap);
  if (rule.type === "single_stock" && over.length > 0) return over.map((s) => `${s.ticker} ${fixed(s.pct)}% vs limit ${limit}%`).join(", ");
  return `${fixed(rule.actual ?? 0)}% vs limit ${limit}%`;
}

/** The rule's label, with what the push level adds: over-cap tickers (single-stock only), or numbers. */
function driftRuleText(rule: DriftRule, detail: PushDetail): string {
  if (detail === "detail") return `${rule.label} (${driftNumbers(rule)})`;
  const over = rule.type === "single_stock" ? rule.subjects.filter((subject) => subject.overCap).map((s) => s.ticker) : [];
  return over.length > 0 ? `${rule.label} (${over.join(", ")})` : rule.label;
}

/**
 * The drift push for rules that just went breached, or just back in range. Normal priority. `counts` has no
 * names; `tickers` adds labels and over-limit tickers; `detail` adds the numbers. Percentages only.
 */
export function driftPush(rules: DriftRule[], kind: "breached" | "recovered", detail: PushDetail): PushMessage {
  const noun = plural(rules.length, "portfolio rule");
  const names = rules.map((rule) => (kind === "breached" ? driftRuleText(rule, detail) : rule.label)).join(", ");
  const message =
    kind === "breached"
      ? detail === "counts"
        ? `${noun} breached. Open FolioPrism.`
        : `${noun} breached: ${names}. Open FolioPrism.`
      : `${detail === "counts" ? `${noun} back in range` : `${names} back in range`}.`;
  return { title: "PrismBrief · drift", message, priority: 0 };
}

/** A fixed test message. */
export const testPush = (): PushMessage => ({ title: "PrismBrief test", message: "Test notification from PrismBrief.", priority: 0 });
