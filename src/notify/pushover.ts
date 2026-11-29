import { ConfigError, type Config } from "../config.ts";
import type { RunLog } from "../log.ts";

export const PUSHOVER_URL = "https://api.pushover.net/1/messages.json";

const LIMITS = { title: 250, message: 1024, url: 512 };

/** Normal (0) or high (1). Emergency priority is never used. */
export interface PushMessage {
  title: string;
  message: string;
  priority: 0 | 1;
  url?: string;
}

const clip = (text: string, max: number): string => [...text].slice(0, max).join("");

/** Apply Pushover's length limits (in characters). */
export const fit = (push: PushMessage): PushMessage => ({
  ...push,
  title: clip(push.title, LIMITS.title),
  message: clip(push.message, LIMITS.message),
  ...(push.url ? { url: clip(push.url, LIMITS.url) } : {}),
});

/** The tokens come only from environment variables. */
function tokens(env: NodeJS.ProcessEnv): { token: string; user: string } {
  const { PUSHOVER_APP_TOKEN: token, PUSHOVER_USER_KEY: user } = env;
  if (!token || !user) throw new ConfigError("Refusing to push: set PUSHOVER_APP_TOKEN and PUSHOVER_USER_KEY.");
  return { token, user };
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * Where to POST: the default Pushover URL when `PRISMBRIEF_PUSHOVER_URL` is unset, else that value if its host is
 * loopback (a test override). Any other value is warned about and refused; it never falls back to the default.
 */
function resolveApiUrl(env: NodeJS.ProcessEnv): string {
  const override = env.PRISMBRIEF_PUSHOVER_URL;
  if (override === undefined) return PUSHOVER_URL;
  if (!URL.canParse(override) || !LOOPBACK_HOSTS.has(new URL(override).hostname)) {
    const reason = "PRISMBRIEF_PUSHOVER_URL ignored: host must be 127.0.0.1, localhost or [::1]; push not sent";
    console.error(reason);
    throw new Error(reason);
  }
  return override;
}

/** POST one message. Errors name the HTTP status only. Tests (VITEST set) can never reach the real Pushover. */
export async function sendPush(push: PushMessage, env: NodeJS.ProcessEnv = process.env, apiUrl: string = resolveApiUrl(env)): Promise<void> {
  if (process.env.VITEST && new URL(apiUrl).hostname === new URL(PUSHOVER_URL).hostname) throw new Error("real Pushover call in tests");
  const { title, message, priority, url } = fit(push);
  const body = new URLSearchParams({ ...tokens(env), title, message, priority: String(priority), ...(url ? { url } : {}) });
  const response = await fetch(apiUrl, { method: "POST", body });
  if (!response.ok) throw new Error(`Pushover returned HTTP ${response.status}`);
}

export interface DeliverOptions {
  dryRun?: boolean;
  /** Send even when `pushover.enabled` is false (test-push). */
  force?: boolean;
  /** Where to POST; tests point this at a fake server. */
  apiUrl?: string;
}

/**
 * Send in personal mode when enabled; otherwise log what would have been sent. Sample mode and dry runs
 * never reach the network. Returns whether a push was sent.
 */
export async function deliver(config: Config, push: PushMessage, options: DeliverOptions = {}, env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const send = config.mode === "personal" && !options.dryRun && (config.pushover.enabled || options.force);
  if (!send) {
    const fitted = fit(push);
    console.log(`Push not sent (${fitted.priority === 1 ? "high" : "normal"}): ${fitted.title} | ${fitted.message}`);
    return false;
  }
  await sendPush(push, env, options.apiUrl);
  return true;
}

export type Send = (push: PushMessage) => Promise<boolean>;

/** Send one push and log the outcome: priority only, never the text. */
export async function sendLogged(send: Send, push: PushMessage, log: RunLog): Promise<void> {
  const sent = await send(push);
  log.line(`push ${sent ? "sent" : "not sent"} (${push.priority === 1 ? "high" : "normal"})`);
}
