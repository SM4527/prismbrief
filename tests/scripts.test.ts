import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "../src/paths.ts";

const cli = path.join(REPO_ROOT, "dist", "cli.js");
const register = path.join(REPO_ROOT, "scripts", "register-tasks.ps1");
const example = path.join(REPO_ROOT, "config.example.json");

const dryRun = (configPath: string) =>
  spawnSync("powershell", ["-NoProfile", "-File", register, "-ConfigPath", configPath, "-DryRun"], { encoding: "utf8" });

describe.skipIf(process.platform !== "win32")("register-tasks.ps1 -DryRun", () => {
  it("prints both tasks with absolute paths and the repo as start folder", () => {
    const result = dryRun(example);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Would register 'PrismBrief Weekly'");
    expect(result.stdout).toContain("Would register 'PrismBrief Daily'");
    expect(result.stdout).toContain(`"${path.join(REPO_ROOT, "dist", "cli.js")}" run weekly --config "${example}"`);
    expect(result.stdout).toContain(`(start in ${path.resolve(REPO_ROOT)})`);
    expect(result.stdout).toContain("node.exe");
  });

  it("refuses a relative or missing config path", () => {
    expect(dryRun("config.example.json").status).not.toBe(0);
    expect(dryRun(path.join(REPO_ROOT, "no-such-config.json")).status).not.toBe(0);
  });
});

describe("--config", () => {
  it("overrides PRISMBRIEF_CONFIG", () => {
    const scratch = mkdtempSync(path.join(tmpdir(), "prismbrief-config-"));
    const file = path.join(scratch, "config.json");
    writeFileSync(file, JSON.stringify({ mode: "sample", prismMcp: { command: "node", args: ["tests/fakes/prism-mcp.ts"], configPath: "./tests/fixtures/prism-mcp.sample.json" }, briefDir: "./out/sample", stateDir: "./.state-sample" }));
    const result = spawnSync("node", [cli, "status", "--config", file], { cwd: scratch, env: { ...process.env, PRISMBRIEF_CONFIG: path.join(scratch, "missing.json") }, encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("mode: sample");
  });
});
