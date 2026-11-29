import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runCatchUp } from "../src/catchup.ts";
import { parseConfig } from "../src/config.ts";
import type { PushMessage } from "../src/notify/pushover.ts";
import { runDailyTask } from "../src/scheduled.ts";
import { emptyRuns, readRuns, writeRuns } from "../src/state/runs.ts";
import { runWeekly } from "../src/weekly.ts";

const NOW = new Date("2026-11-29T18:00:00Z");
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
    briefDir: path.join(root, "briefs"),
    stateDir: path.join(root, "state"),
    logDir: path.join(root, "logs"),
  };
  const sent: PushMessage[] = [];
  const send = async (push: PushMessage) => (sent.push(push), true);
  return { config, sent, send, ready: writeRuns(config.stateDir, { ...emptyRuns(), lastWeekly: lastWeekly ? { at: "x", date: lastWeekly } : null }) };
}

describe("runCatchUp", () => {
  it("does nothing when the last brief is 7 days old or less", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { config, sent, send, ready } = setup("2026-11-22");
    await ready;
    expect(await runCatchUp(config, NOW, send)).toBe(0);
    expect(sent).toEqual([]);
  });

  it("runs the weekly brief when the last one is 8 days old", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { config, sent, send, ready } = setup("2026-11-21");
    await ready;
    expect(await runCatchUp(config, NOW, send)).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it("runs the weekly brief when there has never been one", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { config, sent, send, ready } = setup(null);
    await ready;
    expect(await runCatchUp(config, NOW, send)).toBe(0);
    expect(sent).toHaveLength(1);
  });
});

describe("runDailyTask", () => {
  it("retries a brief that failed yesterday: writes it and sends the recovery push", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { config, sent, send } = setup(null);
    const yesterday = new Date(NOW.getTime() - 86_400_000);
    const down = { ...config, prismMcp: { ...config.prismMcp, args: ["tests/fakes/does-not-exist.ts"] } };
    expect(await runWeekly(down, { dryRun: false, json: false }, yesterday, send)).toBe(1);
    expect(existsSync(config.briefDir)).toBe(false);

    expect(await runDailyTask(config, { dryRun: false }, NOW, send)).toBe(0);
    expect(readdirSync(config.briefDir).some((name) => name.endsWith("-weekly.md"))).toBe(true);
    const messages = sent.map((push) => push.message);
    expect(messages).toContain("PrismBrief weekly is working again");
    expect(messages.filter((m) => m.startsWith("PrismBrief weekly failed"))).toHaveLength(1);
    const runs = await readRuns(config.stateDir);
    expect(runs.failures["weekly-run"]).toBeUndefined();
    expect(runs.lastWeekly?.date).toBe("2026-11-29");
  });

  it("does not retry when the last brief is recent, and a dry run only checks", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const recent = setup("2026-11-25");
    await recent.ready;
    await runDailyTask(recent.config, { dryRun: false }, NOW, recent.send);
    expect(existsSync(recent.config.briefDir)).toBe(false);
    const dry = setup(null);
    await dry.ready;
    await runDailyTask(dry.config, { dryRun: true }, NOW, dry.send);
    expect(existsSync(dry.config.briefDir)).toBe(false);
  });
});
