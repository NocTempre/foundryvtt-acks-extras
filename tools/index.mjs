#!/usr/bin/env node
/**
 * The codebase index, read from the code at the moment it is asked for, so
 * there is no file to keep current.
 *
 *   node tools/index.mjs                 one line per feature under scripts/
 *   node tools/index.mjs <path>          each file under scripts/<path>: its
 *                                        lines, what its header says it is,
 *                                        and what it exports
 *   node tools/index.mjs --find <word>   the same line for every file whose
 *                                        path, header or exports hold the word
 *   node tools/index.mjs --tables <doc>  a rules document's tables: catalog or
 *                                        code, columns, extraction, loading sets
 *
 * A file's description is the first sentence of its header comment, so a file
 * with no header prints none.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPTS = path.join(REPO, "scripts");
const SENTENCE_CAP = 120;
const EXPORTS_SHOWN = 6;

/** Every `.mjs` under `dir`, as paths relative to `scripts/` with forward slashes, sorted. */
function scriptFiles(dir = SCRIPTS) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...scriptFiles(full));
    else if (entry.name.endsWith(".mjs")) out.push(path.relative(SCRIPTS, full).split(path.sep).join("/"));
  }
  return out.sort();
}

/**
 * The first sentence of a file's header block comment. The header is the first
 * `/**` block that opens before any code; a `global` pragma above it is
 * skipped. The sentence ends at a full stop before a capital, a bracket or a
 * code span, which a page reference's "pp. 12" is not, or at the comment's
 * first blank line.
 */
function headerSentence(text) {
  const open = text.search(/\/\*\*/u);
  if (open < 0) return "";
  if (/\S/u.test(text.slice(0, open).replaceAll(/\/\*[^*][\s\S]*?\*\//gu, "").replace(/^#!.*$/mu, ""))) return "";
  const close = text.indexOf("*/", open);
  const lines = text
    .slice(open + 3, close === -1 ? undefined : close)
    .split(/\r?\n/u)
    .map((line) => line.replace(/^\s*\*?\s?/u, "").trimEnd());
  while (lines.length && !lines[0].trim()) lines.shift();
  const blank = lines.findIndex((line) => !line.trim());
  const para = (blank === -1 ? lines : lines.slice(0, blank)).join(" ").replaceAll(/\s+/gu, " ").trim();
  const stop = para.search(/\.(?=\s+[A-Z(`]|$)/u);
  const sentence = stop < 0 ? para : para.slice(0, stop + 1);
  return sentence.length > SENTENCE_CAP ? `${sentence.slice(0, SENTENCE_CAP - 1)}…` : sentence;
}

/** The names a file exports by declaration, in source order. */
function exportNames(text) {
  const names = [];
  for (const m of text.matchAll(/^export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let)\s+([A-Za-z_$][\w$]*)/gmu)) names.push(m[1]);
  return names;
}

/** What the index knows of one file. */
function describe(rel) {
  const text = fs.readFileSync(path.join(SCRIPTS, rel), "utf8");
  return { rel, lines: text.split("\n").length, sentence: headerSentence(text), exports: exportNames(text) };
}

/** One file's line: path, line count, header sentence, exported names. */
function fileLine(file) {
  const shown = file.exports.slice(0, EXPORTS_SHOWN).join(", ");
  const more = file.exports.length > EXPORTS_SHOWN ? `, +${file.exports.length - EXPORTS_SHOWN}` : "";
  const parts = [`scripts/${file.rel}`, String(file.lines)];
  if (file.sentence) parts.push(file.sentence);
  if (shown) parts.push(`[${shown}${more}]`);
  return parts.join("  ");
}

/** How many files a sibling directory holds for a feature: `templates/<feature>/` and the like. */
function countUnder(top, feature) {
  const dir = path.join(REPO, top, feature);
  if (!fs.existsSync(dir)) return 0;
  let n = 0;
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(path.join(d, entry.name));
      else n++;
    }
  };
  walk(dir);
  return n;
}

const args = process.argv.slice(2);
const all = scriptFiles();

if (args[0] === "--find") {
  const word = (args[1] ?? "").toLowerCase();
  if (!word) {
    console.error("usage: node tools/index.mjs --find <word>");
    process.exit(2);
  }
  const hits = all.map(describe).filter((f) => [f.rel, f.sentence, ...f.exports].some((s) => s.toLowerCase().includes(word)));
  for (const file of hits) console.log(fileLine(file));
  console.log(`${hits.length} of ${all.length} files`);
} else if (args[0] === "--tables") {
  if (!args[1]) {
    console.error("usage: node tools/index.mjs --tables <docId>");
    process.exit(2);
  }
  const { tablesReport } = await import("./index-tables.mjs");
  for (const line of tablesReport(args[1])) console.log(line);
} else if (args[0]) {
  const prefix = args[0].replace(/^scripts\//u, "").replace(/\/$/u, "");
  const files = all.filter((rel) => rel === prefix || rel.startsWith(`${prefix}/`));
  if (!files.length) {
    console.error(`nothing under scripts/${prefix}`);
    process.exit(1);
  }
  for (const rel of files) console.log(fileLine(describe(rel)));
} else {
  const features = [...new Set(all.filter((rel) => rel.includes("/")).map((rel) => rel.split("/", 1)[0]))];
  for (const feature of features) {
    const files = all.filter((rel) => rel.startsWith(`${feature}/`)).map(describe);
    const lines = files.reduce((sum, f) => sum + f.lines, 0);
    const entry = files.find((f) => f.rel === `${feature}/module.mjs`) ?? files.find((f) => f.rel === `${feature}/index.mjs`);
    const templates = countUnder("templates", feature);
    console.log(`${feature}  ${files.length} files, ${lines} lines${templates ? `, ${templates} templates` : ""}${entry?.sentence ? `  ${entry.sentence}` : ""}`);
  }
  for (const rel of all.filter((r) => !r.includes("/"))) console.log(fileLine(describe(rel)));
  console.log("\nnode tools/index.mjs <feature or path> lists a feature's files; --find <word> searches every file.");
}
