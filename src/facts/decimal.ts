import { Decimal } from "decimal.js";

/** Parse a tool number or a config string without going through JS float arithmetic. */
export const dec = (value: number | string): Decimal => new Decimal(String(value));

/** Plain decimal notation, no rounding. */
export const str = (value: Decimal): string => value.toFixed();

/** Convert a record of tool numbers to decimal strings. */
export const strRecord = (record: Record<string, number>): Record<string, string> =>
  Object.fromEntries(Object.entries(record).map(([key, value]) => [key, str(dec(value))]));
