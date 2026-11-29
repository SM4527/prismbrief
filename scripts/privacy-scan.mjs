// Fails when tracked files carry personal ports, personal files or Pushover secrets.
// Usage: node scripts/privacy-scan.mjs [folder]   (default: the repo, files known to git)
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(import.meta.url);
const root = process.argv[2] ?? path.resolve(path.dirname(SCRIPT), "..");
const PORTS = ["8430", "8510"];
const FORBIDDEN_PATHS = [/(^|\/)config\.local\.json$/, /(^|\/)\.env(?!\.example$)[^/]*$/, /(^|\/)\.state[^/]*\//, /(^|\/)logs\//];
const PUSHOVER_VALUE = /PUSHOVER_\w*\s*[=:]\s*["']?[A-Za-z0-9]{20,}/;
const PORT_EXEMPT = new Set(["README.md"]);
const SELF = new Set(["scripts/privacy-scan.mjs", "tests/privacy-scan.test.ts"]);
const PORT_UNLIMITED = new Set(["CLAUDE.md"]);

function listFiles() {
  if (process.argv[2]) return readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(root, path.join(e.parentPath, e.name)));
  const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" });
  return out.split("\n").filter(Boolean);
}

const problems = [];
for (const file of listFiles().map((f) => f.split(path.sep).join("/"))) {
  if (FORBIDDEN_PATHS.some((re) => re.test(file))) problems.push(`${file}: forbidden file`);
  if (SELF.has(file)) continue;
  const text = readFileSync(path.join(root, file), "utf8");
  for (const port of PORT_UNLIMITED.has(file) ? [] : PORTS) {
    const count = text.split(port).length - 1;
    if (count > (PORT_EXEMPT.has(file) ? 1 : 0)) problems.push(`${file}: personal port ${port}`);
  }
  if (file !== "package-lock.json" && PUSHOVER_VALUE.test(text)) problems.push(`${file}: looks like a Pushover secret`);
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("privacy scan ok");
