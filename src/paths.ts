import path from "node:path";
import { fileURLToPath } from "node:url";

/** The repo folder: the parent of `src/` or `dist/`. Never derived from the working directory. */
export const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));

/** True when `target` is `root` itself or lies inside it. Case-insensitive on win32 paths. */
export function isInside(root: string, target: string, api: typeof path = path): boolean {
  const rel = api.relative(api.resolve(root), api.resolve(target));
  return rel === "" || (!rel.startsWith("..") && !api.isAbsolute(rel));
}
