import { appendFileSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import path from "node:path";
import type { Config } from "./config.ts";

const KEEP_DAYS = 30;
const FILE = /^(\d{4}-\d{2}-\d{2})\.log$/;
const DAY_MS = 86_400_000;

/** File names use the local date, like the brief files. */
const LOCAL_DATE = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" });

export interface RunLog {
  /** Print to the console and append to today's log file. Only run type, tool names, durations, check results and push status. */
  line: (text: string) => void;
}

/** Delete log files dated more than 30 days before `now`; other files are left alone. */
function prune(dir: string, now: Date): void {
  const oldest = LOCAL_DATE.format(new Date(now.getTime() - KEEP_DAYS * DAY_MS));
  for (const name of readdirSync(dir)) {
    const date = FILE.exec(name)?.[1];
    if (date && date < oldest) unlinkSync(path.join(dir, name));
  }
}

/** Open the log for one run: one file per day in `config.logDir`, old files pruned. A dry run only prints. */
export function openLog(config: Config, runType: string, now: Date = new Date(), dryRun = false): RunLog {
  if (dryRun) return { line: (text) => console.log(text) };
  mkdirSync(config.logDir, { recursive: true });
  prune(config.logDir, now);
  const file = path.join(config.logDir, `${LOCAL_DATE.format(now)}.log`);
  return {
    line(text) {
      console.log(text);
      appendFileSync(file, `${new Date().toISOString()} ${runType} ${text}\n`);
    },
  };
}
