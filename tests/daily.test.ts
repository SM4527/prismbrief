import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfigError, parseConfig } from "../src/config.ts";
import { runDaily } from "../src/daily.ts";
import type { PushMessage } from "../src/notify/pushover.ts";
import { emptyRuns, readRuns, writeRuns } from "../src/state/runs.ts";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "prismbrief-daily-"));
  // A weekly brief written on the tests' Sunday, so the weekly check passes unless a test says otherwise.
  await writeRuns(path.join(root, "state"), { ...emptyRuns(), lastWeekly: { at: "x", date: "2026-11-29" } });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

/** Personal-mode config in a temp folder, running the fake prism-mcp with extra arguments. */
const configWith = (...fakeArgs: string[]) =>
  parseConfig({
    mode: "personal",
    prismMcp: { command: process.execPath, args: ["tests/fakes/prism-mcp.ts", "--stack", "personal", ...fakeArgs], configPath: path.join(root, "prism-mcp.json") },
    briefDir: path.join(root, "briefs"),
    stateDir: path.join(root, "state"),
    watchdog: { graceMaxSec: 0 },
    logDir: path.join(root, "logs"),
  });

const SUNDAY = new Date("2026-11-29T18:00:00Z");
const hoursAfter = (date: Date, hours: number) => new Date(date.getTime() + hours * 3_600_000);

function recorder() {
  const sent: PushMessage[] = [];
  return { sent, send: async (push: PushMessage) => (sent.push(push), true) };
}

const fundPushes = (sent: PushMessage[]) => sent.filter((push) => push.message.startsWith("Oldest fund holdings"));

describe("runDaily with the fake prism-mcp", () => {
  it("pushes the old fund holdings once as a high-priority message", async () => {
    const { sent, send } = recorder();
    expect(await runDaily(configWith(), { dryRun: false }, SUNDAY, send)).toBe(0);
    expect(sent).toEqual([
      {
        title: "PrismBrief watchdog",
        message: "Oldest fund holdings are 152 days old (VTI, 2026-06-30); limit is 150 days.",
        priority: 1,
      },
    ]);
  });

  it("does not push the fund check again within 7 days, then does from 7 days less an hour", async () => {
    const config = configWith();
    const { sent, send } = recorder();
    await runDaily(config, { dryRun: false }, SUNDAY, send);
    await runDaily(config, { dryRun: false }, hoursAfter(SUNDAY, 24), send);
    await runDaily(config, { dryRun: false }, hoursAfter(SUNDAY, 24 * 7 - 2), send);
    expect(fundPushes(sent)).toHaveLength(1);
    await runDaily(config, { dryRun: false }, hoursAfter(SUNDAY, 24 * 7 - 1), send);
    expect(fundPushes(sent)).toHaveLength(2);
  });

  it("records the run and the parse-error baseline", async () => {
    await runDaily(configWith(), { dryRun: false }, SUNDAY, recorder().send);
    const runs = await readRuns(path.join(root, "state"));
    expect(runs.lastDaily).toEqual({ at: SUNDAY.toISOString(), date: "2026-11-29" });
    expect(runs.lastParseErrorCount).toBe(2);
    expect(Object.keys(runs.failures)).toEqual(["fund-holdings-age"]);
  });

  it("pushes a prism-mcp failure once and its recovery once", async () => {
    const down = parseConfig({
      ...configWith(),
      prismMcp: { command: process.execPath, args: ["-e", "process.exit(1)", "--"], configPath: path.join(root, "prism-mcp.json") },
    });
    const { sent, send } = recorder();
    await runDaily(down, { dryRun: false }, SUNDAY, send);
    await runDaily(down, { dryRun: false }, hoursAfter(SUNDAY, 1), send);
    expect(sent.map((p) => [p.message, p.priority])).toEqual([["prism-mcp is not starting or answering", 1]]);
    await runDaily(configWith(), { dryRun: false }, hoursAfter(SUNDAY, 2), send);
    expect(sent.map((p) => [p.message, p.priority])).toContainEqual(["prism-mcp is answering again", 0]);
    expect(sent.filter((p) => p.message === "prism-mcp is answering again")).toHaveLength(1);
  });

  it("reports an app that is not reachable", async () => {
    const { sent, send } = recorder();
    await runDaily(configWith("--scenario", "app-unreachable"), { dryRun: false }, SUNDAY, send);
    expect(sent.some((push) => push.message.endsWith("isn't answering"))).toBe(true);
  });

  it("fails the detail level and calls no portfolio tool", async () => {
    const { sent, send } = recorder();
    await runDaily(configWith("--detail", "full"), { dryRun: false }, SUNDAY, send);
    expect(sent.map((p) => p.message)).toEqual(["prism-mcp detail level is not percent"]);
  });

  it("refuses to start when the stack differs from the config mode", async () => {
    const mismatched = parseConfig({
      ...configWith(),
      prismMcp: { command: process.execPath, args: ["tests/fakes/prism-mcp.ts", "--stack", "sample"], configPath: path.join(root, "prism-mcp.json") },
    });
    await expect(runDaily(mismatched, { dryRun: false }, SUNDAY, recorder().send)).rejects.toBeInstanceOf(ConfigError);
  });

  it("a dry run records nothing and releases the lock", async () => {
    await rm(path.join(root, "state", "runs.json"));
    await runDaily(configWith(), { dryRun: true }, SUNDAY, recorder().send);
    expect(existsSync(path.join(root, "state", "runs.json"))).toBe(false);
    expect(existsSync(path.join(root, "state", "prismbrief.lock"))).toBe(false);
  });
});
