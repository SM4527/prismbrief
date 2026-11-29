import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseConfig } from "../src/config.ts";
import { DataQualityResult, PrismStatus, SignalPrismStatus } from "../src/mcp/schemas.ts";
import { REPO_ROOT } from "../src/paths.ts";
import { emptyRuns, type Runs } from "../src/state/runs.ts";
import { type CheckResult, evaluate, type Observation } from "../src/watchdog/checks.ts";
import { decide } from "../src/watchdog/dedup.ts";

const fixture = (name: string) => JSON.parse(readFileSync(path.join(REPO_ROOT, "tests", "fixtures", "mcp", `${name}.json`), "utf8"));
const config = parseConfig({
  mode: "sample",
  prismMcp: { command: "node", configPath: "./tests/fixtures/prism-mcp.sample.json" },
  briefDir: "./out/sample",
  stateDir: "./.state-sample",
});

/** Sunday 2026-11-29, 13:00 ET: the fixtures' own time. */
const SUNDAY = new Date("2026-11-29T18:00:00Z");

function observed(overrides: Partial<Observation> = {}, quality: object = {}, signal: object = {}): Observation {
  return {
    mcpUp: true,
    status: PrismStatus.parse(fixture("prism_status")),
    signal: SignalPrismStatus.parse({ ...fixture("signalprism_status"), ...signal }),
    quality: DataQualityResult.parse({ ...fixture("folioprism_data_quality"), ...quality }),
    ...overrides,
  };
}

/** A weekly brief written on the fixtures' Sunday, so the weekly check passes unless a test says otherwise. */
const CURRENT: Runs = { ...emptyRuns(), lastWeekly: { at: "x", date: "2026-11-29" } };
const run = (obs: Observation, now: Date, runs: Runs = CURRENT) => evaluate(obs, runs, config, now);
const find = (results: CheckResult[], id: string) => results.find((r) => r.id === id);
const FRESH_FUNDS = { oldestFundHoldings: { ticker: "VTI", asOf: "2026-11-01" } };

describe("evaluate", () => {
  it("passes when everything is fresh (weekend: polling not judged)", () => {
    const results = run(observed({}, FRESH_FUNDS), SUNDAY);
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(find(results, "signalprism-polling")).toBeUndefined();
  });

  it("reports only prism-mcp and the weekly check when prism-mcp is down", () => {
    const results = run({ mcpUp: false, status: null, signal: null, quality: null }, SUNDAY);
    expect(results.map((r) => r.id)).toEqual(["prism-mcp", "weekly-brief-missing"]);
    expect(results[0]).toEqual({ id: "prism-mcp", ok: false, text: "prism-mcp is not starting or answering", slow: false });
  });

  it("fails an app that is not reachable and skips a disabled one", () => {
    const status = PrismStatus.parse(fixture("prism_status"));
    status.apps[0]!.reachable = false;
    status.apps[1]!.enabled = false;
    const results = run(observed({ status }, FRESH_FUNDS), SUNDAY);
    expect(find(results, "folioprism-reachable")).toMatchObject({ ok: false, text: "FolioPrism isn't answering" });
    expect(find(results, "signalprism-reachable")).toBeUndefined();
  });

  it("fails when the detail level is not percent", () => {
    const status = PrismStatus.parse({ ...fixture("prism_status"), detail: "full" });
    expect(find(run(observed({ status, quality: null }), SUNDAY), "detail-level")?.ok).toBe(false);
  });

  it("skips the FolioPrism checks when no data quality was collected", () => {
    const ids = run(observed({ quality: null }), SUNDAY).map((r) => r.id);
    expect(ids).not.toContain("prices-stale");
    expect(ids).not.toContain("fund-holdings-age");
  });
});

describe("prices stale", () => {
  const prices = (now: string, asOf = "2026-11-28T01:02:40.000Z") =>
    find(run(observed({}, { ...FRESH_FUNDS, pricesAsOf: asOf }), new Date(now)), "prices-stale");

  it("allows 2 business days and fails the third", () => {
    expect(prices("2026-12-01T15:00:00Z")?.ok).toBe(true);
    expect(prices("2026-12-02T15:00:00Z")).toMatchObject({ ok: false, text: "FolioPrism prices are 3 business days old" });
  });

  it("does not count weekends or holidays", () => {
    expect(prices("2026-11-30T15:00:00Z")?.ok).toBe(true);
    expect(prices("2026-11-27T15:00:00Z", "2026-11-26T01:00:00.000Z")?.ok).toBe(true);
  });

  it("uses the New York date of the price time", () => {
    expect(prices("2026-12-01T15:00:00Z", "2026-11-28T04:59:00.000Z")?.ok).toBe(true);
  });

  it("fails without a price time", () => {
    expect(prices("2026-12-01T15:00:00Z", null as unknown as string)?.ok).toBe(false);
  });
});

describe("SignalPrism polling", () => {
  const TUESDAY_10_ET = new Date("2026-12-01T15:00:00Z");
  const polled = (hoursAgo: number, now = TUESDAY_10_ET) =>
    find(run(observed({}, FRESH_FUNDS, { lastSuccessfulPollAt: new Date(now.getTime() - hoursAgo * 3_600_000).toISOString() }), now), "signalprism-polling");

  it("allows 6 hours and fails past it", () => {
    expect(polled(6)?.ok).toBe(true);
    expect(polled(6.1)).toMatchObject({ ok: false, text: "SignalPrism has not polled successfully in over 6 hours" });
  });

  it("fails when there has never been a successful poll", () => {
    const obs = observed({}, FRESH_FUNDS, { lastSuccessfulPollAt: null });
    expect(find(run(obs, TUESDAY_10_ET), "signalprism-polling")?.text).toBe("SignalPrism has no successful poll");
  });

  it("is judged only on an ET weekday from 07:00 to 22:30", () => {
    expect(polled(1, new Date("2026-12-01T11:59:00Z"))).toBeUndefined();
    expect(polled(1, new Date("2026-12-01T12:00:00Z"))?.ok).toBe(true);
    expect(polled(1, new Date("2026-12-02T03:30:00Z"))?.ok).toBe(true);
    expect(polled(1, new Date("2026-12-02T03:31:00Z"))).toBeUndefined();
    expect(polled(1, new Date("2026-12-05T15:00:00Z"))).toBeUndefined();
  });
});

describe("parse errors", () => {
  const parse = (total: number | null, baseline: number | null) =>
    find(run(observed({}, FRESH_FUNDS, { parseErrorsTotal: total }), SUNDAY, { ...emptyRuns(), lastParseErrorCount: baseline }), "parse-errors");

  it("fails only when the count rises above the last daily run", () => {
    expect(parse(3, 2)).toMatchObject({ ok: false, text: "SignalPrism parse errors rose from 2 to 3" });
    expect(parse(2, 2)?.ok).toBe(true);
  });

  it("treats a lower count (database reset) as fine, and a first run as a baseline", () => {
    expect(parse(0, 5)?.ok).toBe(true);
    expect(parse(7, null)?.ok).toBe(true);
  });

  it("is not judged without a count", () => {
    expect(parse(null, 2)).toBeUndefined();
  });
});

describe("weekly brief missing (the due rule)", () => {
  const weekly = (lastDate: string | null, now: Date) =>
    find(run(observed({}, FRESH_FUNDS), now, { ...emptyRuns(), lastWeekly: lastDate ? { at: "x", date: lastDate } : null }), "weekly-brief-missing");
  const MONDAY = new Date("2026-11-30T18:00:00Z");

  it("passes once a brief exists since the most recent Sunday, Sunday included", () => {
    expect(weekly("2026-11-29", SUNDAY)?.ok).toBe(true);
    expect(weekly("2026-11-30", new Date("2026-12-01T18:00:00Z"))?.ok).toBe(true);
  });

  it("fails while one is due: on Sunday before it is written, and on Monday after a failed Sunday", () => {
    expect(weekly("2026-11-22", SUNDAY)).toMatchObject({ ok: false, text: "Weekly brief is due: none since 2026-11-29" });
    expect(weekly("2026-11-22", MONDAY)?.ok).toBe(false);
  });

  it("fails when there has never been a brief", () => {
    expect(weekly(null, SUNDAY)?.ok).toBe(false);
  });
});

describe("fund holdings age", () => {
  const funds = (asOf: string, stale: object[] = []) =>
    find(run(observed({}, { oldestFundHoldings: { ticker: "VTI", asOf }, staleFundHoldings: stale }), SUNDAY), "fund-holdings-age");

  it("fails past weekly.fundHoldingsMaxDays, as a slow check", () => {
    expect(funds("2026-08-01")?.ok).toBe(true);
    expect(funds("2026-07-31")).toMatchObject({ ok: false, slow: true, text: expect.stringContaining("121 days old") });
  });

  it("stays quiet when FolioPrism already lists the fund as stale", () => {
    expect(funds("2026-01-01", [{ ticker: "VTI", asOf: "2026-01-01" }])?.ok).toBe(true);
  });
});

describe("decide", () => {
  const fail = (id: string, slow = false): CheckResult => ({ id, ok: false, text: `${id} failing`, slow });
  const ok = (id: string): CheckResult => ({ id, ok: true, text: `${id} fine`, slow: false });
  const T0 = new Date("2026-12-01T12:00:00Z");
  const later = (hours: number) => new Date(T0.getTime() + hours * 3_600_000);

  it("pushes a new failure once and not again within 24 hours", () => {
    const first = decide([fail("a")], {}, T0, 7);
    expect(first.pushes.map((p) => [p.result.id, p.kind])).toEqual([["a", "failing"]]);
    expect(decide([fail("a")], first.failures, later(22.9), 7).pushes).toEqual([]);
  });

  it("pushes again from 23 hours on and keeps the original start", () => {
    const first = decide([fail("a")], {}, T0, 7);
    const again = decide([fail("a")], first.failures, later(23), 7);
    expect(again.pushes).toHaveLength(1);
    expect(again.failures.a).toEqual({ since: T0.toISOString(), lastPushedAt: later(23).toISOString() });
  });

  it("pushes a persistent failure every day when runs are a few seconds under 24 hours apart", () => {
    let failures = decide([fail("a")], {}, T0, 7).failures;
    let pushed = 1;
    for (let day = 1; day <= 4; day++) {
      const at = new Date(T0.getTime() + day * 86_400_000 - day * 5_000);
      const next = decide([fail("a")], failures, at, 7);
      pushed += next.pushes.length;
      failures = next.failures;
    }
    expect(pushed).toBe(5);
  });

  it("pushes one recovery and then forgets the failure", () => {
    const first = decide([fail("a")], {}, T0, 7);
    const recovered = decide([ok("a")], first.failures, later(2), 7);
    expect(recovered.pushes.map((p) => p.kind)).toEqual(["recovered"]);
    expect(recovered.failures).toEqual({});
    expect(decide([ok("a")], recovered.failures, later(3), 7).pushes).toEqual([]);
  });

  it("does not push for a check that is fine and was never failing", () => {
    expect(decide([ok("a")], {}, T0, 7).pushes).toEqual([]);
  });

  it("re-pushes a slow check only after slowRepushDays", () => {
    const first = decide([fail("fund-holdings-age", true)], {}, T0, 7);
    expect(first.pushes).toHaveLength(1);
    expect(decide([fail("fund-holdings-age", true)], first.failures, later(24 * 7 - 2), 7).pushes).toEqual([]);
    expect(decide([fail("fund-holdings-age", true)], first.failures, later(24 * 7 - 1), 7).pushes).toHaveLength(1);
  });

  describe("suppressed while a weekly failure is open", () => {
    const due = (ok = false): CheckResult => ({ id: "weekly-brief-missing", ok, text: ok ? "current again" : "due", slow: false, suppressedBy: "weekly-run" });
    const weeklyOpen = { "weekly-run": { since: T0.toISOString(), lastPushedAt: T0.toISOString() } };

    it("records the failure without pushing and reports it as suppressed", () => {
      const result = decide([due()], weeklyOpen, later(24), 7);
      expect(result.pushes).toEqual([]);
      expect(result.suppressed).toEqual(["weekly-brief-missing"]);
      expect(result.failures["weekly-brief-missing"]).toEqual({ since: later(24).toISOString(), lastPushedAt: null });
      expect(result.failures["weekly-run"]).toEqual(weeklyOpen["weekly-run"]);
    });

    it("keeps its start time and stays quiet on later runs", () => {
      const first = decide([due()], weeklyOpen, later(24), 7);
      const again = decide([due()], first.failures, later(48), 7);
      expect(again.pushes).toEqual([]);
      expect(again.failures["weekly-brief-missing"]?.since).toBe(later(24).toISOString());
    });

    it("clears silently on recovery: nothing was pushed, so no recovery push", () => {
      const first = decide([due()], weeklyOpen, later(24), 7);
      const cleared = decide([due(true)], first.failures, later(48), 7);
      expect(cleared.pushes).toEqual([]);
      expect(cleared.failures["weekly-brief-missing"]).toBeUndefined();
    });

    it("pushes as normal when no weekly failure is open", () => {
      const result = decide([due()], {}, T0, 7);
      expect(result.pushes.map((p) => p.kind)).toEqual(["failing"]);
      expect(result.suppressed).toEqual([]);
    });

    it("pushes once the weekly failure is gone but the check still fails", () => {
      const first = decide([due()], weeklyOpen, later(24), 7);
      const withoutWeekly = { ...first.failures };
      delete withoutWeekly["weekly-run"];
      const result = decide([due()], withoutWeekly, later(48), 7);
      expect(result.pushes.map((p) => p.kind)).toEqual(["failing"]);
      expect(result.failures["weekly-brief-missing"]).toEqual({ since: later(24).toISOString(), lastPushedAt: later(48).toISOString() });
    });
  });

  it("keeps the state of a check that was not evaluated", () => {
    const first = decide([fail("a")], {}, T0, 7);
    const skipped = decide([], first.failures, later(100), 7);
    expect(skipped.pushes).toEqual([]);
    expect(skipped.failures).toEqual(first.failures);
  });
});
