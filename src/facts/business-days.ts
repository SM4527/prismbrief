/** NYSE business days in America/New_York. Dates are YYYY-MM-DD strings. */

/** NYSE full-day closures 2025-2030. A Saturday holiday closes the Friday before, a Sunday one the Monday after. */
const HOLIDAYS = new Set([
  // 2025 (includes the 2025-01-09 national day of mourning)
  "2025-01-01", "2025-01-09", "2025-01-20", "2025-02-17", "2025-04-18", "2025-05-26", "2025-06-19", "2025-07-04", "2025-09-01", "2025-11-27", "2025-12-25",
  // 2026
  "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
  // 2027
  "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
  // 2028 (New Year's Day is a Saturday: no closure on 2027-12-31)
  "2028-01-17", "2028-02-21", "2028-04-14", "2028-05-29", "2028-06-19", "2028-07-04", "2028-09-04", "2028-11-23", "2028-12-25",
  // 2029
  "2029-01-01", "2029-01-15", "2029-02-19", "2029-03-30", "2029-05-28", "2029-06-19", "2029-07-04", "2029-09-03", "2029-11-22", "2029-12-25",
  // 2030
  "2030-01-01", "2030-01-21", "2030-02-18", "2030-04-19", "2030-05-27", "2030-06-19", "2030-07-04", "2030-09-02", "2030-11-28", "2030-12-25",
]);

const FIRST_YEAR = 2025;
const LAST_YEAR = 2030;
const DAY_MS = 86_400_000;

const toUtc = (date: string): Date => new Date(`${date}T00:00:00Z`);

/** True for Monday to Friday. */
export const isWeekday = (date: string): boolean => ![0, 6].includes(toUtc(date).getUTCDay());

/** A weekday that is not an NYSE holiday. Throws outside 2025-2030, where the holiday list ends. */
export function isBusinessDay(date: string): boolean {
  const year = Number(date.slice(0, 4));
  if (year < FIRST_YEAR || year > LAST_YEAR) throw new Error(`No NYSE holiday list for ${date}; extend src/facts/business-days.ts`);
  return isWeekday(date) && !HOLIDAYS.has(date);
}

/** Business days after `from`, up to and including `to`. Zero when `to` is not later than `from`. */
export function businessDaysBetween(from: string, to: string): number {
  const days = Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / DAY_MS);
  let count = 0;
  for (let i = 1; i <= days; i++) {
    if (isBusinessDay(new Date(toUtc(from).getTime() + i * DAY_MS).toISOString().slice(0, 10))) count++;
  }
  return count;
}
