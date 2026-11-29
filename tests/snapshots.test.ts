import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { latestBefore, saveSnapshot } from "../src/state/snapshots.ts";
import { snap } from "./snapshot-helper.ts";

const newDir = () => mkdtempSync(path.join(tmpdir(), "prismbrief-snap-"));

describe("snapshot store", () => {
  it("round-trips and returns the most recent earlier snapshot, not today's", async () => {
    const dir = newDir();
    for (const date of ["2026-11-08", "2026-11-22", "2026-11-29"]) await saveSnapshot(dir, snap({ date }));
    expect((await latestBefore(dir, "2026-11-29")).snapshot?.date).toBe("2026-11-22");
    expect((await latestBefore(dir, "2026-11-08")).snapshot).toBeNull();
  });

  it("keeps one file per ET day and the newest 12", async () => {
    const dir = newDir();
    await saveSnapshot(dir, snap({ date: "2026-11-29", benchmark: "A" }));
    await saveSnapshot(dir, snap({ date: "2026-11-29", benchmark: "B" }));
    expect(readdirSync(dir)).toEqual(["snapshot-2026-11-29.json"]);
    for (let day = 1; day <= 14; day++) await saveSnapshot(dir, snap({ date: `2026-01-${String(day).padStart(2, "0")}` }));
    const files = readdirSync(dir);
    expect(files).toHaveLength(12);
    expect(files).not.toContain("snapshot-2026-01-01.json");
  });

  it("returns nothing on a first run with no folder", async () => {
    expect(await latestBefore(path.join(newDir(), "missing"), "2026-11-29")).toEqual({ snapshot: null, note: null });
  });

  it("skips a snapshot of another version with a note", async () => {
    const dir = newDir();
    writeFileSync(path.join(dir, "snapshot-2026-11-22.json"), JSON.stringify({ version: 0, date: "2026-11-22" }));
    const result = await latestBefore(dir, "2026-11-29");
    expect(result.snapshot).toBeNull();
    expect(result.note).toContain("No comparable snapshot");
  });

  it("fails on an unparseable file", async () => {
    const dir = newDir();
    writeFileSync(path.join(dir, "snapshot-2026-11-22.json"), "{ not json");
    await expect(latestBefore(dir, "2026-11-29")).rejects.toThrow("snapshot-2026-11-22.json is not valid JSON");
  });

  it("fails on a schema-invalid file of the current version", async () => {
    const dir = newDir();
    writeFileSync(path.join(dir, "snapshot-2026-11-22.json"), JSON.stringify({ version: 1, date: "2026-11-22" }));
    await expect(latestBefore(dir, "2026-11-29")).rejects.toThrow("unexpected shape");
  });
});
