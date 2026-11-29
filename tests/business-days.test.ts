import { describe, expect, it } from "vitest";
import { businessDaysBetween, isBusinessDay, isWeekday } from "../src/facts/business-days.ts";
import { etDate, etMinutes } from "../src/facts/dates.ts";

describe("isBusinessDay", () => {
  it.each([
    ["2025-01-09", "national day of mourning"],
    ["2025-04-18", "Good Friday 2025"],
    ["2027-03-26", "Good Friday 2027"],
    ["2029-03-30", "Good Friday 2029"],
    ["2030-04-19", "Good Friday 2030"],
    ["2025-11-27", "Thanksgiving 2025"],
    ["2026-04-03", "Good Friday 2026"],
    ["2026-06-19", "Juneteenth on a Friday"],
    ["2026-07-03", "Independence Day on a Saturday closes Friday"],
    ["2026-11-26", "Thanksgiving 2026"],
    ["2027-06-18", "Juneteenth on a Saturday closes Friday"],
    ["2027-07-05", "Independence Day on a Sunday closes Monday"],
    ["2027-12-24", "Christmas on a Saturday closes Friday"],
    ["2028-04-14", "Good Friday 2028"],
    ["2030-11-28", "Thanksgiving 2030"],
  ])("%s is closed (%s)", (date) => {
    expect(isBusinessDay(date)).toBe(false);
  });

  it("is open when New Year's Day falls on a Saturday", () => {
    expect(isBusinessDay("2027-12-31")).toBe(true);
    expect(isBusinessDay("2028-01-03")).toBe(true);
  });

  it("is open on an ordinary weekday and closed on a weekend", () => {
    expect(isBusinessDay("2026-11-27")).toBe(true);
    expect(isBusinessDay("2026-11-28")).toBe(false);
    expect(isWeekday("2026-11-29")).toBe(false);
  });

  it("refuses dates outside the list rather than guessing", () => {
    expect(() => isBusinessDay("2031-01-02")).toThrow("No NYSE holiday list");
  });
});

describe("businessDaysBetween", () => {
  it("counts days after the start up to and including the end", () => {
    expect(businessDaysBetween("2026-11-23", "2026-11-23")).toBe(0);
    expect(businessDaysBetween("2026-11-23", "2026-11-25")).toBe(2);
  });

  it("skips weekends and holidays", () => {
    expect(businessDaysBetween("2026-11-20", "2026-11-23")).toBe(1);
    expect(businessDaysBetween("2026-11-25", "2026-11-27")).toBe(1);
    expect(businessDaysBetween("2026-11-24", "2026-11-30")).toBe(3);
  });

  it("is zero when the end is not later", () => {
    expect(businessDaysBetween("2026-11-27", "2026-11-20")).toBe(0);
  });
});

describe("Eastern time", () => {
  it("uses New York, not the system zone", () => {
    const lateEvening = new Date("2026-11-30T03:30:00Z");
    expect(etDate(lateEvening)).toBe("2026-11-29");
    expect(etMinutes(lateEvening)).toBe(22 * 60 + 30);
  });

  it("follows daylight saving", () => {
    expect(etMinutes(new Date("2026-07-01T11:10:00Z"))).toBe(7 * 60 + 10);
  });
});
