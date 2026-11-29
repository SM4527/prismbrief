import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LockHeldError, withLock } from "../src/state/lock.ts";
import { emptyRuns, readRuns, writeRuns } from "../src/state/runs.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "prismbrief-state-"));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

const lockFile = () => path.join(dir, "prismbrief.lock");
const NOW = new Date("2026-11-29T13:00:00Z");

/** The pid of a process that has already exited. */
const deadPid = () => spawnSync(process.execPath, ["-e", "0"]).pid;

describe("runs.json", () => {
  it("is empty before the first run and round-trips", async () => {
    expect(await readRuns(dir)).toEqual(emptyRuns());
    const runs = { ...emptyRuns(), lastParseErrorCount: 2, failures: { "prices-stale": { since: "a", lastPushedAt: "b" } } };
    await writeRuns(dir, runs);
    expect(await readRuns(dir)).toEqual(runs);
  });

  it("rejects a file of the wrong shape", async () => {
    await writeFile(path.join(dir, "runs.json"), JSON.stringify({ version: 2 }));
    await expect(readRuns(dir)).rejects.toThrow();
  });
});

describe("lock", () => {
  it("is held during the work and released after, even on failure", async () => {
    await withLock(dir, async () => expect(existsSync(lockFile())).toBe(true), NOW);
    expect(existsSync(lockFile())).toBe(false);
    await expect(withLock(dir, async () => Promise.reject(new Error("boom")), NOW)).rejects.toThrow("boom");
    expect(existsSync(lockFile())).toBe(false);
  });

  it("refuses a second run while a live process holds it", async () => {
    await writeFile(lockFile(), JSON.stringify({ pid: process.pid, at: NOW.toISOString() }));
    await expect(withLock(dir, async () => 1, NOW)).rejects.toBeInstanceOf(LockHeldError);
    expect(existsSync(lockFile())).toBe(true);
  });

  it("clears a lock whose process is gone, and logs it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await writeFile(lockFile(), JSON.stringify({ pid: deadPid(), at: NOW.toISOString() }));
    expect(await withLock(dir, async () => "ran", NOW)).toBe("ran");
    expect(log).toHaveBeenCalledWith("Cleared stale lock: its process is gone.");
  });

  it("clears a lock older than 2 hours even when its pid is alive, and logs it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const old = new Date(NOW.getTime() - 2 * 3600_000 - 1000).toISOString();
    await writeFile(lockFile(), JSON.stringify({ pid: process.pid, at: old }));
    expect(await withLock(dir, async () => "ran", NOW)).toBe("ran");
    expect(log).toHaveBeenCalledWith("Cleared stale lock: older than 2 hours.");
  });

  it("keeps a live lock just under 2 hours", async () => {
    const recent = new Date(NOW.getTime() - 2 * 3600_000 + 1000).toISOString();
    await writeFile(lockFile(), JSON.stringify({ pid: process.pid, at: recent }));
    await expect(withLock(dir, async () => 1, NOW)).rejects.toBeInstanceOf(LockHeldError);
  });
});
