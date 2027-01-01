import { Decimal } from "decimal.js";
import { dec } from "../facts/decimal.ts";

const MARKDOWN_SPECIAL = /[\\|*_`[\]<>]/g;

/** One decimal, half up, so 1.45 shows as 1.5. Rendering only; facts keep full precision. */
const one = (value: Decimal): string => value.toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toFixed(1);

/** "1.4%". A value above zero that would round to 0.0 shows as "<0.1%"; exactly zero stays "0.0%". */
export function pct(value: string): string {
  const number = dec(value);
  const text = one(number);
  return number.gt(0) && text === "0.0" ? "<0.1%" : `${text}%`;
}

/** "0.42%": two decimals, half up, for small look-through weights. A value above zero that would round to 0.00 shows as "<0.01%". */
export function pct2(value: string): string {
  const number = dec(value);
  const text = number.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
  return number.gt(0) && text === "0.00" ? "<0.01%" : `${text}%`;
}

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

/** "59%": a share of a count as a whole percent, half up. */
export const pctWhole = (part: number, of: number): string => `${dec(part).times(100).div(of).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0)}%`;

const MILLION = new Decimal(1_000_000);
const BILLION = new Decimal(1_000_000_000);

/**
 * A public Form 4 amount in whole dollars, half up. From $1,000,000 up it is compact with one decimal
 * ("$16.3M", "$1.2B"); below that it has thousands separators ("$345,638"). Decimal maths throughout.
 */
export function usd(value: string): string {
  const whole = dec(value).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  if (whole.lt(MILLION)) return `$${whole.toFixed().replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
  const millions = whole.div(MILLION).toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
  if (millions.lt(1000)) return `$${millions.toFixed(1)}M`;
  return `$${whole.div(BILLION).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toFixed(1)}B`;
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
