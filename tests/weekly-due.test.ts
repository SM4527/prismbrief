import { describe, expect, it } from "vitest";
import { etDate, latestSunday, weeklyDue } from "../src/facts/dates.ts";

describe("latestSunday", () => {
  it("is the same day on a Sunday and the previous Sunday otherwise", () => {
    expect(latestSunday("2026-11-29")).toBe("2026-11-29");
    expect(latestSunday("2026-11-30")).toBe("2026-11-29");
    expect(latestSunday("2026-12-05")).toBe("2026-11-29");
    expect(latestSunday("2026-12-06")).toBe("2026-12-06");
  });

  it("crosses month and year ends", () => {
    expect(latestSunday("2027-01-02")).toBe("2026-12-27");
  });
});

describe("weeklyDue", () => {
  it("is due on Sunday when the last brief is from an earlier week", () => {
    expect(weeklyDue("2026-11-22", "2026-11-29")).toBe(true);
  });

  it("is not due once a brief exists on or after the most recent Sunday", () => {
    expect(weeklyDue("2026-11-29", "2026-11-29")).toBe(false);
    expect(weeklyDue("2026-11-29", "2026-12-05")).toBe(false);
    expect(weeklyDue("2026-11-30", "2026-12-01")).toBe(false);
  });

  it("is due on Monday after a failed Sunday and again the next Sunday", () => {
    expect(weeklyDue("2026-11-22", "2026-11-30")).toBe(true);
    expect(weeklyDue("2026-11-30", "2026-12-06")).toBe(true);
  });

  it("is due when there has never been a brief", () => {
    expect(weeklyDue(null, "2026-11-29")).toBe(true);
  });

  it("starts the cycle at Sunday 00:00 in New York, not UTC", () => {
    const saturdayNight = new Date("2026-11-29T04:59:00Z");
    const sundayStart = new Date("2026-11-29T05:00:00Z");
    expect(etDate(saturdayNight)).toBe("2026-11-28");
    expect(etDate(sundayStart)).toBe("2026-11-29");
    expect(weeklyDue("2026-11-22", etDate(saturdayNight))).toBe(false);
    expect(weeklyDue("2026-11-22", etDate(sundayStart))).toBe(true);
  });
});
