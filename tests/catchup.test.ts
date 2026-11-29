import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runCatchUp } from "../src/catchup.ts";
import { parseConfig } from "../src/config.ts";
import type { PushMessage } from "../src/notify/pushover.ts";
import { emptyRuns, writeRuns } from "../src/state/runs.ts";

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
