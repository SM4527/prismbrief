import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { REPO_ROOT } from "../src/paths.ts";
import { type FakePushover, startFakePushover } from "./fakes/pushover.ts";

const run = promisify(execFile);
const cli = path.join(REPO_ROOT, "dist", "cli.js");
const scratch = mkdtempSync(path.join(tmpdir(), "prismbrief-start-"));
const TOKENS = { PUSHOVER_APP_TOKEN: "fake-token", PUSHOVER_USER_KEY: "fake-user" };

let pushover: FakePushover;
let tempDir: string;
let counter = 0;

beforeAll(async () => {
  pushover = await startFakePushover();
});
afterAll(() => pushover.close());
beforeEach(() => {
  pushover.received.length = 0;
  tempDir = path.join(scratch, `tmp-${++counter}`);
  mkdirSync(tempDir);
});

const marker = () => path.join(tempDir, "prismbrief-start-failure.json");

function writeConfig(overrides: Record<string, unknown> = {}, fakeArgs: string[] = ["--stack", "personal"]): string {
  const dir = path.join(scratch, `cfg-${++counter}`);
  const config = {
    mode: "personal",
    prismMcp: { command: process.execPath, args: [path.join(REPO_ROOT, "tests", "fakes", "prism-mcp.ts"), ...fakeArgs], configPath: path.join(dir, "mcp.json") },
    briefDir: path.join(dir, "briefs"),
    stateDir: path.join(dir, "state"),
    logDir: path.join(dir, "logs"),
    pushover: { enabled: true },
    ...overrides,
  };
  mkdirSync(dir);
  const file = path.join(dir, "config.json");
  writeFileSync(file, JSON.stringify(config));
  return file;
}

/** Run the CLI with its own temp folder and the fake Pushover server; returns the exit code and stderr. */
async function prismbrief(args: string[], config: string, env: Record<string, string> = TOKENS) {
  const base = { ...process.env, PUSHOVER_APP_TOKEN: "", PUSHOVER_USER_KEY: "" };
  try {
    const { stderr } = await run("node", [cli, ...args], {
      cwd: scratch,
      env: { ...base, ...env, PRISMBRIEF_CONFIG: config, PRISMBRIEF_PUSHOVER_URL: pushover.url, TEMP: tempDir, TMP: tempDir, TMPDIR: tempDir },
    });
    return { code: 0, stderr };
  } catch (error) {
    const { code, stderr } = error as { code: number; stderr: string };
    return { code, stderr };
  }
}

const missing = () => path.join(scratch, "missing.json");

describe("start-failure push", () => {
  it("pushes once, high priority, with the refusal text only, and exits 2", async () => {
    const result = await prismbrief(["run", "daily"], missing());
    expect(result.code).toBe(2);
    expect(pushover.received).toHaveLength(1);
    const [push] = pushover.received;
    expect(push?.title).toBe("PrismBrief couldn't start");
    expect(push?.priority).toBe("1");
    expect(push?.message).toContain("config file not found or unreadable");
  });

  it("does not repeat the same failure within 23 hours", async () => {
    await prismbrief(["run", "weekly"], missing());
    await prismbrief(["run", "weekly"], missing());
    expect(pushover.received).toHaveLength(1);
  });

  it("pushes a different failure immediately", async () => {
    await prismbrief(["run", "daily"], missing());
    const bad = path.join(scratch, "bad.json");
    writeFileSync(bad, "not json");
    await prismbrief(["run", "daily"], bad);
    expect(pushover.received).toHaveLength(2);
    expect(pushover.received[1]?.message).toContain("not valid JSON");
  });

  it("pushes for a start-up guard refusal, and a successful start clears the marker", async () => {
    await prismbrief(["run", "daily"], writeConfig({}, ["--detail", "full"]));
    expect(pushover.received[0]?.message).toContain("percent required");
    expect(existsSync(marker())).toBe(true);
    const result = await prismbrief(["run", "weekly"], writeConfig({ pushover: { enabled: false } }));
    expect(result.code).toBe(0);
    expect(existsSync(marker())).toBe(false);
  });

  it("never pushes for --dry-run or status", async () => {
    await prismbrief(["run", "weekly", "--dry-run"], missing());
    await prismbrief(["run", "daily", "--dry-run"], missing());
    await prismbrief(["status"], missing());
    expect(pushover.received).toHaveLength(0);
    expect(existsSync(marker())).toBe(false);
  });

  it("does nothing and does not crash without the env tokens", async () => {
    const result = await prismbrief(["run", "daily"], missing(), {});
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("Refusing to start");
    expect(pushover.received).toHaveLength(0);
  });

  it("does not push when the config parsed with pushover.enabled false", async () => {
    const result = await prismbrief(["run", "daily"], writeConfig({ pushover: { enabled: false } }, ["--stack", "sample"]));
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("config mode is personal");
    expect(pushover.received).toHaveLength(0);
  });
});
