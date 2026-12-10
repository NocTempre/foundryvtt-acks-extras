/**
 * The source-stamp gate: every key written under a `cookbook` flag is one
 * `scripts/lib/source-stamp.mjs` declares, and the sites that still write the
 * scattered shapes only shrink. The shape and its rulings are
 * `docs/importer/DECISIONS.md`, 2026-12-09, "Every document the importer writes
 * carries one source stamp".
 *
 * It parses every `scripts/**.mjs` that names `cookbook` and reads five shapes
 * of write: an object literal under a `cookbook` property (a plain, a quoted or a
 * `[\`flags.x.cookbook\`]` computed key), the fields handed to `sourceStamp` or
 * `stampForEntry`, an assignment to a `.cookbook`
 * member, a dotted path string or template (`flags.x.cookbook.<key>`), and an
 * assignment to a `.cookbook.<key>` member. A conditional or logical spread of a
 * literal is read through; a spread of anything else is opaque and passes only
 * for the names in `OPAQUE_SPREADS`.
 *
 * Five rules, each line of output opening with its name:
 *
 *   keys     a key written under `cookbook` that `STAMP_KEYS` does not list.
 *            No baseline: a new key is added to `STAMP_KEYS` in the same change.
 *   literal  a literal carrying `id` outside `lib/source-stamp.mjs`, past the
 *            path's count in `source-stamp-baseline.json` (`ids`). A stamp is
 *            built by `sourceStamp`/`stampForEntry`.
 *   dotted   a dotted path or member write naming a key `STAMP_KEYS` does not
 *            list. No baseline.
 *   retired  a `STAMP_KEYS.retiring` key written, past the (path, key) count in
 *            the baseline (`retired`).
 *   shrink   `STAMP_KEYS.retiring` holds a key the baseline's `retiring` does
 *            not, or a baseline count above what the tree writes (lower it, or
 *            delete the row at zero).
 *
 * The baseline only shrinks, as `tools/importer/ratchet.jsonl` does: a count
 * that fell is a `shrink` failure until the baseline says so.
 *
 *   node --expose-internals tools/importer/check-source-stamp.mjs
 */
import "../expose-internals.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseModule, walk, staticText } from "./ratchet-symbols.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The repository root, two directories above this file. */
export const ROOT = path.resolve(HERE, "..", "..");
/** The committed baseline of today's scattered sites, from the repository root. */
export const BASELINE_PATH = "tools/importer/source-stamp-baseline.json";
/** The calls that build a stamp from a literal, and the index of the argument that holds its fields. */
const BUILDERS = Object.freeze({ sourceStamp: 0, stampForEntry: 1 });
/** The one file that may build a stamp literal. */
const BUILDER = "scripts/lib/source-stamp.mjs";
/** The spread calls a `cookbook` literal may take whole: each returns keys the stamp's allowlist already lists. */
export const OPAQUE_SPREADS = Object.freeze(["recipeReadStamp", "bookStamp"]);

const keyName = (p) => (p.computed ? staticText(p.key) : p.key.type === "Identifier" ? p.key.name : String(p.key.value));

/** The name a member's property spells, or null where it is computed from a variable. */
const memberName = (m) => (m.computed ? staticText(m.property) : m.property.name);

/** Whether a node is a member read ending in `.cookbook` (the stored stamp itself, as `...mine.cookbook` spreads it). */
const isStoredStamp = (node) => node?.type === "MemberExpression" && memberName(node) === "cookbook";

/**
 * The keys an object literal writes, reading through conditional and logical
 * spreads. A spread that cannot be read is listed in `opaque` unless it is one
 * of `OPAQUE_SPREADS` or the stored stamp.
 *
 * @returns {{keys: string[], opaque: string[], hasId: boolean}}
 */
function literalKeys(node, source) {
  const out = { keys: [], opaque: [], hasId: false };
  const take = (n) => {
    if (!n) return;
    if (n.type === "ObjectExpression") {
      for (const p of n.properties) {
        if (p.type === "SpreadElement") take(p.argument);
        else {
          const k = keyName(p);
          if (k === null || k === undefined) out.opaque.push(`computed key ${source.slice(p.key.start, p.key.end)}`);
          else out.keys.push(k);
        }
      }
    } else if (n.type === "ConditionalExpression") {
      take(n.consequent);
      take(n.alternate);
    } else if (n.type === "LogicalExpression") {
      take(n.right);
    } else if (n.type === "CallExpression" && n.callee.type === "Identifier" && OPAQUE_SPREADS.includes(n.callee.name)) {
      // keys the allowlist already holds
    } else if (isStoredStamp(n)) {
      // the stored stamp carried over
    } else out.opaque.push(source.slice(n.start, n.end).slice(0, 60));
  };
  take(node);
  out.hasId = out.keys.includes("id");
  return out;
}

/** Whether a computed or plain property key names the `cookbook` flag. */
const namesCookbook = (p) => {
  if (!p.computed) return keyName(p) === "cookbook";
  const k = p.key;
  const text = k.type === "TemplateLiteral" ? (k.quasis.at(-1).value.cooked ?? "") : (staticText(k) ?? "");
  return /(^|\.)cookbook$/.test(text);
};

/**
 * Every write of a stamp in one source text.
 *
 * @param {string} source
 * @returns {{literals: {line: number, keys: string[], opaque: string[], hasId: boolean}[], dotted: {line: number, key: string}[]}}
 */
export function writesIn(source) {
  const literals = [];
  const dotted = [];
  const parsed = parseModule(source);
  const addLiteral = (node, at, built = false) => {
    if (node?.type !== "ObjectExpression") return;
    const found = literalKeys(node, source);
    literals.push({ line: at.loc.start.line, ...found, hasId: found.hasId && !built });
  };
  walk(parsed.ast, (n) => {
    if (n.type === "Property" && namesCookbook(n)) addLiteral(n.value, n);
    // The fields handed to a builder are read as a stamp's keys; they are not a literal that carries `id` on its own.
    if (n.type === "CallExpression" && n.callee.type === "Identifier" && BUILDERS[n.callee.name] !== undefined) addLiteral(n.arguments[BUILDERS[n.callee.name]], n, true);
    if (n.type === "AssignmentExpression" && n.left.type === "MemberExpression") {
      if (memberName(n.left) === "cookbook") addLiteral(n.right, n);
      else if (n.left.object.type === "MemberExpression" && memberName(n.left.object) === "cookbook") {
        const key = memberName(n.left);
        if (key) dotted.push({ line: n.loc.start.line, key });
      }
    }
    const text = n.type === "Literal" && typeof n.value === "string" ? n.value : n.type === "TemplateLiteral" ? n.quasis.map((q) => q.value.cooked ?? q.value.raw).join("\u0000") : null;
    if (text) for (const m of text.matchAll(/(?:^|[.\u0000])cookbook\.([A-Za-z_]\w*)/g)) dotted.push({ line: n.loc.start.line, key: m[1] });
  });
  return { literals, dotted };
}

/** The repository-relative paths of every `.mjs` under `scripts/`, sorted. */
function scriptFiles(root) {
  const out = [];
  const visit = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) visit(p);
      else if (e.name.endsWith(".mjs")) out.push(path.relative(root, p).split(path.sep).join("/"));
    }
  };
  visit(path.join(root, "scripts"));
  return out.sort();
}

/**
 * Reads the tree: per file, its writes (`writesIn`), for the files that name
 * `cookbook`.
 *
 * @param {string} [root]
 * @returns {Map<string, ReturnType<typeof writesIn>>}
 */
export function scanTree(root = ROOT) {
  const out = new Map();
  for (const rel of scriptFiles(root)) {
    const source = fs.readFileSync(path.join(root, rel), "utf8");
    if (!source.includes("cookbook")) continue;
    const writes = writesIn(source);
    if (writes.literals.length || writes.dotted.length) out.set(rel, writes);
  }
  return out;
}

/** The sites the tree holds today, as the baseline counts them: `ids` per path and `retired` per `path|key`. */
export function countsOf(scan, retiring, builder = BUILDER) {
  const ids = {};
  const retired = {};
  for (const [rel, w] of scan) {
    const idLiterals = rel === builder ? 0 : w.literals.filter((l) => l.hasId).length;
    if (idLiterals) ids[rel] = idLiterals;
    const written = [...w.literals.flatMap((l) => l.keys), ...w.dotted.map((d) => d.key)];
    for (const key of written) if (retiring.includes(key)) retired[`${rel}|${key}`] = (retired[`${rel}|${key}`] ?? 0) + 1;
  }
  return { ids, retired };
}

/**
 * Holds a scan to `STAMP_KEYS` and the baseline.
 *
 * @param {ReturnType<typeof scanTree>} scan
 * @param {Record<string, string[]>} keys `STAMP_KEYS`
 * @param {{retiring: string[], ids: Record<string, number>, retired: Record<string, number>}} baseline
 * @returns {string[]} one line per problem, each opening with its rule
 */
export function check(scan, keys, baseline, builder = BUILDER) {
  const problems = [];
  const all = new Set(Object.values(keys).flat());
  for (const [rel, w] of scan) {
    for (const l of w.literals) {
      for (const k of new Set(l.keys)) if (!all.has(k)) problems.push(`keys: ${rel}:${l.line} writes "${k}" under cookbook; it is not in STAMP_KEYS (scripts/lib/source-stamp.mjs)`);
      if (rel !== builder) for (const o of l.opaque) problems.push(`keys: ${rel}:${l.line} spreads \`${o}\` into a cookbook literal; its keys cannot be read (name it in OPAQUE_SPREADS only if it returns listed keys)`);
    }
    for (const d of w.dotted) if (!all.has(d.key)) problems.push(`dotted: ${rel}:${d.line} names cookbook.${d.key}; it is not in STAMP_KEYS`);
  }
  const have = countsOf(scan, keys.retiring ?? [], builder);
  const compare = (rule, now, was, what, fix) => {
    for (const k of new Set([...Object.keys(now), ...Object.keys(was)])) {
      const n = now[k] ?? 0;
      const b = was[k] ?? 0;
      if (n > b) problems.push(`${rule}: ${k.replace("|", " ")} ${what(n)}, baseline ${b}; ${fix}`);
      else if (n < b) problems.push(`shrink: ${k.replace("|", " ")} ${what(n)}, baseline ${b}; lower it in ${BASELINE_PATH}${n ? "" : " (delete the row)"}`);
    }
  };
  compare("literal", have.ids, baseline.ids ?? {}, (n) => `holds ${n} cookbook literal(s) carrying id`, "build the stamp with sourceStamp or stampForEntry");
  compare("retired", have.retired, baseline.retired ?? {}, (n) => `writes the retiring key ${n} time(s)`, "a retiring key is never newly written");
  for (const k of keys.retiring ?? []) if (!(baseline.retiring ?? []).includes(k)) problems.push(`shrink: STAMP_KEYS.retiring holds "${k}", which the baseline's retiring list does not; the list only shrinks`);
  for (const k of baseline.retiring ?? []) if (!(keys.retiring ?? []).includes(k)) problems.push(`shrink: the baseline's retiring list holds "${k}", which STAMP_KEYS no longer does; delete it from ${BASELINE_PATH}`);
  return problems;
}

/** Reads the baseline file, or reports it unreadable. */
function readBaseline(root) {
  try {
    return { baseline: JSON.parse(fs.readFileSync(path.join(root, BASELINE_PATH), "utf8")), problems: [] };
  } catch (err) {
    return { baseline: { retiring: [], ids: {}, retired: {} }, problems: [`baseline: ${BASELINE_PATH} cannot be read — ${err.message}`] };
  }
}

/** Runs the gate on `root`, printing its verdict; returns the exit status. */
export async function run(root = ROOT) {
  const { STAMP_KEYS } = await import(pathToFileURL(path.join(root, BUILDER)).href);
  const { baseline, problems: unreadable } = readBaseline(root);
  const problems = [...unreadable, ...check(scanTree(root), STAMP_KEYS, baseline)];
  if (problems.length) {
    for (const p of problems) console.error(`check-source-stamp: ${p}`);
    console.error(`check-source-stamp: ${problems.length} problem(s)`);
    return 1;
  }
  console.log("check-source-stamp: ok");
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await run());
