import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "../src/paths.ts";

const cli = path.join(REPO_ROOT, "dist", "cli.js");
const scratch = mkdtempSync(path.join(tmpdir(), "prismbrief-test-"));

/** Run `prismbrief status` from a folder other than the repo, against the fake prism-mcp. */
function status(fakeArgs: string[], mode = "sample") {
  const config = {
    mode,
    prismMcp: { command: "node", args: ["tests/fakes/prism-mcp.ts", ...fakeArgs], configPath: "./tests/fixtures/prism-mcp.sample.json" },
    briefDir: "./out/sample",
    stateDir: "./.state-sample",
  };
  const file = path.join(scratch, `config-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(file, JSON.stringify(config));
  return spawnSync("node", [cli, "status"], {
    cwd: scratch,
    env: { ...process.env, PRISMBRIEF_CONFIG: file },
    encoding: "utf8",
  });
}

describe("prismbrief status", () => {
  it("runs against the fake prism-mcp from another working directory", () => {
    const result = status([]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("mode: sample, detail: percent");
    expect(result.stdout).toContain("folioprism: reachable (sample stack)");
    expect(result.stdout).toContain("last weekly:");
    expect(result.stdout).toContain("open failures:");
  });

  it("exits 2 when the detail level is not percent", () => {
    const result = status(["--detail", "full"]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("prism-mcp detail is full; percent required");
  });

  it("exits 2 when the reported stack does not match the mode", () => {
    const result = status(["--stack", "personal"]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("folioprism reports stack personal; config mode is sample");
  });

  it("exits 2 when prism-mcp lacks signalprism_status", () => {
    const result = status(["--scenario", "no-signalprism-status"]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("missing tool: signalprism_status");
  });

  it("exits 2 on a config that a guard refuses", () => {
    const file = path.join(scratch, "bad.json");
    writeFileSync(file, JSON.stringify({ mode: "sample", prismMcp: { command: "node", configPath: "x.json" }, briefDir: "./elsewhere", stateDir: "./.state-sample" }));
    const result = spawnSync("node", [cli, "status"], { cwd: scratch, env: { ...process.env, PRISMBRIEF_CONFIG: file }, encoding: "utf8" });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("Refusing to start");
  });
});
