import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseConfig } from "../src/config.ts";
import { REPO_ROOT } from "../src/paths.ts";
import { ConfigError } from "../src/config.ts";
import type { PushMessage } from "../src/notify/pushover.ts";
import { readRuns } from "../src/state/runs.ts";
import { runWeekly } from "../src/weekly.ts";

const NOW = new Date("2026-11-29T18:00:00Z");
const cli = path.join(REPO_ROOT, "dist", "cli.js");

/** A sample config whose output folders are temporary, so tests never touch ./out/sample. */
function tempConfig() {
  const root = mkdtempSync(path.join(tmpdir(), "prismbrief-weekly-"));
  const config = parseConfig({
    mode: "sample",
    prismMcp: { command: "node", args: ["tests/fakes/prism-mcp.ts"], configPath: "./tests/fixtures/prism-mcp.sample.json" },
    briefDir: "./out/sample",
    watchdog: { graceMaxSec: 0 },
    stateDir: "./.state-sample",
  });
  return { ...config, briefDir: path.join(root, "briefs"), stateDir: path.join(root, "state"), logDir: path.join(root, "logs") };
}

afterEach(() => vi.restoreAllMocks());

describe("runWeekly", () => {
  it("writes the dated brief, latest.md and the snapshot, with no temp files left", async () => {
    const config = tempConfig();
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await runWeekly(config, { dryRun: false, json: false }, NOW)).toBe(0);
    const dated = readdirSync(config.briefDir).filter((name) => name.endsWith("-weekly.md"));
    expect(dated).toHaveLength(1);
    const brief = readFileSync(path.join(config.briefDir, dated[0]!), "utf8");
    expect(readFileSync(path.join(config.briefDir, "latest.md"), "utf8")).toBe(brief);
    expect(brief).toContain("First brief; changes start next week.");
    expect(readdirSync(config.briefDir).some((name) => name.endsWith(".tmp"))).toBe(false);
    expect(existsSync(path.join(config.stateDir, "snapshot-2026-11-29.json"))).toBe(true);
  });

  it("a dry run prints the brief and writes nothing", async () => {
    const config = tempConfig();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await runWeekly(config, { dryRun: true, json: false }, NOW)).toBe(0);
    expect(String(log.mock.calls[0]?.[0])).toContain("# PrismBrief");
    expect(existsSync(config.briefDir)).toBe(false);
    expect(existsSync(config.stateDir)).toBe(false);
  });

  it("a dry run with json prints the facts", async () => {
    const config = tempConfig();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await runWeekly(config, { dryRun: true, json: true }, NOW);
    expect(JSON.parse(String(log.mock.calls[0]?.[0])).date).toBe("2026-11-29");
  });
});

/** The same config running the fake prism-mcp with other arguments. */
const withFake = (config: ReturnType<typeof tempConfig>, ...args: string[]) => ({
  ...config,
  prismMcp: { ...config.prismMcp, args: ["tests/fakes/prism-mcp.ts", ...args] },
});

function recorder() {
  const sent: PushMessage[] = [];
  return { sent, send: async (push: PushMessage) => (sent.push(push), true) };
}

const hoursAfter = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
const options = { dryRun: false, json: false };

describe("runWeekly pushes and records", () => {
  it("pushes the counts, records the run and logs without brief text", async () => {
    const config = tempConfig();
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { sent, send } = recorder();
    expect(await runWeekly(config, options, NOW, send)).toBe(0);
    expect(sent).toEqual([
      { title: "PrismBrief · week to Sun Nov 29", message: "0 insider buys in your holdings · 1 cluster · 1 data warning. Open your brief.", priority: 0 },
    ]);
    const runs = await readRuns(config.stateDir);
    expect(runs.lastWeekly).toEqual({ at: NOW.toISOString(), date: "2026-11-29" });
    const [file] = readdirSync(config.logDir);
    const log = readFileSync(path.join(config.logDir, file!), "utf8");
    expect(log).toContain("weekly start");
    expect(log).toMatch(/weekly tool folioprism_summary [0-9]+ ms/);
    expect(log).toContain("weekly push sent (normal)");
    expect(log).not.toContain("PrismBrief");
    expect(log).not.toContain("holdings");
  });

  it("a dry run shows the would-be push and sends nothing", async () => {
    const config = tempConfig();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const { sent, send } = recorder();
    await runWeekly(config, { dryRun: true, json: false }, NOW, send);
    expect(sent).toHaveLength(1);
    expect(existsSync(config.logDir)).toBe(false);
    expect(String(log.mock.calls[0]?.[0])).toContain("# PrismBrief");
  });
});

describe("runWeekly degrades a section on a tool error", () => {
  const logText = (config: ReturnType<typeof tempConfig>) => readFileSync(path.join(config.logDir, readdirSync(config.logDir)[0]!), "utf8");
  const brief = (config: ReturnType<typeof tempConfig>) => readFileSync(path.join(config.briefDir, "latest.md"), "utf8");

  it("one failing exposure ticker keeps the others, warns in the brief and the push, and logs no error text", async () => {
    const config = withFake(tempConfig(), "--scenario", "signals", "--exposure", "error-one");
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { sent, send } = recorder();
    expect(await runWeekly(config, options, NOW, send)).toBe(0);
    expect(brief(config)).toContain("Exposure unavailable for 1 ticker.");
    expect(brief(config)).toContain("11.2%");
    expect(sent[0]?.message).toContain("2 data warnings");
    expect(logText(config)).not.toContain("fake failure");
    expect(logText(config)).not.toContain("Exposure unavailable");
  });

  it("every exposure call failing still writes the brief", async () => {
    const config = withFake(tempConfig(), "--scenario", "signals", "--exposure", "error");
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await runWeekly(config, options, NOW, async () => true)).toBe(0);
    expect(brief(config)).toContain("Exposure unavailable this week.");
  });

  it("a drift tool error blanks the drift section and still writes the brief", async () => {
    const config = withFake(tempConfig(), "--drift", "error");
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await runWeekly(config, options, NOW, async () => true)).toBe(0);
    expect(brief(config)).toContain("Drift rules are not available");
    expect(brief(config)).toContain("folioprism\\_drift returned an error; drift unavailable this week.");
  });

  it("a core tool error still fails the run", async () => {
    const config = withFake(tempConfig(), "--scenario", "recent-error");
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { sent, send } = recorder();
    expect(await runWeekly(config, options, NOW, send)).toBe(1);
    expect(sent[0]?.message).toBe("PrismBrief weekly failed: signalprism_recent returned an error");
  });
});

describe("runWeekly failures", () => {
  it("pushes the reason once, writes no brief, records it, and says recovered once", async () => {
    const config = tempConfig();
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { sent, send } = recorder();
    const down = { ...config, prismMcp: { ...config.prismMcp, args: ["-e", "process.exit(1)", "--"] } };
    expect(await runWeekly(down, options, NOW, send)).toBe(1);
    expect(await runWeekly(down, options, hoursAfter(1), send)).toBe(1);
    expect(sent).toEqual([{ title: "PrismBrief watchdog", message: "PrismBrief weekly failed: prism-mcp is not starting or answering", priority: 1 }]);
    expect(existsSync(config.briefDir)).toBe(false);
    expect(Object.keys((await readRuns(config.stateDir)).failures)).toEqual(["weekly-run"]);
    expect((await readRuns(config.stateDir)).lastWeekly).toBeNull();

    expect(await runWeekly(config, options, hoursAfter(2), send)).toBe(0);
    expect(sent.map((p) => p.message)).toContain("PrismBrief weekly is working again");
    expect(sent.filter((p) => p.message === "PrismBrief weekly is working again")).toHaveLength(1);
    expect((await readRuns(config.stateDir)).failures).toEqual({});
  });

  it("names the app that is not answering and writes no partial brief", async () => {
    const config = tempConfig();
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { sent, send } = recorder();
    expect(await runWeekly(withFake(config, "--scenario", "app-unreachable"), options, NOW, send)).toBe(1);
    expect(sent.map((p) => [p.message, p.priority])).toEqual([["PrismBrief weekly failed: FolioPrism isn't answering", 1]]);
    expect(existsSync(config.briefDir)).toBe(false);
  });

  it("reports a tool error with its reason only", async () => {
    const config = tempConfig();
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { sent, send } = recorder();
    expect(await runWeekly(withFake(config, "--scenario", "tool-error"), options, NOW, send)).toBe(1);
    expect(sent[0]?.message).toBe("PrismBrief weekly failed: folioprism_summary returned an error");
  });

  it("a guard refusal throws ConfigError and pushes nothing", async () => {
    const config = tempConfig();
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { sent, send } = recorder();
    await expect(runWeekly(withFake(config, "--detail", "full"), options, NOW, send)).rejects.toBeInstanceOf(ConfigError);
    expect(sent).toEqual([]);
  });
});

describe("prismbrief run weekly --json", () => {
  it("is rejected with exit 2 without --dry-run", () => {
    const scratch = mkdtempSync(path.join(tmpdir(), "prismbrief-cli-"));
    const file = path.join(scratch, "config.json");
    writeFileSync(file, JSON.stringify({ mode: "sample", prismMcp: { command: "node", configPath: "./x.json" }, briefDir: "./out/sample", stateDir: "./.state-sample" }));
    const result = spawnSync("node", [cli, "run", "weekly", "--json"], { cwd: scratch, env: { ...process.env, PRISMBRIEF_CONFIG: file }, encoding: "utf8" });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("--json requires --dry-run");
  });
});
