import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Config, parseConfig } from "../src/config.ts";
import { runDaily } from "../src/daily.ts";
import type { PushMessage } from "../src/notify/pushover.ts";
import { emptyRuns, writeRuns } from "../src/state/runs.ts";
import { runWeekly } from "../src/weekly.ts";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "prismbrief-grace-"));
  await writeRuns(path.join(root, "state"), { ...emptyRuns(), lastWeekly: { at: "x", date: "2026-11-29" } });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

const fake = (...args: string[]) => ({ command: process.execPath, args: ["tests/fakes/prism-mcp.ts", "--stack", "personal", ...args], configPath: path.join(root, "prism-mcp.json") });
const down = () => ({ command: process.execPath, args: ["-e", "process.exit(1)", "--"], configPath: path.join(root, "prism-mcp.json") });

const configWith = (prismMcp: Config["prismMcp"]): Config =>
  parseConfig({ mode: "personal", prismMcp, briefDir: path.join(root, "briefs"), stateDir: path.join(root, "state"), logDir: path.join(root, "logs") });

/** A fake clock: sleeping records the wait and returns at once; `onSleep` can change the world, such as bringing prism-mcp up. */
function clock(onSleep: (count: number) => void = () => {}) {
  const waits: number[] = [];
  return { waits, sleep: async (ms: number) => void (waits.push(ms), onSleep(waits.length)) };
}

function recorder() {
  const sent: PushMessage[] = [];
  return { sent, send: async (push: PushMessage) => (sent.push(push), true) };
}

const SUNDAY = new Date("2026-11-29T18:00:00Z");
const MONDAY = new Date("2026-11-30T15:00:00Z");
const messages = (sent: PushMessage[]) => sent.map((push) => push.message).filter((message) => !message.startsWith("Oldest fund holdings"));
const logText = async () => {
  const dir = path.join(root, "logs");
  return (await Promise.all((await readdir(dir)).map((name) => readFile(path.join(dir, name), "utf8")))).join("\n");
};

describe("grace period in run daily", { timeout: 30_000 }, () => {
  it("does not wait when everything is healthy", async () => {
    const { waits, sleep } = clock();
    const { sent, send } = recorder();
    await runDaily(configWith(fake()), { dryRun: false }, SUNDAY, send, sleep);
    expect(waits).toEqual([]);
    expect(messages(sent)).toEqual([]);
  });

  it("recovers on the second attempt: one wait, no push, and the re-check is logged", async () => {
    const config = configWith(down());
    const { waits, sleep } = clock(() => void (config.prismMcp = fake()));
    const { sent, send } = recorder();
    await runDaily(config, { dryRun: false }, SUNDAY, send, sleep);
    expect(waits).toEqual([120_000]);
    expect(messages(sent)).toEqual([]);
    expect(await logText()).toContain("grace re-check prism-mcp attempt 1");
  });

  it("pushes once after 10 minutes of failing", async () => {
    const { waits, sleep } = clock();
    const { sent, send } = recorder();
    await runDaily(configWith(down()), { dryRun: false }, SUNDAY, send, sleep);
    expect(waits).toEqual([120_000, 120_000, 120_000, 120_000, 120_000]);
    expect(messages(sent)).toEqual(["prism-mcp is not starting or answering"]);
  });

  it("waits for an unreachable app", async () => {
    const { waits, sleep } = clock();
    await runDaily(configWith(fake("--scenario", "app-unreachable")), { dryRun: false }, SUNDAY, recorder().send, sleep);
    expect(waits).toHaveLength(5);
  });

  it("waits for SignalPrism polling", async () => {
    const { waits, sleep } = clock();
    await runDaily(configWith(fake("--scenario", "null-poll")), { dryRun: false }, MONDAY, recorder().send, sleep);
    expect(waits).toHaveLength(5);
  });

  it("never waits on a dry run", async () => {
    const { waits, sleep } = clock();
    await runDaily(configWith(down()), { dryRun: true }, SUNDAY, recorder().send, sleep);
    expect(waits).toEqual([]);
  });
});

describe("grace period in run weekly", { timeout: 30_000 }, () => {
  it("recovers on the second attempt and writes the brief without a failure push", async () => {
    const config = configWith(down());
    const { waits, sleep } = clock(() => void (config.prismMcp = fake()));
    const { sent, send } = recorder();
    expect(await runWeekly(config, { dryRun: false, json: false }, SUNDAY, send, sleep)).toBe(0);
    expect(waits).toEqual([120_000]);
    expect(messages(sent).some((message) => message.includes("failed"))).toBe(false);
  });

  it("fails with one push after 10 minutes", async () => {
    const { waits, sleep } = clock();
    const { sent, send } = recorder();
    expect(await runWeekly(configWith(down()), { dryRun: false, json: false }, SUNDAY, send, sleep)).toBe(1);
    expect(waits).toHaveLength(5);
    expect(messages(sent)).toEqual(["PrismBrief weekly failed: prism-mcp is not starting or answering"]);
  });
});
