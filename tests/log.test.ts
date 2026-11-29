import os from "node:os";
import path from "node:path";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseConfig } from "../src/config.ts";
import { openLog } from "../src/log.ts";

const NOW = new Date("2026-11-29T18:00:00Z");
const DAY = 86_400_000;
const localDate = (date: Date) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);

afterEach(() => vi.restoreAllMocks());

function configWithLogs() {
  const root = mkdtempSync(path.join(os.tmpdir(), "prismbrief-log-"));
  const config = parseConfig({
    mode: "sample",
    prismMcp: { command: "node", configPath: "./tests/fixtures/prism-mcp.sample.json" },
    briefDir: "./out/sample",
    stateDir: "./.state-sample",
  });
  return { ...config, logDir: path.join(root, "logs") };
}

describe("openLog", () => {
  it("prints and appends to one file named for the local date", () => {
    const config = configWithLogs();
    const out = vi.spyOn(console, "log").mockImplementation(() => {});
    const log = openLog(config, "daily", NOW);
    log.line("check prices-stale: ok");
    log.line("done");
    expect(out).toHaveBeenCalledWith("check prices-stale: ok");
    expect(readdirSync(config.logDir)).toEqual([`${localDate(NOW)}.log`]);
    const lines = readFileSync(path.join(config.logDir, `${localDate(NOW)}.log`), "utf8").trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z daily check prices-stale: ok$/);
  });

  it("deletes log files older than 30 days and leaves the rest", () => {
    const config = configWithLogs();
    vi.spyOn(console, "log").mockImplementation(() => {});
    openLog(config, "daily", NOW).line("x");
    for (const name of [`${localDate(new Date(NOW.getTime() - 30 * DAY))}.log`, `${localDate(new Date(NOW.getTime() - 31 * DAY))}.log`, "notes.txt"]) {
      writeFileSync(path.join(config.logDir, name), "old");
    }
    openLog(config, "daily", NOW);
    const names = readdirSync(config.logDir);
    expect(names).toContain(`${localDate(new Date(NOW.getTime() - 30 * DAY))}.log`);
    expect(names).not.toContain(`${localDate(new Date(NOW.getTime() - 31 * DAY))}.log`);
    expect(names).toContain("notes.txt");
  });

  it("a dry run only prints and creates nothing", () => {
    const config = configWithLogs();
    const out = vi.spyOn(console, "log").mockImplementation(() => {});
    openLog(config, "daily", NOW, true).line("hello");
    expect(out).toHaveBeenCalledWith("hello");
    expect(existsSync(config.logDir)).toBe(false);
  });
});

describe("log folder in the config", () => {
  const repo = path.resolve("fake-root", "repo");
  const outside = path.resolve("fake-root", "private");
  const personal = {
    mode: "personal",
    prismMcp: { command: process.execPath, configPath: path.join(outside, "prism-mcp.json") },
    briefDir: path.join(outside, "briefs"),
    stateDir: path.join(outside, "state"),
  };

  it("is under the state folder in sample mode", () => {
    const sample = { mode: "sample", prismMcp: { command: "node", configPath: "./x.json" }, briefDir: "./out/sample", stateDir: "./.state-sample" };
    expect(parseConfig(sample, repo).logDir).toBe(path.join(repo, ".state-sample", "logs"));
  });

  it("defaults to ~/.prismbrief/logs in personal mode and accepts an outside folder", () => {
    expect(parseConfig(personal, repo).logDir).toBe(path.join(os.homedir(), ".prismbrief", "logs"));
    expect(parseConfig({ ...personal, logDir: path.join(outside, "logs") }, repo).logDir).toBe(path.join(outside, "logs"));
  });

  it("refuses a personal log folder inside the repo or relative", () => {
    expect(() => parseConfig({ ...personal, logDir: path.join(repo, "logs") }, repo)).toThrow(/outside the repo/);
    expect(() => parseConfig({ ...personal, logDir: "logs" }, repo)).toThrow(/absolute logDir/);
  });
});
