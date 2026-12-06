// Renders docs/sample-brief.md to docs/sample-brief.png with headless Chrome or Edge (no npm dependency).
// Usage: node scripts/render-sample-brief.mjs   (run after `UPDATE_SAMPLE=1 npx vitest run tests/sample-brief.test.ts`)
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIDTH = 1000;
const BROWSERS = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
];

const escapeHtml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Bold, links and backslash escapes: the inline Markdown the brief uses. */
function inline(text) {
  const kept = [];
  const hold = (html) => `\u0000${kept.push(html) - 1}\u0000`;
  const unescaped = text.replace(/\\([\\|*_`[\]<>])/g, (_, char) => hold(escapeHtml(char)));
  return escapeHtml(unescaped)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\u0000(\d+)\u0000/g, (_, index) => kept[Number(index)]);
}

/** Blockquotes, headings, bullets with indented continuation lines, rules and paragraphs. */
function toHtml(markdown) {
  const out = [];
  let list = null;
  let quote = null;
  const flush = () => {
    if (list) out.push(`<ul>${list.map((item) => `<li>${item.map(inline).join("<br>")}</li>`).join("")}</ul>`);
    if (quote) out.push(`<div class="notes">${quote.map(inline).join("<br>")}</div>`);
    list = quote = null;
  };
  for (const line of markdown.split("\n")) {
    if (line.startsWith("> ")) {
      if (!quote) {
        flush();
        quote = [];
      }
      quote.push(line.slice(2));
    } else if (line.startsWith("- ")) {
      if (!list) {
        flush();
        list = [];
      }
      list.push([line.slice(2)]);
    } else if (line.startsWith("  ") && list) {
      list.at(-1).push(line.trim());
    } else {
      flush();
      if (line.startsWith("## ")) out.push(`<h2>${inline(line.slice(3))}</h2>`);
      else if (line.startsWith("# ")) out.push(`<h1>${inline(line.slice(2))}</h1>`);
      else if (line === "---") out.push("<hr>");
      else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
    }
  }
  flush();
  return out.join("\n");
}

const CSS = `
  * { box-sizing: border-box; }
  body { margin: 0; background: #fff; color: #1f2328; font: 16px/1.5 "Segoe UI", -apple-system, "Helvetica Neue", Arial, sans-serif; }
  .banner { background: #f5c518; color: #1f2328; text-align: center; font-weight: 700; font-size: 13px; letter-spacing: 0.12em; padding: 12px 0; }
  main { width: ${WIDTH}px; padding: 16px 60px 20px; }
  .notes { color: #57606a; font-size: 12px; line-height: 1.7; margin: 12px 0 26px; }
  h1, h2 { line-height: 1.25; font-weight: 600; margin: 24px 0 16px; }
  h1 { font-size: 28px; padding-bottom: 8px; border-bottom: 1px solid #d8dee4; }
  h2 { font-size: 20px; padding-bottom: 6px; border-bottom: 1px solid #eaeef2; }
  p { margin: 0 0 16px; }
  ul { margin: 0 0 16px; padding-left: 22px; }
  li { margin: 4px 0; }
  a { color: #0969da; text-decoration: none; }
  hr { border: 0; border-top: 1px solid #d8dee4; margin: 24px 0; }
`;

const page = (body) => `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head>
<body><div class="banner">SAMPLE DATA</div><main>${body}</main>
<script>document.title = String(document.documentElement.scrollHeight);</script></body></html>`;

const browser = BROWSERS.find((candidate) => existsSync(candidate));
if (!browser) {
  console.error("No Chrome or Edge found; take the screenshot by hand.");
  process.exit(1);
}

const dir = mkdtempSync(path.join(os.tmpdir(), "prismbrief-png-"));
try {
  const html = path.join(dir, "brief.html");
  writeFileSync(html, page(toHtml(readFileSync(path.join(root, "docs", "sample-brief.md"), "utf8"))));
  const common = ["--headless", "--disable-gpu", "--hide-scrollbars", `--user-data-dir=${path.join(dir, "profile")}`];
  const dom = execFileSync(browser, [...common, `--window-size=${WIDTH},800`, "--dump-dom", html], { encoding: "utf8" });
  const height = Number(/<title>(\d+)<\/title>/.exec(dom)?.[1]);
  if (!height) throw new Error("could not measure the page height");
  const png = path.join(root, "docs", "sample-brief.png");
  execFileSync(browser, [...common, `--window-size=${WIDTH},${height}`, `--screenshot=${png}`, html], { stdio: "ignore" });
  console.log(`wrote docs/sample-brief.png (${WIDTH} x ${height})`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
