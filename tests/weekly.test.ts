import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseConfig } from "../src/config.ts";
import { REPO_ROOT } from "../src/paths.ts";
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
    stateDir: "./.state-sample",
  });
  return { ...config, briefDir: path.join(root, "briefs"), stateDir: path.join(root, "state") };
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
