import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SCAN_DIRS = ["packages", "sites", "scripts", "tests"];
const SKIP_SEGMENTS = new Set(["node_modules", "runtime", "dist", "deploy-out", ".git"]);
const GENERATED_FILES = new Set(["action-bridge.html", "agent-manifest.json"]);

async function collectFiles(dir, out = []) {
  let entries = [];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (SKIP_SEGMENTS.has(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectFiles(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

function stripQuotedStrings(text) {
  let result = "";
  let quote = null;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
      }
      result += ch === "\n" ? "\n" : " ";
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      result += " ";
      continue;
    }
    result += ch;
  }
  return result;
}

function findCommentLines(filePath, content) {
  const ext = path.extname(filePath).toLowerCase();
  const base = path.basename(filePath);
  if (GENERATED_FILES.has(base) && filePath.includes(`${path.sep}bridge${path.sep}`)) {
    return [];
  }

  const hits = [];
  if (ext === ".js" || ext === ".mjs" || ext === ".v") {
    const scrubbed = stripQuotedStrings(content);
    const lines = scrubbed.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].includes("//") || lines[i].includes("/*")) {
        hits.push(i + 1);
      }
    }
  } else if (ext === ".css") {
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].includes("/*")) {
        hits.push(i + 1);
      }
    }
  } else if (ext === ".html") {
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].includes("<!--")) {
        hits.push(i + 1);
      }
    }
  } else if (ext === ".hocon") {
    const scrubbed = stripQuotedStrings(content);
    const lines = scrubbed.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (/(^|\s)#/.test(lines[i]) || lines[i].includes("//")) {
        hits.push(i + 1);
      }
    }
  }
  return hits;
}

const files = [];
for (const dir of SCAN_DIRS) {
  await collectFiles(path.join(ROOT, dir), files);
}

const violations = [];
for (const file of files) {
  const content = await readFile(file, "utf8");
  const lines = findCommentLines(file, content);
  if (lines.length > 0) {
    violations.push(`${path.relative(ROOT, file)} (lines: ${lines.join(", ")})`);
  }
}

if (violations.length > 0) {
  console.error("Comment violations found:");
  for (const v of violations) {
    console.error(`  - ${v}`);
  }
  process.exit(1);
}

console.log(`OK: 0 comments across ${files.length} authored files.`);
