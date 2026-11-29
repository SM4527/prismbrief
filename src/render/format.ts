import { Decimal } from "decimal.js";
import { dec } from "../facts/decimal.ts";

const MARKDOWN_SPECIAL = /[|*_`[\]<>]/g;

/** One decimal, half up, so 1.45 shows as 1.5. Rendering only; facts keep full precision. */
const one = (value: Decimal): string => value.toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toFixed(1);

/** "1.4%" */
export const pct = (value: string): string => `${one(dec(value))}%`;

/** "+0.3 pp" or "−0.3 pp"; a change that rounds to zero has no sign. */
export function pp(value: string): string {
  const text = one(dec(value).abs());
  if (text === "0.0") return "0.0 pp";
  return `${dec(value).isNegative() ? "−" : "+"}${text} pp`;
}

/**
 * The change between two displayed values, as the difference of their rounded (1-decimal) values so the
 * line adds up: 7.96 to 8.84 shows "8.0% to 8.8% (+0.8 pp)". Display only; facts keep the exact change.
 */
export function ppShown(previous: string, current: string): string {
  const rounded = (value: string) => dec(value).toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
  return pp(rounded(current).minus(rounded(previous)).toFixed());
}

/** A public Form 4 amount with thousands separators, as a string so large values stay exact. */
export function usd(value: string): string {
  const [whole = "", fraction] = dec(value).toFixed().split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `$${grouped}${fraction ? `.${fraction}` : ""}`;
}

const DAY_LABEL = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

/** "Sun Nov 22" from a YYYY-MM-DD date, independent of the system time zone. */
export const dayLabel = (date: string): string => DAY_LABEL.format(new Date(`${date}T00:00:00Z`)).replace(",", "");

const ET_TIME = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "2026-11-27 20:02 ET" from an ISO timestamp, whatever the system time zone. Not a timestamp: returned as is. */
export function etTime(iso: string): string {
  const time = new Date(iso);
  if (Number.isNaN(time.getTime())) return iso;
  return `${ET_TIME.format(time).replace(",", "")} ET`;
}

/** Backslash-escape characters that would change Markdown structure in names from outside data. */
export const escapeMd = (text: string): string => text.replace(MARKDOWN_SPECIAL, "\\$&");
