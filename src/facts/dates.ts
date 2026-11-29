const EASTERN = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The calendar date (YYYY-MM-DD) in America/New_York, whatever the system time zone. */
export const etDate = (now: Date): string => EASTERN.format(now);

const EASTERN_CLOCK = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Minutes since midnight in America/New_York, whatever the system time zone. */
export function etMinutes(now: Date): number {
  const part = (type: string) => Number(EASTERN_CLOCK.formatToParts(now).find((p) => p.type === type)?.value);
  return part("hour") * 60 + part("minute");
}

/** Whole days from one YYYY-MM-DD date to another. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** The most recent Sunday on or before `date` (YYYY-MM-DD): the start of the current weekly cycle. */
export function latestSunday(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - day.getUTCDay());
  return day.toISOString().slice(0, 10);
}

/**
 * A weekly brief is due when none exists since the most recent Sunday 00:00 ET, Sunday itself included.
 * `lastBriefDate` and `todayEt` are America/New_York dates (YYYY-MM-DD).
 */
export const weeklyDue = (lastBriefDate: string | null, todayEt: string): boolean =>
  lastBriefDate === null || lastBriefDate < latestSunday(todayEt);
