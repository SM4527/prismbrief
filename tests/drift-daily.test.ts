import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseConfig } from "../src/config.ts";
import { runDaily } from "../src/daily.ts";
import type { PushMessage } from "../src/notify/pushover.ts";
import { runDailyTask } from "../src/scheduled.ts";
import { readDriftState } from "../src/state/drift.ts";
import { emptyRuns, writeRuns } from "../src/state/runs.ts";
import { runWeekly } from "../src/weekly.ts";

let root: string;
const state = () => path.join(root, "state");
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "prismbrief-drift-"));
  await writeRuns(state(), { ...emptyRuns(), lastWeekly: { at: "x", date: "2026-11-29" } });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

type Detail = "counts" | "tickers" | "detail";

/** Personal-mode config in a temp folder; the fake prism-mcp serves the given drift variant. */
const configWith = (drift: string, detail: Detail = "counts") =>
  parseConfig({
    mode: "personal",
    prismMcp: { command: process.execPath, args: ["tests/fakes/prism-mcp.ts", "--stack", "personal", "--drift", drift], configPath: path.join(root, "prism-mcp.json") },
    briefDir: path.join(root, "briefs"),
    stateDir: state(),
    watchdog: { graceMaxSec: 0 },
    logDir: path.join(root, "logs"),
    pushover: { detail },
  });

const SUNDAY = new Date("2026-11-29T18:00:00Z");
const DAY = 24 * 3_600_000;
const day = (n: number) => new Date(SUNDAY.getTime() + n * DAY);

/** Run the daily watchdog once per variant, one day apart; returns every push and the drift ones. */
async function days(variants: string[], detail: Detail = "counts") {
  const sent: PushMessage[] = [];
  const send = async (push: PushMessage) => (sent.push(push), true);
  for (const [n, variant] of variants.entries()) await runDaily(configWith(variant, detail), { dryRun: false }, day(n), send);
  return { drift: sent.filter((p) => p.title === "PrismBrief · drift"), sent };
}

describe("drift pushes from the daily watchdog", () => {
  it("pushes once on breach, not the next day, and once on recovery", async () => {
    const { drift } = await days(["breached", "breached", "ok"]);
    expect(drift.map((p) => [p.message, p.priority])).toEqual([
      ["1 portfolio rule breached. Open FolioPrism.", 0],
      ["1 portfolio rule back in range.", 0],
    ]);
  });

  it("treats a breached rule that is recovering as still breached", async () => {
    const { drift } = await days(["breached", "recovering", "recovering"]);
    expect(drift).toHaveLength(1);
    expect((await readDriftState(state())).rules["12"]?.status).toBe("breached");
  });

  it("breached, unknown, ok gives one recovery push", async () => {
    const { drift } = await days(["breached", "unknown", "ok"]);
    expect(drift.map((p) => p.message)).toEqual(["1 portfolio rule breached. Open FolioPrism.", "1 portfolio rule back in range."]);
  });

  it("breached, unknown, breached gives no second push, and unknown keeps the stored breach", async () => {
    const { drift } = await days(["breached", "unknown"]);
    expect((await readDriftState(state())).rules["12"]?.status).toBe("breached");
    expect(drift).toHaveLength(1);
    const again = await days(["breached"]);
    expect(again.drift).toHaveLength(0);
  });

  it("sends one push for two new breaches, then only the new one", async () => {
    const first = await days(["two"]);
    expect(first.drift.map((p) => p.message)).toEqual(["2 portfolio rules breached. Open FolioPrism."]);
    await rm(path.join(state(), "drift-status.json"));
    const second = await days(["breached", "two"]);
    expect(second.drift.map((p) => p.message)).toEqual(["1 portfolio rule breached. Open FolioPrism.", "1 portfolio rule breached. Open FolioPrism."]);
  });

  it("baselines on the first run: ok rules are silent and stored", async () => {
    const { drift } = await days(["ok"]);
    expect(drift).toEqual([]);
    const { rules } = await readDriftState(state());
    expect(Object.keys(rules)).toHaveLength(6);
    expect(Object.values(rules).every((r) => r.status === "ok")).toBe(true);
  });

  it("drops a rule deleted in FolioPrism without a push", async () => {
    const { drift } = await days(["breached", "gone"]);
    expect(drift).toHaveLength(1);
    const { rules } = await readDriftState(state());
    expect(rules["12"]).toBeUndefined();
    expect(Object.keys(rules)).toHaveLength(5);
  });

  it("follows PUSH_DETAIL", async () => {
    for (const [detail, text] of [
      ["counts", "1 portfolio rule breached. Open FolioPrism."],
      ["tickers", "1 portfolio rule breached: Single-stock cap (AAPL). Open FolioPrism."],
      ["detail", "1 portfolio rule breached: Single-stock cap (AAPL 11.16% vs limit 10.00%). Open FolioPrism."],
    ] as const) {
      await rm(path.join(state(), "drift-status.json"), { force: true });
      expect((await days(["breached"], detail)).drift.map((p) => p.message)).toEqual([text]);
    }
  });

  it("a dry run pushes nothing new into the state", async () => {
    await runDaily(configWith("breached"), { dryRun: true }, SUNDAY, async () => true);
    expect((await readDriftState(state())).rules).toEqual({});
  });
});

describe("the drift tool failing is a system failure", () => {
  it("pushes at high priority, repeats after 24 hours, and recovers once, without touching the drift state", async () => {
    const { sent } = await days(["breached", "error", "error", "ok"]);
    const failures = sent.filter((p) => p.message.startsWith("Drift check failed"));
    expect(failures.map((p) => p.priority)).toEqual([1, 1]);
    expect(failures[0]?.message).toBe("Drift check failed: folioprism_drift returned an error. Needs prism-mcp 0.4.0+ and FolioPrism 1.4.0+.");
    expect(sent.filter((p) => p.message === "Drift check is working again")).toHaveLength(1);
    expect(sent.filter((p) => p.title === "PrismBrief · drift").map((p) => p.message)).toEqual([
      "1 portfolio rule breached. Open FolioPrism.",
      "1 portfolio rule back in range.",
    ]);
  });

  it("names a missing tool, and does not report prism-mcp as down", async () => {
    const { sent } = await days(["missing"]);
    expect(sent.map((p) => p.message)).toContain("Drift check failed: missing tool: folioprism_drift; needs prism-mcp 0.4.0. Needs prism-mcp 0.4.0+ and FolioPrism 1.4.0+.");
    expect(sent.some((p) => p.message.startsWith("prism-mcp is not"))).toBe(false);
  });

  it("does not push the first time a rule is seen as unknown", async () => {
    const { drift } = await days(["unknown"]);
    expect(drift).toEqual([]);
  });
});

describe("the weekly brief", () => {
  const briefAfter = async (variant: string) => {
    expect(await runWeekly(configWith(variant), { dryRun: false, json: false }, SUNDAY, async () => true)).toBe(0);
    return readFile(path.join(root, "briefs", "latest.md"), "utf8");
  };

  it("says drift is not available, and still renders, when the tool errors or is missing", async () => {
    for (const variant of ["error", "missing"]) {
      const brief = await briefAfter(variant);
      expect(brief).toContain("Drift rules are not available");
      expect(brief).toContain("## Data health");
    }
  });

  it("warns in Data health when the drift tool errors, but not when it is missing", async () => {
    expect(await briefAfter("error")).toContain("folioprism\\_drift returned an error; drift unavailable this week.");
    expect(await briefAfter("missing")).not.toContain("drift unavailable this week");
  });

  it("degrades the Your rules section on a drift result in the wrong shape", async () => {
    expect(await runWeekly(configWith("bad-shape"), { dryRun: false, json: false }, SUNDAY, async () => true)).toBe(0);
  });

  it("shows the breach with the days since the daily check saw it", async () => {
    await writeFile(
      path.join(state(), "drift-status.json"),
      JSON.stringify({ version: 1, rules: { "12": { status: "breached", breachedSince: "2026-11-26T15:00:00.000Z", label: "Single-stock cap" } } }),
    );
    expect(await briefAfter("breached")).toContain("- **Single-stock cap** (AAPL over the limit) · breached for 3 days");
  });
});

describe("the combined daily and Sunday run", () => {
  const dueWeekly = () => writeRuns(state(), emptyRuns());

  it("shows days breached from the state the daily check wrote, with no second push", async () => {
    await dueWeekly();
    await writeFile(
      path.join(state(), "drift-status.json"),
      JSON.stringify({ version: 1, rules: { "12": { status: "breached", breachedSince: "2026-11-26T15:00:00.000Z", label: "Single-stock cap" } } }),
    );
    const sent: PushMessage[] = [];
    await runDailyTask(configWith("breached"), { dryRun: false }, SUNDAY, async (p) => (sent.push(p), true));
    expect(await readFile(path.join(root, "briefs", "latest.md"), "utf8")).toContain("breached for 3 days");
    expect(sent.filter((p) => p.title === "PrismBrief · drift")).toEqual([]);
    expect((await readDriftState(state())).rules["12"]?.breachedSince).toBe("2026-11-26T15:00:00.000Z");
  });

  it("a breach new on Sunday reads 'breached today' in the brief, is pushed once, and is stored with that day", async () => {
    await dueWeekly();
    const sent: PushMessage[] = [];
    await runDailyTask(configWith("breached"), { dryRun: false }, SUNDAY, async (p) => (sent.push(p), true));
    expect(await readFile(path.join(root, "briefs", "latest.md"), "utf8")).toContain("(AAPL over the limit) · breached today");
    expect(sent.filter((p) => p.title === "PrismBrief · drift")).toHaveLength(1);
    expect((await readDriftState(state())).rules["12"]?.breachedSince).toBe(SUNDAY.toISOString());
  });
});
