import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";

/** Write a text file atomically: a temp file in the same folder, then rename. */
export async function writeAtomic(file: string, text: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, text);
  await rename(temp, file);
}
