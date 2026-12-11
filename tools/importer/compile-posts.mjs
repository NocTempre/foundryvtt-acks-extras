/**
 * Compiles the extraction maps of the web posts the importer reads: the
 * authored rows `register/_posts/<source>/<slug>.json` into
 * `cookbook/posts/<source>.json`, the file the runtime reads a post's rows
 * from. The sources are `arb` (`scripts/importer/arb/`), whose rows map a
 * class section line by line, and `pd` (`scripts/importer/pd/`), whose rows
 * place spans in a creature's sentences; each has its own row format and lint.
 *
 * The maps live in subdirectories (`register/_posts/`, `cookbook/posts/`) that
 * `compile-cookbook.mjs`, `check-cookbook-drift.mjs` and the prune never see,
 * so this tool carries its own `--check`, and `npm run validate` runs it
 * (`tools/importer/validate-extra.mjs`).
 *
 * A row addresses one section of a post (its heading by `printKey`) and maps
 * its lines by clause and kind; the row format is in
 * `scripts/importer/arb/extract.mjs`, the vocabulary in `terms.mjs`; a `pd`
 * row's format is in `scripts/importer/pd/extract.mjs`.
 * Nothing a page prints is in a row: keys, positions, kinds, hashes only. A row
 * may also carry its class's picture (`icon`) and references, and a reference row (`{id, sameAs, omit?}`)
 * addresses no section: `doc` and `sibling` are cookbook class ids, linted
 * against `cookbook/classes.json` (`sibling` must be a class of it and `doc`
 * the conversion that class names), `sameAs` the id of another row of the
 * file and `omit` the fields of that row the entry leaves out.
 *
 *   node tools/importer/compile-posts.mjs            write the cookbook file
 *   node tools/importer/compile-posts.mjs --check    fail if it is not what the rows compile to
 *   node tools/importer/compile-posts.mjs --seal     write the end of each section row that states none, and the token
 *                                                    counts of each pd row that states none, from the local copy
 *
 * Without the local copies of the posts (`LIB_COMMUNITY/Arbrethil/<slug>.json`,
 * the post's own API JSON) the tool lints the rows' shape and nothing more;
 * with them it also checks, per row, that the heading is found once, that every
 * block is a line, that every token of a line is read, skipped or a connector,
 * and that every read is of its kind's vocabulary. Rows must be siblings: no two rows' sections may overlap. A file
 * in the register directory that is no registered post's is a failure.
 *
 * A `pd` post's local copy is `LIB_COMMUNITY/Pedantic Demography/<slug>.json`.
 * With it each row's heading must be found once, its counts must hold, every
 * read must stand in its block and be of its kind's shape, and every bold
 * heading of the post must be some row's.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LIB_COMMUNITY } from "./reference-lib.mjs";
import { ARB_POSTS, ARB_SOURCE } from "../../scripts/importer/arb/posts.mjs";
import { findSection, normaliseBody } from "../../scripts/importer/arb/body.mjs";
import { isReferenceRow, readSection, rowProblems } from "../../scripts/importer/arb/extract.mjs";
import { FIELDS, KINDS, LABELS, isOpenKind } from "../../scripts/importer/arb/terms.mjs";
import { PD_POSTS, PD_SOURCE } from "../../scripts/importer/pd/posts.mjs";
import { PD_FIELDS, countsHold, extractCreatures, isGroupRow, isRuleRow, isSkipRow, readSpans } from "../../scripts/importer/pd/extract.mjs";
import { findBoldSection } from "../../scripts/importer/arb/body.mjs";
import { printKey } from "../../scripts/importer/printed-name.mjs";
import { tokensOf } from "../../scripts/importer/arb/tokens.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const REGISTER = path.join(ROOT, "register", "_posts", ARB_SOURCE);
const OUT = path.join(ROOT, "cookbook", "posts", `${ARB_SOURCE}.json`);
const LOCAL = path.join(LIB_COMMUNITY, "Arbrethil");
const CLASSES = path.join(ROOT, "cookbook", "classes.json");

const ID = /^[a-z]+-[0-9]+$/;
const KEY = /^[0-9a-z]{1,7}$/;
const CLASS_ID = /^def\.class\.[A-Za-z0-9]+$/;
const SECTION_KEYS = ["id", "icon", "doc", "sibling", "base", "head", "end", "lines"];
const REFERENCE_KEYS = ["id", "icon", "doc", "sibling", "sameAs", "omit"];
const KEY_ORDER = ["id", "icon", "doc", "sibling", "base", "sameAs", "omit", "head", "end", "lines"];

/** Where a class's picture comes from, as the icon ledger has it. */
const ICON_SHELVES = ["icons/sundries/flags/", "icons/equipment/shield/"];

const isInt = (v, min = 0) => Number.isInteger(v) && v >= min;
const only = (obj, keys) => Object.keys(obj ?? {}).filter((k) => !keys.includes(k));

/** The ids a file's section rows hold, and the class entries of the cookbook (null without them): what a row's references are linted against. */
function lintContext(rows) {
  const classes = fs.existsSync(CLASSES) ? JSON.parse(fs.readFileSync(CLASSES, "utf8")).entries : null;
  return { classes, sections: new Set(rows.filter((r) => !isReferenceRow(r)).map((r) => r.id)) };
}

/** The shape problems of one authored row, with no page in hand. */
function shapeProblems(row, ctx) {
  const out = [];
  const bad = (msg) => out.push(msg);
  const reference = isReferenceRow(row);
  for (const k of only(row, reference ? REFERENCE_KEYS : SECTION_KEYS)) bad(`has the key ${JSON.stringify(k)}`);
  if (typeof row.id !== "string" || !ID.test(row.id)) bad("id is no ordinal label");
  if (row.icon != null && (typeof row.icon !== "string" || !ICON_SHELVES.some((p) => row.icon.startsWith(p)))) bad("icon is no heraldic shield or banner");
  if (row.sibling != null && (typeof row.sibling !== "string" || !CLASS_ID.test(row.sibling) || (ctx.classes && !Object.hasOwn(ctx.classes, row.sibling)))) bad("sibling is no class of the cookbook");
  if (row.doc != null) {
    if (typeof row.doc !== "string" || !CLASS_ID.test(row.doc)) bad("doc is no class id");
    else if (row.sibling == null) bad("doc names no sibling");
    else if (ctx.classes && ctx.classes[row.sibling]?.meta?.convertedBy !== row.doc) bad("doc is not the conversion the sibling names");
  }
  if (row.base != null && (typeof row.base !== "string" || !CLASS_ID.test(row.base) || (ctx.classes && !Object.hasOwn(ctx.classes, row.base)))) bad("base is no class of the cookbook");
  if (reference) {
    if (typeof row.sameAs !== "string" || row.sameAs === row.id || !ctx.sections.has(row.sameAs)) bad("sameAs is no section row of the file");
    if (row.omit != null && (!Array.isArray(row.omit) || !row.omit.length || new Set(row.omit).size !== row.omit.length || row.omit.some((f) => !FIELDS.includes(f)))) bad("omit is not a list of fields");
    return out;
  }
  if (only(row.head, ["key", "nth"]).length || typeof row.head?.key !== "string" || !KEY.test(row.head.key) || (row.head.nth != null && !isInt(row.head.nth, 1))) bad("head is not {key, nth?}");
  if (row.end != null && (only(row.end, ["blocks"]).length || !isInt(row.end.blocks))) bad("end is not {blocks}");
  if (!Array.isArray(row.lines) || !row.lines.length) return [...out, "has no lines"];
  let last = -1;
  row.lines.forEach((line, i) => {
    const at = `line ${i}`;
    for (const k of only(line, ["block", "label", "reads"])) bad(`${at} has the key ${JSON.stringify(k)}`);
    if (!isInt(line.block) || line.block <= last) bad(`${at} is out of order`);
    last = line.block;
    if (!Object.hasOwn(LABELS, line.label)) bad(`${at} has an unknown label`);
    if (!Array.isArray(line.reads)) bad(`${at} has no reads list`);
    for (const r of line.reads ?? []) {
      if (only(r, ["c", "as", "at", "n", "f"]).length || !isInt(r.c) || !KINDS.includes(r.as) || (r.at != null && !isInt(r.at)) || (r.n != null && !(isInt(r.n, 1) && isOpenKind(r.as))) || (r.f != null && !FIELDS.includes(r.f))) bad(`${at} has a read that is not {c, as, at?, n?, f?}, with n on an open kind alone`);
    }
  });
  return out;
}

/** A row with its known keys in the canonical order and any other key after them, so a key the lint does not know is kept and refused, never dropped. */
const ordered = (row) => Object.fromEntries([...KEY_ORDER.filter((k) => row[k] !== undefined), ...Object.keys(row).filter((k) => !KEY_ORDER.includes(k))].map((k) => [k, row[k]]));

/** An authored file's rows as text: one line per map line, so a diff reads by line. */
function rowText(row, pad) {
  const { lines, ...rest } = row;
  const head = Object.entries(rest).map(([k, v]) => `${pad}  ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  if (!Array.isArray(lines)) return [`${pad}{`, head.join(",\n"), `${pad}}`].join("\n");
  const body = lines.map((l, i) => `${pad}    ${JSON.stringify(l)}${i < lines.length - 1 ? "," : ""}`);
  return [`${pad}{`, ...head.map((h) => `${h},`), `${pad}  "lines": [`, ...body, `${pad}  ]`, `${pad}}`].join("\n");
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
let references = 0;
let verified = 0;

const registered = new Set(ARB_POSTS.map((p) => `${p.slug}.json`));
for (const file of fs.existsSync(REGISTER) ? fs.readdirSync(REGISTER) : []) {
  if (!registered.has(file)) fail(file, "is no registered post's map file");
}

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
  const ctx = lintContext(rows);
  if (!ctx.classes) notes.push(`${slug}: no cookbook/classes.json, references not linted`);
  if (mode === "--seal") {
    for (const row of rows) {
      if (isReferenceRow(row)) continue;
      const section = body ? findSection(body, row.head ?? {}, row.end ?? {}) : null;
      if (!section || section.error) {
        fail(`${slug} ${row.id}`, `cannot seal: ${section ? `heading ${section.error}` : "no local copy"}`);
        continue;
      }
      row.end ??= { blocks: section.blocks.length - 1 };
    }
  }
  const sealed = rows.map(ordered);
  if (mode === "--seal") {
    if (!problems.length) fs.writeFileSync(file, registerText(slug, sealed));
    continue;
  }
  const ids = new Set();
  const spans = [];
  for (const row of sealed) {
    const shape = shapeProblems(row, ctx);
    for (const p of shape) fail(`${slug} ${row.id}`, p);
    if (ids.has(row.id)) fail(slug, `the id ${row.id} repeats`);
    ids.add(row.id);
    rowsCount++;
    if (isReferenceRow(row)) {
      references++;
      continue;
    }
    if (shape.length) continue;
    lines += row.lines.length;
    for (const l of row.lines) {
      for (const r of l.reads) {
        if (r.as === "skip") skips++;
        else reads++;
      }
    }
    if (!body) continue;
    const section = findSection(body, row.head, row.end ?? {});
    if (section.error) {
      fail(`${slug} ${row.id}`, `the heading is ${section.error}`);
      continue;
    }
    for (const p of rowProblems(section.blocks, row)) fail(`${slug} ${row.id}`, p);
    const records = readSection(section, row, slug);
    if (records.length !== row.lines.reduce((n, l) => n + l.reads.filter((r) => r.as !== "skip").length, 0)) fail(`${slug} ${row.id}`, "the records are not one per read");
    spans.push([section.from, section.to, row.id]);
    verified++;
  }
  for (const [a, b, ida] of spans) {
    for (const [c, d, idb] of spans) if (ida < idb && a < d && c < b) fail(slug, `${ida}'s section overlaps ${idb}'s: rows must be siblings`);
  }
  posts.push({ slug, rows: sealed });
}

/* --- pd: creature rows placing spans in a post's sentences ------------------------------ */

const PD_REGISTER = path.join(ROOT, "register", "_posts", PD_SOURCE);
const PD_OUT = path.join(ROOT, "cookbook", "posts", `${PD_SOURCE}.json`);
const PD_LOCAL = path.join(LIB_COMMUNITY, "Pedantic Demography");
const PD_KEYS = {
  section: ["id", "icon", "head", "end", "counts", "reads"],
  group: ["id", "head", "group", "counts", "reads"],
  rule: ["id", "block", "count", "reads"],
  skip: ["id", "head", "skip"],
};
const PD_KEY_ORDER = ["id", "icon", "head", "end", "group", "skip", "block", "count", "counts", "reads"];
const PD_READ_KEYS = ["block", "at", "n", "f", "as", "g", "entry"];
/** An icon is a name in the game-icons set: lower-case words joined by hyphens. */
const PD_ICON = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const pdKindOf = (row) => (isSkipRow(row) ? "skip" : isRuleRow(row) ? "rule" : isGroupRow(row) ? "group" : "section");

/** The shape problems of one authored pd row, with no page in hand. */
function pdShapeProblems(row, sectionIds) {
  const out = [];
  const bad = (msg) => out.push(msg);
  const kind = pdKindOf(row);
  for (const k of only(row, PD_KEYS[kind])) bad(`has the key ${JSON.stringify(k)}`);
  if (typeof row.id !== "string" || !ID.test(row.id)) bad("id is no ordinal label");
  if (kind === "rule") {
    if (!isInt(row.block)) bad("block is no block ordinal");
  } else if (only(row.head, ["key", "nth"]).length || typeof row.head?.key !== "string" || !KEY.test(row.head.key) || (row.head.nth != null && !isInt(row.head.nth, 1))) bad("head is not {key, nth?}");
  if (row.end != null && (only(row.end, ["blocks"]).length || !isInt(row.end.blocks))) bad("end is not {blocks}");
  if (kind === "section" && (typeof row.icon !== "string" || !PD_ICON.test(row.icon))) bad("icon is no icon name");
  if (row.count != null && !isInt(row.count, 1)) bad("count is no token count");
  if (row.counts != null && (!Array.isArray(row.counts) || !row.counts.length || !row.counts.every((n) => isInt(n, 1)))) bad("counts is not a list of token counts");
  if (kind === "skip") return out;
  if (!Array.isArray(row.reads) || !row.reads.length) return [...out, "has no reads"];
  row.reads.forEach((r, i) => {
    const at = `read ${i}`;
    if (only(r, PD_READ_KEYS).length) bad(`${at} is not {block?, at?, n?, f, as, g?, entry?}`);
    if (!PD_FIELDS[r.f]?.includes(r.as)) bad(`${at} is a kind its field does not hold`);
    if (r.g != null && !isInt(r.g)) bad(`${at} names no group ordinal`);
    if (r.entry != null && !sectionIds.has(r.entry)) bad(`${at} names no creature row of the file`);
  });
  return out;
}

/** An authored pd row as text: one line per read, so a diff reads by read. */
function pdRowText(row, pad) {
  const { reads, ...rest } = row;
  const head = Object.entries(rest).map(([k, v]) => `${pad}  ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  if (!Array.isArray(reads)) return [`${pad}{`, head.join(",\n"), `${pad}}`].join("\n");
  const body = reads.map((r, i) => `${pad}    ${JSON.stringify(r)}${i < reads.length - 1 ? "," : ""}`);
  return [`${pad}{`, ...head.map((h) => `${h},`), `${pad}  "reads": [`, ...body, `${pad}  ]`, `${pad}}`].join("\n");
}
const pdRowsText = (rows, pad) => (rows.length ? `[\n${rows.map((r) => pdRowText(r, `${pad}  `)).join(",\n")}\n${pad}]` : "[]");
const pdOrdered = (row) => Object.fromEntries([...PD_KEY_ORDER.filter((k) => row[k] !== undefined), ...Object.keys(row).filter((k) => !PD_KEY_ORDER.includes(k))].map((k) => [k, row[k]]));

const pdPosts = [];
let pdRows = 0;
let pdReads = 0;
let pdVerified = 0;
const pdRegistered = new Set(PD_POSTS.map((p) => `${p.slug}.json`));
for (const file of fs.existsSync(PD_REGISTER) ? fs.readdirSync(PD_REGISTER) : []) {
  if (!pdRegistered.has(file)) fail(file, "is no registered post's map file");
}
for (const { slug } of PD_POSTS) {
  const file = path.join(PD_REGISTER, `${slug}.json`);
  if (!fs.existsSync(file)) continue;
  const authored = JSON.parse(fs.readFileSync(file, "utf8"));
  if (authored.post !== slug || only(authored, ["post", "rows"]).length || !Array.isArray(authored.rows)) {
    fail(slug, "the file is not {post, rows}");
    continue;
  }
  const copy = path.join(PD_LOCAL, `${slug}.json`);
  const body = fs.existsSync(copy) ? normaliseBody(JSON.parse(fs.readFileSync(copy, "utf8")).body_html) : null;
  if (!body) notes.push(`${slug}: no local copy, shape lint only`);
  const rows = authored.rows.map((r) => ({ ...r }));
  const scopeOf = (row) => {
    if (isRuleRow(row)) return body;
    const section = findBoldSection(body, row.head ?? {}, row.end ?? {});
    return section.error ? section : section.blocks;
  };
  if (mode === "--seal") {
    for (const row of rows) {
      if (isSkipRow(row) || (isRuleRow(row) ? row.count != null : row.counts != null)) continue;
      const scope = body ? scopeOf(row) : null;
      if (!scope || scope.error) {
        fail(`${slug} ${row.id}`, `cannot seal: ${scope ? `heading ${scope.error}` : "no local copy"}`);
        continue;
      }
      if (isRuleRow(row)) row.count = tokensOf(scope[row.block]?.text ?? "").length;
      else row.counts = scope.slice(1).map((b) => tokensOf(b.text).length);
    }
    if (!problems.length) fs.writeFileSync(file, `{\n  "post": ${JSON.stringify(slug)},\n  "rows": ${pdRowsText(rows.map(pdOrdered), "  ")}\n}\n`);
    continue;
  }
  const sealed = rows.map(pdOrdered);
  const sectionIds = new Set(sealed.filter((r) => pdKindOf(r) === "section").map((r) => r.id));
  const ids = new Set();
  const heads = new Set();
  for (const row of sealed) {
    const shape = pdShapeProblems(row, sectionIds);
    for (const p of shape) fail(`${slug} ${row.id}`, p);
    if (ids.has(row.id)) fail(slug, `the id ${row.id} repeats`);
    ids.add(row.id);
    pdRows++;
    pdReads += row.reads?.length ?? 0;
    if (!isRuleRow(row) && row.head?.key) {
      const at = `${row.head.key}#${row.head.nth ?? 0}`;
      if (heads.has(at)) fail(slug, `two rows name the heading ${row.head.key}`);
      heads.add(at);
    }
    if (shape.length || !body) continue;
    if (!isSkipRow(row) && (isRuleRow(row) ? row.count == null : row.counts == null)) {
      fail(`${slug} ${row.id}`, "states no token counts; run --seal");
      continue;
    }
    const scope = scopeOf(row);
    if (scope.error) {
      fail(`${slug} ${row.id}`, `the heading is ${scope.error}`);
      continue;
    }
    if (isSkipRow(row)) {
      pdVerified++;
      continue;
    }
    if (!countsHold(scope, row)) fail(`${slug} ${row.id}`, "its blocks no longer count as it states");
    const { problems: authoring, spans } = readSpans(scope, row);
    for (const p of authoring) fail(`${slug} ${row.id}`, p);
    for (const sp of spans) if (sp.miss) fail(`${slug} ${row.id}`, `the ${sp.read.f} read at block ${sp.block}, token ${sp.at} is not of its kind's shape`);
    pdVerified++;
  }
  if (body) {
    body.forEach((b, i) => {
      if (b.bold && !sealed.some((r) => !isRuleRow(r) && r.head?.key === printKey(b.text))) fail(slug, `the bold heading at block ${i} is no row's`);
    });
    const { refused } = extractCreatures(body, sealed, slug);
    for (const r of refused) fail(`${slug} ${r.id}`, `is refused as ${r.reason}`);
  }
  pdPosts.push({ slug, rows: sealed });
}

if (problems.length) {
  for (const p of problems.slice(0, 40)) console.error(`  FAIL: ${p}`);
  if (problems.length > 40) console.error(`  ... and ${problems.length - 40} more`);
  console.error(`compile-posts: ${problems.length} problem(s)`);
  process.exit(1);
}
if (mode === "--seal") {
  console.log("compile-posts: ends written");
  process.exit(0);
}

for (const n of notes) console.log(`  note: ${n}`);
const outputs = [
  { source: ARB_SOURCE, out: OUT, count: posts.length, text: cookbookText(posts), summary: `${posts.length} post(s), ${rowsCount} row(s) (${references} reference), ${lines} line(s), ${reads} read(s), ${skips} skip(s); ${verified} row(s) verified against the local copies` },
  {
    source: PD_SOURCE,
    out: PD_OUT,
    count: pdPosts.length,
    text: `{\n  "source": ${JSON.stringify(PD_SOURCE)},\n  "posts": {\n${pdPosts.map(({ slug, rows }) => `    ${JSON.stringify(slug)}: ${pdRowsText(rows, "    ")}`).join(",\n")}\n  }\n}\n`,
    summary: `${pdPosts.length} post(s), ${pdRows} row(s), ${pdReads} read(s); ${pdVerified} row(s) verified against the local copies`,
  },
];
for (const { source, out, count, text, summary } of outputs) {
  if (mode === "--check") {
    const have = fs.existsSync(out) ? fs.readFileSync(out, "utf8") : null;
    if (have !== text && (count || have !== null)) {
      console.error(`compile-posts: cookbook/posts/${source}.json is not what register/_posts/${source}/ compiles to; run node tools/importer/compile-posts.mjs`);
      process.exit(1);
    }
    console.log(`compile-posts: ${source} ok, ${summary}`);
  } else {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, text);
    console.log(`compile-posts: wrote cookbook/posts/${source}.json, ${summary}`);
  }
}
