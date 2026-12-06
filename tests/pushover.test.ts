import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfigError, parseConfig } from "../src/config.ts";
import type { BriefFacts, SignalFact } from "../src/facts/types.ts";
import { testPush, weeklyPush } from "../src/notify/format.ts";
import { deliver, fit, sendPush } from "../src/notify/pushover.ts";
import { type FakePushover, startFakePushover } from "./fakes/pushover.ts";

const signal = (ticker: string, role: string, pct: string | null): SignalFact =>
  ({ ticker, role, exposure: pct ? { state: "ranked", pct, viaFunds: [] } : { state: "below-top50" } }) as SignalFact;

const facts = (signals: SignalFact[], warnings: string[] = []): BriefFacts =>
  ({ date: "2026-11-29", signals, clusters: [{}], health: { warnings } }) as unknown as BriefFacts;

const env = { PUSHOVER_APP_TOKEN: "fake-token", PUSHOVER_USER_KEY: "fake-user" };
const FLOOR = "0.01";
const two = [signal("ACME", "CEO", "1.4349"), signal("BETA", "CFO", null)];

describe("weeklyPush", () => {
  it("counts only, by default", () => {
    const push = weeklyPush(facts(two), "counts", FLOOR);
    expect(push.title).toBe("PrismBrief · week to Sun Nov 29");
    expect(push.message).toBe("2 insider buys in your holdings · 1 cluster · data OK. Open your brief.");
    expect(push.priority).toBe(0);
  });

  it("adds tickers and roles, then exposure", () => {
    expect(weeklyPush(facts(two), "tickers", FLOOR).message).toContain("ACME CEO, BETA CFO.");
    expect(weeklyPush(facts(two), "detail", FLOOR).message).toContain("ACME CEO 1.4%, BETA CFO.");
  });

  it("uses singular wording and counts warnings", () => {
    const push = weeklyPush(facts([signal("ACME", "CEO", null)], ["a", "b"]), "counts", FLOOR);
    expect(push.message).toBe("1 insider buy in your holdings · 1 cluster · 2 data warnings. Open your brief.");
  });

  it("is short and plain with no signals", () => {
    expect(weeklyPush(facts([]), "tickers", FLOOR).message).toBe("0 insider buys in your holdings · 1 cluster · data OK. Open your brief.");
  });
});

describe("weeklyPush trace floor", () => {
  const trace = signal("DUST", "CFO", "0.004");
  const withTrace = [...two, trace];

  it("does not count or name a signal below the floor", () => {
    expect(weeklyPush(facts(withTrace), "counts", FLOOR).message).toBe("2 insider buys in your holdings · 1 cluster · data OK. Open your brief.");
    expect(weeklyPush(facts(withTrace), "tickers", FLOOR).message).not.toContain("DUST");
  });

  it("counts a stock exactly at the floor", () => {
    const atFloor = [signal("EDGE", "CEO", "0.01")];
    expect(weeklyPush(facts(atFloor), "counts", FLOOR).message).toContain("1 insider buy in your holdings");
  });

  it("says 0 when every signal is trace", () => {
    expect(weeklyPush(facts([trace]), "counts", FLOOR).message).toContain("0 insider buys in your holdings");
  });
});

describe("fit", () => {
  it("limits title, message and url by characters", () => {
    const fitted = fit({ title: "t".repeat(251), message: "m".repeat(1025), url: "u".repeat(513), priority: 1 });
    expect([fitted.title.length, fitted.message.length, fitted.url?.length]).toEqual([250, 1024, 512]);
    expect(fit({ title: "😀".repeat(251), message: "x", priority: 0 }).title).toBe("😀".repeat(250));
  });

  it("leaves shorter text alone", () => {
    expect(fit({ title: "a", message: "b", priority: 0 })).toEqual({ title: "a", message: "b", priority: 0 });
  });
});

describe("sendPush", () => {
  let fake: FakePushover;
  beforeEach(async () => {
    fake = await startFakePushover();
  });
  afterEach(async () => fake.close());

  it("posts the message with the tokens from the environment", async () => {
    await sendPush({ title: "T", message: "M", priority: 1, url: "http://x" }, env, fake.url);
    expect(fake.received).toEqual([{ token: "fake-token", user: "fake-user", title: "T", message: "M", priority: "1", url: "http://x" }]);
  });

  it("refuses without tokens and sends nothing", async () => {
    await expect(sendPush(testPush(), {}, fake.url)).rejects.toBeInstanceOf(ConfigError);
    expect(fake.received).toEqual([]);
  });

  it("reports the HTTP status without the tokens", async () => {
    const failing = await startFakePushover(500);
    const error = await sendPush(testPush(), env, failing.url).catch((e: Error) => e);
    await failing.close();
    expect((error as Error).message).toBe("Pushover returned HTTP 500");
  });
});

describe("deliver", () => {
  let fake: FakePushover;
  beforeEach(async () => {
    fake = await startFakePushover();
    vi.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await fake.close();
  });

  const personal = (enabled: boolean) => {
    const root = path.join(os.tmpdir(), "prismbrief-personal");
    return parseConfig({
      mode: "personal",
      prismMcp: { command: process.execPath, configPath: path.join(root, "prism-mcp.json") },
      briefDir: path.join(root, "briefs"),
      stateDir: path.join(root, "state"),
      pushover: { enabled },
    });
  };
  const sample = () =>
    parseConfig({
      mode: "sample",
      prismMcp: { command: "node", configPath: "./tests/fixtures/prism-mcp.sample.json" },
      briefDir: "./out/sample",
      stateDir: "./.state-sample",
      pushover: { enabled: true },
    });

  it("only logs in sample mode, even when enabled", async () => {
    expect(await deliver(sample(), testPush(), { apiUrl: fake.url, force: true }, env)).toBe(false);
    expect(fake.received).toEqual([]);
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining("Push not sent (normal): PrismBrief test"));
  });

  it("only logs on a dry run in personal mode", async () => {
    expect(await deliver(personal(true), testPush(), { apiUrl: fake.url, dryRun: true }, env)).toBe(false);
    expect(fake.received).toEqual([]);
  });

  it("sends in personal mode when enabled, and not when disabled unless forced", async () => {
    expect(await deliver(personal(true), testPush(), { apiUrl: fake.url }, env)).toBe(true);
    expect(await deliver(personal(false), testPush(), { apiUrl: fake.url }, env)).toBe(false);
    expect(await deliver(personal(false), testPush(), { apiUrl: fake.url, force: true }, env)).toBe(true);
    expect(fake.received).toHaveLength(2);
  });
});

describe("Pushover URL safety", () => {
  const push = testPush();

  it("a test without an override cannot reach api.pushover.net", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await expect(sendPush(push, env)).rejects.toThrow("real Pushover call in tests");
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("is set to a closed loopback port for every test by default", () => {
    expect(process.env.PRISMBRIEF_PUSHOVER_URL).toBe("http://127.0.0.1:9/1/messages.json");
  });

  it("honours a loopback override", async () => {
    const fake = await startFakePushover();
    await sendPush(push, { ...env, PRISMBRIEF_PUSHOVER_URL: fake.url });
    expect(fake.received).toHaveLength(1);
    await fake.close();
  });

  it("ignores a non-loopback override with a warning, and does not fall back to the default", async () => {
    const warn = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await expect(sendPush(push, { ...env, PRISMBRIEF_PUSHOVER_URL: "https://example.com/1/messages.json" })).rejects.toThrow("ignored");
    await expect(sendPush(push, { ...env, PRISMBRIEF_PUSHOVER_URL: "https://api.pushover.net/1/messages.json" })).rejects.toThrow("ignored");
    expect(warn).toHaveBeenCalledTimes(2);
    expect(fetchSpy).not.toHaveBeenCalled();
    warn.mockRestore();
    fetchSpy.mockRestore();
  });
});
