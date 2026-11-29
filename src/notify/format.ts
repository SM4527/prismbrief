import { dayLabel, pct } from "../render/format.ts";
import type { BriefFacts, SignalFact } from "../facts/types.ts";
import type { PushMessage } from "./pushover.ts";

export type PushDetail = "counts" | "tickers" | "detail";

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

/** "ACME CEO", plus " 1.4%" at the detail level when the stock is in the look-through top 50. */
function signalText(signal: SignalFact, detail: PushDetail): string {
  const base = `${signal.ticker ?? "no ticker"} ${signal.role}`;
  return detail === "detail" && signal.exposure.state === "top50" ? `${base} ${pct(signal.exposure.pct)}` : base;
}

/**
 * The weekly push. `counts` has no names; `tickers` adds tickers and roles; `detail` adds each ticker's exposure.
 * Portfolio amounts never appear.
 */
export function weeklyPush(facts: BriefFacts, detail: PushDetail): PushMessage {
  const signals = facts.signals ?? [];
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

/** A fixed test message. */
export const testPush = (): PushMessage => ({ title: "PrismBrief test", message: "Test notification from PrismBrief.", priority: 0 });
