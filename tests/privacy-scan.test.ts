import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "../src/paths.ts";

const script = path.join(REPO_ROOT, "scripts", "privacy-scan.mjs");
const scan = (folder: string) => spawnSync("node", [script, folder], { encoding: "utf8" });

function folderWith(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "prismbrief-scan-"));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
  return dir;
}

describe("privacy scan", () => {
  it("passes on a clean folder", () => {
    expect(scan(folderWith({ "a.json": '{"port": 8420}' })).status).toBe(0);
  });

  it("fails on a personal port", () => {
    const result = scan(folderWith({ "a.json": `{"port": ${"84"}30}` }));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("personal port");
  });

  it("allows each personal port once in the README only", () => {
    expect(scan(folderWith({ "README.md": `Personal stacks use ${"84"}30 and ${"85"}10.` })).status).toBe(0);
    expect(scan(folderWith({ "README.md": `${"84"}30 and ${"84"}30` })).status).toBe(1);
  });

  it("fails on a Pushover value but not on a lock-file hash", () => {
    const secret = `PUSHOVER_APP_TOKEN=${"a".repeat(30)}`;
    expect(scan(folderWith({ "notes.txt": secret })).status).toBe(1);
    expect(scan(folderWith({ "package-lock.json": `{"integrity": "sha512-${"a".repeat(80)}"}` })).status).toBe(0);
  });

  it("exempts CLAUDE.md from the port check only", () => {
    expect(scan(folderWith({ "CLAUDE.md": `Never use ${"84"}30 or ${"85"}10.` })).status).toBe(0);
    const secret = `PUSHOVER_USER_KEY=${"b".repeat(30)}`;
    expect(scan(folderWith({ "CLAUDE.md": secret })).status).toBe(1);
  });

  it("fails on a personal config file", () => {
    expect(scan(folderWith({ "config.local.json": "{}" })).status).toBe(1);
  });

  it("passes on this repo", () => {
    expect(spawnSync("node", [script], { cwd: REPO_ROOT, encoding: "utf8" }).status).toBe(0);
  });
});
