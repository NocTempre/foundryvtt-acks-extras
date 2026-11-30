/**
 * Compiles the extraction maps of the web posts the importer reads: the
 * authored rows `register/_posts/<source>/<slug>.json` into
 * `cookbook/posts/<source>.json`, the file the runtime reads a post's rows
 * from. Today the one source is `arb` (`scripts/importer/arb/`).
 *
 * The maps live in subdirectories (`register/_posts/`, `cookbook/posts/`) that
 * `compile-cookbook.mjs`, `check-cookbook-drift.mjs` and the prune never see,
 * so this tool carries its own `--check`, and `npm run validate` runs it
 * (`tools/importer/validate-extra.mjs`).
 *
 * A row addresses one section of a post (its heading by `printKey`, a digest of
 * the section's text) and maps its lines by position and kind; the row format
 * is in `scripts/importer/arb/extract.mjs`, the vocabulary in `terms.mjs`.
 * Nothing a page prints is in a row: keys, positions, kinds, hashes only.
 *
 *   node tools/importer/compile-posts.mjs            write the cookbook file
 *   node tools/importer/compile-posts.mjs --check    fail if it is not what the rows compile to
 *   node tools/importer/compile-posts.mjs --seal     write each row's digest from the local copy
 *
 * Without the local copies of the posts (`LIB_COMMUNITY/Arbrethil/<slug>.json`,
 * the post's own API JSON) the tool lints the rows' shape and nothing more;
 * with them it also checks, per row, that the heading is found once, that the
 * section digests to the row's, that every block is a line, that every token of
 * a line is read, skipped or a connector, and that every read is of its kind's
 * vocabulary. Rows must be siblings: no row's section may contain another's.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LIB_COMMUNITY } from "./reference-lib.mjs";
import { ARB_POSTS, ARB_SOURCE } from "../../scripts/importer/arb/posts.mjs";
import { findSection, normaliseBody, sectionDigest } from "../../scripts/importer/arb/body.mjs";
import { readSection, rowProblems } from "../../scripts/importer/arb/extract.mjs";
import { FIELDS, KINDS, LABELS } from "../../scripts/importer/arb/terms.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const REGISTER = path.join(ROOT, "register", "_posts", ARB_SOURCE);
const OUT = path.join(ROOT, "cookbook", "posts", `${ARB_SOURCE}.json`);
const LOCAL = path.join(LIB_COMMUNITY, "Arbrethil");

const ID = /^[a-z]+-[0-9]+$/;
const KEY = /^[0-9a-z]{1,7}$/;
const DIGEST = /^[0-9a-f]{64}$/;
const ROW_KEYS = ["id", "head", "end", "digest", "lines"];

const isInt = (v, min = 0) => Number.isInteger(v) && v >= min;
const only = (obj, keys) => Object.keys(obj ?? {}).filter((k) => !keys.includes(k));

/** The shape problems of one authored row, with no page in hand. */
function shapeProblems(row) {
  const out = [];
  const bad = (msg) => out.push(msg);
  for (const k of only(row, ROW_KEYS)) bad(`has the key ${JSON.stringify(k)}`);
  if (typeof row.id !== "string" || !ID.test(row.id)) bad("id is no ordinal label");
  if (only(row.head, ["key", "nth"]).length || typeof row.head?.key !== "string" || !KEY.test(row.head.key) || (row.head.nth != null && !isInt(row.head.nth, 1))) bad("head is not {key, nth?}");
  if (row.end != null && (only(row.end, ["blocks"]).length || !isInt(row.end.blocks))) bad("end is not {blocks}");
  if (typeof row.digest !== "string" || !DIGEST.test(row.digest)) bad("digest is not a SHA-256");
  if (!Array.isArray(row.lines) || !row.lines.length) return [...out, "has no lines"];
  let last = -1;
  row.lines.forEach((line, i) => {
    const at = `line ${i}`;
    for (const k of only(line, ["block", "label", "reads", "skips"])) bad(`${at} has the key ${JSON.stringify(k)}`);
    if (!isInt(line.block) || line.block <= last) bad(`${at} is out of order`);
    last = line.block;
    if (!Object.hasOwn(LABELS, line.label)) bad(`${at} has an unknown label`);
    if (!Array.isArray(line.reads)) bad(`${at} has no reads list`);
    for (const r of line.reads ?? []) {
      if (only(r, ["at", "n", "as", "f", "g"]).length || !isInt(r.at) || !isInt(r.n, 1) || !KINDS.includes(r.as) || (r.f != null && !FIELDS.includes(r.f)) || (r.g != null && !isInt(r.g))) bad(`${at} has a read that is not {at, n, as, f?, g?}`);
    }
    for (const s of line.skips ?? []) if (only(s, ["at", "n"]).length || !isInt(s.at) || !isInt(s.n, 1)) bad(`${at} has a skip that is not {at, n}`);
  });
  return out;
}

/** An authored file's rows as text: one line per map line, so a diff reads by line. */
function rowText(row, pad) {
  const { lines, ...rest } = row;
  const head = Object.entries(rest).map(([k, v]) => `${pad}  ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
  const body = lines.map((l, i) => `${pad}    ${JSON.stringify(l)}${i < lines.length - 1 ? "," : ""}`);
  return [`${pad}{`, ...head, `${pad}  "lines": [`, ...body, `${pad}  ]`, `${pad}}`].join("\n");
}

/** The rows of a post as the array text the files hold. */
const rowsText = (rows, pad) => (rows.length ? `[\n${rows.map((r) => rowText(r, `${pad}  `)).join(",\n")}\n${pad}]` : "[]");

/** The authored file's text. */
const registerText = (slug, rows) => `{\n  "post": ${JSON.stringify(slug)},\n  "rows": ${rowsText(rows, "  ")}\n}\n`;

/** The cookbook file's text. */
const cookbookText = (posts) => `{\n  "source": ${JSON.stringify(ARB_SOURCE)},\n  "posts": {\n${posts.map(({ slug, rows }) => `    ${JSON.stringify(slug)}: ${rowsText(rows, "    ")}`).join(",\n")}\n  }\n}\n`;

const mode = process.argv[2] ?? "";
if (!["", "--check", "--seal"].includes(mode)) {
  console.error("usage: compile-posts.mjs [--check|--seal]");
  process.exit(2);
}

const problems = [];
const fail = (slug, msg) => problems.push(`${slug}: ${msg}`);
const posts = [];
const notes = [];
let reads = 0;
let skips = 0;
let lines = 0;
let rowsCount = 0;
let verified = 0;

for (const { slug } of ARB_POSTS) {
  const file = path.join(REGISTER, `${slug}.json`);
  if (!fs.existsSync(file)) continue;
  const authored = JSON.parse(fs.readFileSync(file, "utf8"));
  if (authored.post !== slug || only(authored, ["post", "rows"]).length || !Array.isArray(authored.rows)) {
    fail(slug, "the file is not {post, rows}");
    continue;
  }
  const copy = path.join(LOCAL, `${slug}.json`);
  const body = fs.existsSync(copy) ? normaliseBody(JSON.parse(fs.readFileSync(copy, "utf8")).body_html) : null;
  if (!body) notes.push(`${slug}: no local copy, shape lint only`);
  const rows = authored.rows.map((r) => ({ ...r }));
  const spans = [];
  for (const row of rows) {
    const section = body ? findSection(body, row.head ?? {}, row.end ?? {}) : null;
    if (mode === "--seal") {
      if (!section || section.error) {
        fail(`${slug} ${row.id}`, `cannot seal: ${section ? `heading ${section.error}` : "no local copy"}`);
        continue;
      }
      row.digest = sectionDigest(section.blocks);
    }
  }
  const sealed = rows.map((r) => ({ id: r.id, head: r.head, ...(r.end ? { end: r.end } : {}), digest: r.digest, lines: r.lines }));
  if (mode === "--seal") {
    if (!problems.length) fs.writeFileSync(file, registerText(slug, sealed));
    continue;
  }
  const ids = new Set();
  for (const row of sealed) {
    for (const p of shapeProblems(row)) fail(`${slug} ${row.id}`, p);
    if (ids.has(row.id)) fail(slug, `the id ${row.id} repeats`);
    ids.add(row.id);
    rowsCount++;
    lines += row.lines?.length ?? 0;
    for (const l of row.lines ?? []) {
      reads += l.reads?.length ?? 0;
      skips += l.skips?.length ?? 0;
    }
    if (!body) continue;
    const section = findSection(body, row.head, row.end ?? {});
    if (section.error) {
      fail(`${slug} ${row.id}`, `the heading is ${section.error}`);
      continue;
    }
    if (sectionDigest(section.blocks) !== row.digest) fail(`${slug} ${row.id}`, "the section no longer digests to the row's");
    for (const p of rowProblems(section.blocks, row)) fail(`${slug} ${row.id}`, p);
    const records = readSection(section, row, slug);
    if (records.length !== row.lines.reduce((n, l) => n + l.reads.length, 0)) fail(`${slug} ${row.id}`, "the records are not one per read");
    spans.push([section.from, section.to, row.id]);
    verified++;
  }
  for (const [a, b, ida] of spans) {
    for (const [c, d, idb] of spans) if (ida !== idb && a <= c && d <= b) fail(slug, `${ida}'s section contains ${idb}'s: rows must be siblings`);
  }
  posts.push({ slug, rows: sealed });
}

if (problems.length) {
  for (const p of problems.slice(0, 40)) console.error(`  FAIL: ${p}`);
  if (problems.length > 40) console.error(`  ... and ${problems.length - 40} more`);
  console.error(`compile-posts: ${problems.length} problem(s)`);
  process.exit(1);
}
if (mode === "--seal") {
  console.log("compile-posts: digests written");
  process.exit(0);
}

for (const n of notes) console.log(`  note: ${n}`);
const text = cookbookText(posts);
const summary = `${posts.length} post(s), ${rowsCount} row(s), ${lines} line(s), ${reads} read(s), ${skips} skip(s); ${verified} row(s) verified against the local copies`;
if (mode === "--check") {
  const have = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : null;
  if (have !== text && (posts.length || have !== null)) {
    console.error(`compile-posts: cookbook/posts/${ARB_SOURCE}.json is not what register/_posts/${ARB_SOURCE}/ compiles to; run node tools/importer/compile-posts.mjs`);
    process.exit(1);
  }
  console.log(`compile-posts: ok, ${summary}`);
} else {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, text);
  console.log(`compile-posts: wrote cookbook/posts/${ARB_SOURCE}.json, ${summary}`);
}
