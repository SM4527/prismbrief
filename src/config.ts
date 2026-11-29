import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import * as z from "zod";
import { isInside, REPO_ROOT } from "./paths.ts";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const SAMPLE_BRIEF_DIR = "out/sample";
const SAMPLE_STATE_DIR = ".state-sample";

const ConfigSchema = z.strictObject({
  mode: z.enum(["sample", "personal"]),
  prismMcp: z.strictObject({
    command: z.string(),
    args: z.array(z.string()).default([]),
    configPath: z.string(),
  }),
  briefDir: z.string(),
  stateDir: z.string(),
  /** Personal mode only; default `~/.prismbrief/logs`. Sample mode always logs under the state folder. */
  logDir: z.string().optional(),
  weekly: z
    .strictObject({
      signalDays: z.number().int().default(7),
      clusterDays: z.number().int().default(30),
      moverMinPp: z.string().default("0.10"),
      driftMinPp: z.string().default("0.5"),
      rankClimbMin: z.number().int().default(5),
      fundHoldingsMaxDays: z.number().int().default(120),
      minLookThroughPct: z.string().default("60"),
    })
    .default({
      signalDays: 7,
      clusterDays: 30,
      moverMinPp: "0.10",
      driftMinPp: "0.5",
      rankClimbMin: 5,
      fundHoldingsMaxDays: 120,
      minLookThroughPct: "60",
    }),
  watchdog: z
    .strictObject({
      priceStaleBusinessDays: z.number().int().default(2),
      pollStaleHours: z.number().int().default(6),
      slowRepushDays: z.number().int().default(7),
    })
    .default({ priceStaleBusinessDays: 2, pollStaleHours: 6, slowRepushDays: 7 }),
  pushover: z
    .strictObject({
      enabled: z.boolean().default(false),
      detail: z.enum(["counts", "tickers", "detail"]).default("counts"),
    })
    .default({ enabled: false, detail: "counts" }),
  narrator: z
    .strictObject({
      enabled: z.boolean().default(false),
      baseUrl: z.string().default("http://127.0.0.1:1234/v1"),
      model: z.string().default("qwen3-4b"),
      timeoutMs: z.number().int().default(300_000),
      maxItemsPerSection: z.number().int().default(5),
    })
    .default({
      enabled: false,
      baseUrl: "http://127.0.0.1:1234/v1",
      model: "qwen3-4b",
      timeoutMs: 300_000,
      maxItemsPerSection: 5,
    }),
});

export type Config = z.infer<typeof ConfigSchema> & { logDir: string };

/** Thrown when the config is invalid or a guard refuses to start; the CLI exits with code 2. */
export class ConfigError extends Error {}

function refuse(reason: string): never {
  throw new ConfigError(`Refusing to start: ${reason}`);
}

type Parsed = z.infer<typeof ConfigSchema>;

function assertSamplePaths(config: Parsed, repoRoot: string): void {
  const same = (value: string, expected: string) => path.relative(path.resolve(repoRoot, value), path.resolve(repoRoot, expected)) === "";
  if (!same(config.briefDir, SAMPLE_BRIEF_DIR)) {
    refuse(`sample mode requires briefDir ./${SAMPLE_BRIEF_DIR}, got ${config.briefDir}`);
  }
  if (!same(config.stateDir, SAMPLE_STATE_DIR)) {
    refuse(`sample mode requires stateDir ./${SAMPLE_STATE_DIR}, got ${config.stateDir}`);
  }
}

/** Personal mode: every path is written absolute and lies outside the repo. */
function assertPersonalPaths(config: Parsed, repoRoot: string): void {
  const outside: [string, string][] = [
    ["briefDir", config.briefDir],
    ["stateDir", config.stateDir],
    ["prismMcp.configPath", config.prismMcp.configPath],
    ...(config.logDir ? [["logDir", config.logDir] as [string, string]] : []),
  ];
  for (const [name, value] of outside) {
    if (!path.isAbsolute(value)) refuse(`personal mode requires an absolute ${name}, got ${value}`);
    if (isInside(repoRoot, value)) refuse(`personal mode requires ${name} outside the repo, got ${value}`);
  }
  if (!path.isAbsolute(config.prismMcp.command)) {
    refuse(`personal mode requires an absolute prismMcp.command, got ${config.prismMcp.command}`);
  }
}

function assertLoopback(baseUrl: string): void {
  if (!LOOPBACK_HOSTS.has(new URL(baseUrl).hostname)) {
    refuse(`narrator.baseUrl must be 127.0.0.1, localhost or [::1], got ${baseUrl}`);
  }
}

/** Validate raw config against the schema, resolve relative paths against the repo root, run the guards. */
export function parseConfig(raw: unknown, repoRoot: string = REPO_ROOT): Config {
  const result = ConfigSchema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    refuse(`invalid config at ${issue?.path.join(".") || "(root)"}: ${issue?.message}`);
  }
  const parsed = result.data;
  if (parsed.mode === "sample") assertSamplePaths(parsed, repoRoot);
  else assertPersonalPaths(parsed, repoRoot);
  assertLoopback(parsed.narrator.baseUrl);
  const logDir = parsed.mode === "sample" ? path.join(path.resolve(repoRoot, parsed.stateDir), "logs") : (parsed.logDir ?? path.join(os.homedir(), ".prismbrief", "logs"));
  return {
    ...parsed,
    logDir,
    briefDir: path.resolve(repoRoot, parsed.briefDir),
    stateDir: path.resolve(repoRoot, parsed.stateDir),
    prismMcp: { ...parsed.prismMcp, configPath: path.resolve(repoRoot, parsed.prismMcp.configPath) },
  };
}

/** Load the file named by PRISMBRIEF_CONFIG, else `config.example.json` in the repo root. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, repoRoot: string = REPO_ROOT): Config {
  const file = path.resolve(repoRoot, env.PRISMBRIEF_CONFIG ?? "config.example.json");
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    refuse(`config file not found or unreadable: ${file}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    refuse(`config file is not valid JSON: ${file}`);
  }
  return parseConfig(raw, repoRoot);
}
