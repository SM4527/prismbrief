import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "../src/paths.ts";

const cli = path.join(REPO_ROOT, "dist", "cli.js");
const register = path.join(REPO_ROOT, "scripts", "register-tasks.ps1");
const example = path.join(REPO_ROOT, "config.example.json");

const dryRun = (configPath: string, ...extra: string[]) =>
  spawnSync("powershell", ["-NoProfile", "-File", register, "-ConfigPath", configPath, ...extra, "-DryRun"], { encoding: "utf8" });

describe.skipIf(process.platform !== "win32")("register-tasks.ps1 -DryRun", () => {
  it("registers only the daily task, with absolute paths and the repo as start folder", () => {
    const result = dryRun(example);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Would register 'PrismBrief Daily'");
    expect(result.stdout).not.toContain("Would register 'PrismBrief Weekly'");
    expect(result.stdout).not.toContain("run weekly");
    expect(result.stdout).toMatch(/(Would remove the old|No old) 'PrismBrief Weekly' task/);
    expect(result.stdout).toContain(`"${path.join(REPO_ROOT, "dist", "cli.js")}" run daily --config "${example}"`);
    expect(result.stdout).toContain(`(start in ${path.resolve(REPO_ROOT)})`);
    expect(result.stdout).toContain("node.exe");
  });

  it("refuses a relative or missing config path", () => {
    expect(dryRun("config.example.json").status).not.toBe(0);
    expect(dryRun(path.join(REPO_ROOT, "no-such-config.json")).status).not.toBe(0);
  });
});

describe.skipIf(process.platform !== "win32")("register-tasks.ps1 -EnvFile", () => {
  const scratch = mkdtempSync(path.join(tmpdir(), "prismbrief-envfile-"));
  const envFile = path.join(scratch, "tokens.env");
  writeFileSync(envFile, "SECRET_MARKER=do-not-print\n");

  it("starts node with --env-file before cli.js in the task and prints the path, not the contents", () => {
    const result = dryRun(example, "-EnvFile", envFile);
    expect(result.status).toBe(0);
    const lines = result.stdout.split("\n").filter((line) => line.startsWith("Would register"));
    expect(lines).toHaveLength(1);
    for (const line of lines) expect(line).toContain(`node.exe" --env-file="${envFile}" "${path.join(REPO_ROOT, "dist", "cli.js")}"`);
    expect(result.stdout + result.stderr).not.toContain("do-not-print");
  });

  it("is left out when not given", () => {
    expect(dryRun(example).stdout).not.toContain("--env-file");
  });

  it("refuses a relative or missing env file", () => {
    expect(dryRun(example, "-EnvFile", "tokens.env").status).not.toBe(0);
    expect(dryRun(example, "-EnvFile", path.join(scratch, "missing.env")).status).not.toBe(0);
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
