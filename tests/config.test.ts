import path from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, parseConfig } from "../src/config.ts";
import { isInside } from "../src/paths.ts";

const repo = path.resolve("fake-root", "repo");
const outside = path.resolve("fake-root", "private");

const sample = {
  mode: "sample",
  prismMcp: { command: "node", args: ["../prism-mcp/dist/index.js"], configPath: "./tests/fixtures/prism-mcp.sample.json" },
  briefDir: "./out/sample",
  stateDir: "./.state-sample",
};

const personal = {
  mode: "personal",
  prismMcp: { command: process.execPath, configPath: path.join(outside, "prism-mcp.json") },
  briefDir: path.join(outside, "briefs"),
  stateDir: path.join(outside, "state"),
};

const refused = (raw: unknown) => () => parseConfig(raw, repo);

describe("sample mode", () => {
  it("accepts the sample config and resolves paths against the repo root", () => {
    const config = parseConfig(sample, repo);
    expect(config.briefDir).toBe(path.join(repo, "out", "sample"));
    expect(config.stateDir).toBe(path.join(repo, ".state-sample"));
    expect(config.prismMcp.configPath).toBe(path.join(repo, "tests", "fixtures", "prism-mcp.sample.json"));
  });

  it("fills defaults", () => {
    const config = parseConfig(sample, repo);
    expect(config.weekly.moverMinPp).toBe("0.10");
    expect(config.weekly).toMatchObject({ rankMinPlaces: 3, maxClimbers: 5, maxFallers: 3, exposureMinPct: "0.01" });
    expect(config.weekly.fundHoldingsMaxDays).toBe(150);
    expect(config.weekly.minLookThroughPct).toBe("60");
    expect(config.pushover).toEqual({ enabled: false, detail: "counts" });
  });

  it("reads the deprecated rankClimbMin as rankMinPlaces", () => {
    expect(parseConfig({ ...sample, weekly: { rankClimbMin: 7 } }, repo).weekly.rankMinPlaces).toBe(7);
    expect(parseConfig({ ...sample, weekly: { rankClimbMin: 7, rankMinPlaces: 4 } }, repo).weekly.rankMinPlaces).toBe(4);
  });

  it("refuses other brief or state folders", () => {
    expect(refused({ ...sample, briefDir: "./out/elsewhere" })).toThrow(ConfigError);
    expect(refused({ ...sample, stateDir: outside })).toThrow(ConfigError);
  });
});

describe("personal mode", () => {
  it("accepts absolute paths outside the repo", () => {
    expect(parseConfig(personal, repo).briefDir).toBe(personal.briefDir);
  });

  it("refuses relative paths", () => {
    expect(refused({ ...personal, briefDir: "./briefs" })).toThrow(/absolute briefDir/);
    expect(refused({ ...personal, prismMcp: { ...personal.prismMcp, configPath: "prism-mcp.json" } })).toThrow(/absolute prismMcp.configPath/);
    expect(refused({ ...personal, prismMcp: { ...personal.prismMcp, command: "node" } })).toThrow(/absolute prismMcp.command/);
  });

  it("refuses paths inside the repo", () => {
    expect(refused({ ...personal, briefDir: path.join(repo, "briefs") })).toThrow(/outside the repo/);
    expect(refused({ ...personal, stateDir: repo })).toThrow(/outside the repo/);
    expect(refused({ ...personal, prismMcp: { ...personal.prismMcp, configPath: path.join(repo, "p.json") } })).toThrow(/outside the repo/);
  });
});

describe("other guards", () => {
  it("refuses the removed narrator key", () => {
    expect(refused({ ...sample, narrator: { enabled: false } })).toThrow(ConfigError);
  });

  it("refuses Pushover secrets in the config file", () => {
    expect(refused({ ...sample, pushover: { appToken: "x" } })).toThrow(ConfigError);
  });

  it("refuses an invalid mode", () => {
    expect(refused({ ...sample, mode: "demo" })).toThrow(ConfigError);
  });
});

describe("isInside with Windows paths", () => {
  const win = path.win32;
  const root = String.raw`C:\Users\Sivan\projects\PrismBrief`;

  it("matches the root, children and both separators", () => {
    expect(isInside(root, root, win)).toBe(true);
    expect(isInside(root, String.raw`C:\Users\Sivan\projects\PrismBrief\out\sample`, win)).toBe(true);
    expect(isInside(root, "C:/Users/Sivan/projects/PrismBrief/out", win)).toBe(true);
    expect(isInside(root, String.raw`C:\Users\Sivan\projects\PrismBrief\..\PrismBrief\x`, win)).toBe(true);
  });

  it("ignores case, including the drive letter", () => {
    expect(isInside(root, String.raw`c:\users\sivan\PROJECTS\prismbrief\out`, win)).toBe(true);
  });

  it("rejects siblings, parents and other drives", () => {
    expect(isInside(root, String.raw`C:\Users\Sivan\projects\PrismBrief-notes`, win)).toBe(false);
    expect(isInside(root, String.raw`C:\Users\Sivan\projects`, win)).toBe(false);
    expect(isInside(root, String.raw`D:\Users\Sivan\projects\PrismBrief\out`, win)).toBe(false);
    expect(isInside(root, String.raw`C:\Users\Sivan\private\briefs`, win)).toBe(false);
  });
});
