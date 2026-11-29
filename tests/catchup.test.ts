import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runCatchUp } from "../src/catchup.ts";
import { parseConfig } from "../src/config.ts";
import type { PushMessage } from "../src/notify/pushover.ts";
import { runDailyTask } from "../src/scheduled.ts";
import { emptyRuns, readRuns, writeRuns } from "../src/state/runs.ts";
import { runWeekly } from "../src/weekly.ts";

const SUNDAY = new Date("2026-11-29T18:00:00Z");
const MONDAY = new Date("2026-11-30T18:00:00Z");
const TUESDAY = new Date("2026-12-01T18:00:00Z");
const NEXT_SUNDAY = new Date("2026-12-06T18:00:00Z");
afterEach(() => vi.restoreAllMocks());

function setup(lastWeekly: string | null) {
  const root = mkdtempSync(path.join(tmpdir(), "prismbrief-catchup-"));
  const config = {
    ...parseConfig({
      mode: "sample",
      prismMcp: { command: "node", args: ["tests/fakes/prism-mcp.ts"], configPath: "./tests/fixtures/prism-mcp.sample.json" },
      briefDir: "./out/sample",
      stateDir: "./.state-sample",
    }),
      watchdog: { graceMaxSec: 0 },
    briefDir: path.join(root, "briefs"),
    stateDir: path.join(root, "state"),
    logDir: path.join(root, "logs"),
  };
  const sent: PushMessage[] = [];
  const send = async (push: PushMessage) => (sent.push(push), true);
  const ready = writeRuns(config.stateDir, { ...emptyRuns(), lastWeekly: lastWeekly ? { at: "x", date: lastWeekly } : null });
  const briefs = () => (existsSync(config.briefDir) ? readdirSync(config.briefDir).filter((name) => name.endsWith("-weekly.md")) : []);
  const down = { ...config, prismMcp: { ...config.prismMcp, args: ["-e", "process.exit(1)", "--"] } };
  return { config, down, sent, send, ready, briefs };
}

describe("runCatchUp follows the Sunday cycle", () => {
  it("writes the brief on a Sunday when last week's is the latest", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { config, send, ready, briefs } = setup("2026-11-22");
    await ready;
    expect(await runCatchUp(config, SUNDAY, send)).toBe(0);
    expect(briefs()).toHaveLength(1);
  });

  it("writes the brief when there has never been one", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { config, send, ready, briefs } = setup(null);
    await ready;
    await runCatchUp(config, SUNDAY, send);
    expect(briefs()).toHaveLength(1);
  });

  it("writes the brief on Monday after a failed Sunday, and sends the recovery push", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { config, down, sent, send, ready, briefs } = setup("2026-11-22");
    await ready;
    expect(await runWeekly(down, { dryRun: false, json: false }, SUNDAY, send)).toBe(1);
    expect(briefs()).toHaveLength(0);
    expect(await runCatchUp(config, MONDAY, send)).toBe(0);
    expect(briefs()).toHaveLength(1);
    expect(sent.map((push) => push.message)).toContain("PrismBrief weekly is working again");
    expect((await readRuns(config.stateDir)).lastWeekly?.date).toBe("2026-11-30");
  });

  it("does nothing on Tuesday after a good Monday catch-up, then writes again the next Sunday", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { config, sent, send, ready, briefs } = setup("2026-11-22");
    await ready;
    await runCatchUp(config, MONDAY, send);
    expect(briefs()).toHaveLength(1);
    expect(sent).toHaveLength(1);

    expect(await runCatchUp(config, TUESDAY, send)).toBe(0);
    expect(briefs()).toHaveLength(1);
    expect(sent).toHaveLength(1);

    await runCatchUp(config, NEXT_SUNDAY, send);
    expect(briefs()).toHaveLength(2);
    expect(sent).toHaveLength(2);
  });
});

describe("a weekly failure and the weekly-due check", () => {
  /** Pushes about the weekly brief only; the fixtures' old fund holdings add unrelated watchdog pushes. */
  const weeklyPushes = (sent: PushMessage[]) => sent.map((p) => p.message).filter((m) => /weekly|Weekly brief/.test(m));
  const FAILED = "PrismBrief weekly failed: folioprism_summary returned an error";

  it("pushes the failure once, no extra due push on retries, and one recovery push", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { config, sent, send, ready, briefs } = setup("2026-11-22");
    await ready;
    const failing = { ...config, prismMcp: { ...config.prismMcp, args: ["tests/fakes/prism-mcp.ts", "--scenario", "tool-error"] } };

    await runDailyTask(failing, { dryRun: false }, SUNDAY, send);
    expect(weeklyPushes(sent)).toEqual([FAILED]);
    let runs = await readRuns(config.stateDir);
    expect(Object.keys(runs.failures).sort()).toContain("weekly-run");
    expect(runs.failures["weekly-brief-missing"]).toMatchObject({ lastPushedAt: null });

    const retryTwoHoursLater = new Date(SUNDAY.getTime() + 2 * 3_600_000);
    await runDailyTask(failing, { dryRun: false }, retryTwoHoursLater, send);
    expect(weeklyPushes(sent)).toEqual([FAILED]);

    await runDailyTask(failing, { dryRun: false }, MONDAY, send);
    expect(weeklyPushes(sent)).toEqual([FAILED, FAILED]);
    expect(weeklyPushes(sent).some((m) => m.startsWith("Weekly brief is due"))).toBe(false);
    expect(briefs()).toHaveLength(0);

    await runDailyTask(config, { dryRun: false }, TUESDAY, send);
    expect(weeklyPushes(sent)).toEqual([FAILED, FAILED, "PrismBrief weekly is working again"]);
    expect(briefs()).toHaveLength(1);
    runs = await readRuns(config.stateDir);
    expect(runs.failures["weekly-run"]).toBeUndefined();
    expect(runs.failures["weekly-brief-missing"]).toBeUndefined();
  }, 30_000);

  it("logs the suppressed push", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { config, send, ready } = setup("2026-11-22");
    await ready;
    const failing = { ...config, prismMcp: { ...config.prismMcp, args: ["tests/fakes/prism-mcp.ts", "--scenario", "tool-error"] } };
    await runDailyTask(failing, { dryRun: false }, SUNDAY, send);
    const [file] = readdirSync(config.logDir);
    expect(readFileSync(path.join(config.logDir, file!), "utf8")).toContain("push suppressed for weekly-brief-missing: a weekly failure is open");
  });
});

describe("runDailyTask", () => {
  it("retries a brief that failed yesterday: writes it and sends the recovery push", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { config, down, sent, send, briefs } = setup(null);
    const yesterday = new Date(SUNDAY.getTime() - 86_400_000);
    expect(await runWeekly(down, { dryRun: false, json: false }, yesterday, send)).toBe(1);
    expect(briefs()).toHaveLength(0);

    expect(await runDailyTask(config, { dryRun: false }, SUNDAY, send)).toBe(0);
    expect(briefs()).toHaveLength(1);
    const messages = sent.map((push) => push.message);
    expect(messages).toContain("PrismBrief weekly is working again");
    expect(messages.filter((m) => m.startsWith("PrismBrief weekly failed"))).toHaveLength(1);
    expect(messages.some((m) => m.startsWith("Weekly brief is due"))).toBe(false);
    const runs = await readRuns(config.stateDir);
    expect(runs.failures["weekly-run"]).toBeUndefined();
    expect(runs.lastWeekly?.date).toBe("2026-11-29");
  });

  it("does not write a brief when this week's exists, and a dry run only checks", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const recent = setup("2026-11-29");
    await recent.ready;
    await runDailyTask(recent.config, { dryRun: false }, SUNDAY, recent.send);
    expect(recent.briefs()).toHaveLength(0);
    const dry = setup(null);
    await dry.ready;
    await runDailyTask(dry.config, { dryRun: true }, SUNDAY, dry.send);
    expect(dry.briefs()).toHaveLength(0);
  });
});
