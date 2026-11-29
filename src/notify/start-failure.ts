import { createHash } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Config } from "../config.ts";
import { sendPush } from "./pushover.ts";

const MARKER_NAME = "prismbrief-start-failure.json";
const REPEAT_MS = 23 * 60 * 60 * 1000;

const markerPath = () => path.join(os.tmpdir(), MARKER_NAME);
const hash = (message: string) => createHash("sha256").update(message).digest("hex");

function lastMarker(): { hash: string; at: number } | undefined {
  try {
    return JSON.parse(readFileSync(markerPath(), "utf8"));
  } catch {
    return undefined;
  }
}

/**
 * Push once that a scheduled run could not start, using only the environment tokens and the default Pushover
 * URL, so it works when the config is unreadable or invalid. `config` is undefined when it did not parse.
 * The same message repeats at most every 23 hours; the marker is written only after a successful send.
 * Returns whether a push was sent. A failed push is reported on stderr and never changes the exit code.
 */
export async function pushStartFailure(message: string, config: Config | undefined, env: NodeJS.ProcessEnv = process.env, now: number = Date.now()): Promise<boolean> {
  if (config && !config.pushover.enabled) return false;
  if (!env.PUSHOVER_APP_TOKEN || !env.PUSHOVER_USER_KEY) return false;
  const marker = lastMarker();
  if (marker && marker.hash === hash(message) && now - marker.at < REPEAT_MS) return false;
  try {
    await sendPush({ title: "PrismBrief couldn't start", message, priority: 1 }, env, env.PRISMBRIEF_PUSHOVER_URL);
    const temp = `${markerPath()}.tmp`;
    writeFileSync(temp, JSON.stringify({ hash: hash(message), at: now }));
    renameSync(temp, markerPath());
    return true;
  } catch (error) {
    console.error(`Start-failure push failed: ${error instanceof Error ? error.message : error}`);
    return false;
  }
}

/** Forget the last start failure once a scheduled run starts successfully. */
export function clearStartFailure(): void {
  rmSync(markerPath(), { force: true });
}
