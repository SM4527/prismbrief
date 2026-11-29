import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const LOCK_FILE = "prismbrief.lock";
const STALE_AFTER_MS = 2 * 60 * 60 * 1000;

/** Another run holds the lock; the CLI exits with code 1. */
export class LockHeldError extends Error {}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** Why an existing lock can be taken over, or null when its owner is still running. */
async function staleReason(file: string, now: Date): Promise<string | null> {
  const held = JSON.parse(await readFile(file, "utf8")) as { pid: number; at: string };
  if (now.getTime() - Date.parse(held.at) > STALE_AFTER_MS) return "older than 2 hours";
  return alive(held.pid) ? null : "its process is gone";
}

/** Run `work` while holding `prismbrief.lock` in the state folder. A stale lock is cleared and logged. */
export async function withLock<T>(
  stateDir: string,
  work: () => Promise<T>,
  now: Date = new Date(),
  warn: (text: string) => void = console.error,
): Promise<T> {
  const file = path.join(stateDir, LOCK_FILE);
  await mkdir(stateDir, { recursive: true });
  const content = JSON.stringify({ pid: process.pid, at: now.toISOString() });
  try {
    await writeFile(file, content, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const reason = await staleReason(file, now);
    if (!reason) throw new LockHeldError(`Another PrismBrief run is in progress (${file}).`);
    warn(`Cleared stale lock: ${reason}.`);
    await writeFile(file, content);
  }
  try {
    return await work();
  } finally {
    await rm(file, { force: true });
  }
}
