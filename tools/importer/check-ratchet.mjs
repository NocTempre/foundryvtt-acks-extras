/**
 * The importer ratchet: the list of code that still reads a book's source
 * outside a source adapter, and the gate that lets it only shrink.
 * `tools/importer/ratchet.jsonl` holds one JSON row per line, sorted by path
 * then symbol; the vocabulary is `docs/importer/PIPELINE.md`, "Pipeline terms".
 * The rulings are `docs/importer/DECISIONS.md`, 2026-11-30, "The importer
 * ratchet".
 *
 * A row: `{id, path, symbol, what, reads, sourceReads, kinds, sources, adapter,
 * transform, note}`. `sourceReads` counts the uses of a read binding the symbol
 * makes (`ratchet-symbols.mjs` says what reads). `sources` maps a source (book)
 * id to `"*"` (every entry of `kinds` in it) or the entry ids the symbol still
 * serves; `null` is not yet audited, and the first touch fills it in. The book
 * `"*"` is every book the cookbook holds, and a row whose sources are only
 * `{"*": "*"}` is as unaudited as a null one.
 * `adapter` and `transform` name the files that take over, null while none has.
 *
 * Three state rules read the tree:
 *
 *   read   a use of a read binding outside an adapter, at a (path, symbol) no
 *          row names or above the row's count. No excuse comment.
 *   stale  a row whose reads fell, whose symbol is gone, or whose `sources`
 *          and `sourceReads` are both empty (the row is finished: delete it).
 *   census a row that lists a book holding none of its `kinds`, where the
 *          cookbooks hold entries of every one of them (a kind of scene, zone
 *          or link has none): the listing was never true, and the book goes.
 *          A book that prints the kind and stands on no row is not judged: it
 *          may have migrated, or the code may never reach it.
 *
 * Three diff rules read a change (`--diff <from> <to>`, git revisions or tree
 * ids, both read from git objects and never from the working tree). They are
 * skipped where `from` holds no ratchet:
 *
 *   parse  a read of a text by its words added under `scripts/importer/`,
 *          outside a listed symbol: a word-bearing RegExp, built ones too, or
 *          a `split`, `indexOf`, `includes`, `startsWith` or the like given a
 *          word (`regexesOf`, which says what it cannot see). A module that
 *          is an adapter is judged only as it is added.
 *          `// ratchet-ok: <reason>` on its line or the line above excuses it.
 *   touch  a listed symbol's tokens changed, and its row did not shrink: its
 *          read counts fall, or sources leave it, each with a transform that is
 *          in the change, reads no source, and names the id. An entry id is
 *          named by a literal equal to it or headed by it; a book id by a
 *          string where the row format puts a book (an object key, a `book`
 *          property's value, a `BOOK` constant) or by one naming an entry of
 *          that book the row served, never by a bare string elsewhere.
 *          The transform is the one the tip's row names. A row deleted in the
 *          change names none, and an emptied row cannot stay to name one
 *          (`stale`), so its base row's transform or any module of the change
 *          that holds no row may carry its sources; over a range of commits,
 *          only a module written in a commit that changed the row, so another
 *          slice's transform never answers for it. A symbol gone from its place
 *          is followed into every module the change touches: what it became is
 *          each symbol of its kind a module gained that holds half its words in
 *          order, or that took over a use of its name (a symbol that used the
 *          old name uses the new one instead). A new name alone is no change.
 *          With none it was deleted. A change that only removes code passes:
 *          the new token stream is the old one with tokens taken out and nothing
 *          added, so the symbol reads no more than it did. A row leaves only
 *          with its code: a row deleted while its code stands, in place or
 *          followed, is refused unless a transform names each source it served
 *          or it is a source row that counted reads or was never audited (null or `{"*": "*"}`) and
 *          whose code reads nothing on either side by the classifier the run
 *          holds (miscounted, or finished),
 *          and code moved into a module holding no row is judged as a transform
 *          of its own. A row whose sources are carried still stays while a
 *          word pattern (what `parse` names) its code
 *          held stands in that code, an adapter's and an excused line's
 *          apart: naming a book in a transform moves no read. A row may go with its code, renamed or moved, under its
 *          id. A kept row whose sources narrowed is judged the same way
 *          whether its code changed, only lost tokens or was not touched; a
 *          row not yet audited (`sources` null or `{"*": "*"}`) is judged only when its code
 *          changed, since filling it in is the audit. A kept row that dropped
 *          a kind from `kinds` is judged the same untouched or changed: the
 *          kind leaves only with changed code whose row reads fewer sources,
 *          or with a transform in the change that names an entry of that kind
 *          in a source the row served. A book that holds none of a row's kinds
 *          was never served, and leaving it unnamed is not refused.
 *   grow   a row added, a read count raised, `sources` or `kinds` widened, or an
 *          entry new in `cookbook/*.json` whose kind a row's `kinds` holds,
 *          whichever book it is in (a book no row lists yet goes through the
 *          reader just the same), with no such transform in the change naming
 *          it. A row whose `kinds` is empty is generic: this rule does not
 *          consult it. One correction is no growth: in a change that leaves
 *          the row's file alone, a book may join the row that already printed
 *          one of its kinds before the change, since the code served it unlisted
 *          (`onlyRelisted`). Another is no growth either: a word row, below, for a
 *          symbol that read a text by its words before the change, in a file the
 *          change leaves alone. A row that went with its code (above) is held to the
 *          base row of its id.
 *
 * A word row lists a symbol that reads no source and picks a text by its words:
 * `reads` is `records`, `sources` null, `sourceReads` empty, `transform` null
 * (`isWordRow`). It holds no book, so no transform has to name one: a change to
 * the symbol's code takes its every such read out, excused ones too, and
 * deletes the row (`touch`), and one that holds none is `stale`.
 *
 * Each problem is one line that opens with its rule, `read:`, `stale:`,
 * `census:`, `touch:`, `grow:` or `parse:`. `--skip <rule,...>` leaves out the diff
 * rules it names: the commit tool passes `parse` alone, where the owner's
 * quoted ask stands it down (`.claude/skills/acks-commit/commit-own-hunks.mjs`,
 * `asked`). No quote stands `touch` or `grow` down: a change that reaches a
 * listed symbol does its row's whole migration (importer DECISIONS 2026-12-11).
 *
 * It reads Node's bundled acorn (`ratchet-symbols.mjs`), which needs
 * `--expose-internals`; a run without it starts itself again with the flag
 * (`tools/expose-internals.mjs`).
 *
 *   node tools/importer/check-ratchet.mjs [--diff <from> <to> [--skip <rule,...>]]
 */
import "../expose-internals.mjs";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  isAdapter, isWatched, mayRead, parseModule, symbolsOf, symbolAt, streamOf, readsOf, regexesOf, excusedLines, literalsOf, bookIdsOf, bookIdsOfJson, importSpecs, resolveSpec,
} from "./ratchet-symbols.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The repository root, two directories above this file. */
export const ROOT = path.resolve(HERE, "..", "..");
/** The backlog file, from the repository root. */
export const RATCHET_PATH = "tools/importer/ratchet.jsonl";
/** The longest note a row carries. */
const NOTE_MAX = 120;
/** The diff rules a `--skip` may name: `parse` alone, since no quote stands `touch` or `grow` down. */
export const DIFF_RULES = ["parse"];
/** The keys of a row, in the order a line writes them. */
export const ROW_KEYS = ["id", "path", "symbol", "what", "reads", "sourceReads", "kinds", "sources", "adapter", "transform", "note"];

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const rowKey = (r) => `${r.path}\u0000${r.symbol}`;

/* ------------------------------------------------------------------ rows */

/**
 * Reads the backlog text into rows. A line that is not a whole row, a path and
 * symbol out of order or repeated, a note over its limit and a repeated id are
 * problems.
 *
 * @param {string} text
 * @returns {{rows: object[], problems: string[]}}
 */
export function parseRows(text) {
  const rows = [];
  const problems = [];
  const ids = new Set();
  text.split("\n").forEach((line, i) => {
    if (!line.trim()) return;
    let r;
    try {
      r = JSON.parse(line);
    } catch (error) {
      problems.push(`${RATCHET_PATH}:${i + 1}: not JSON — ${error.message}`);
      return;
    }
    const where = `${RATCHET_PATH}:${i + 1}`;
    const keys = Object.keys(r);
    if (JSON.stringify(keys) !== JSON.stringify(ROW_KEYS)) problems.push(`${where}: keys are ${keys.join(",")}, expected ${ROW_KEYS.join(",")}`);
    if (typeof r.id !== "string" || typeof r.path !== "string" || typeof r.symbol !== "string") problems.push(`${where}: id, path and symbol are strings`);
    if (!["function", "method", "table", "register", "class"].includes(r.what)) problems.push(`${where}: what ${JSON.stringify(r.what)}`);
    if (!["source", "records", "both"].includes(r.reads)) problems.push(`${where}: reads ${JSON.stringify(r.reads)}`);
    if (!r.sourceReads || typeof r.sourceReads !== "object" || Object.values(r.sourceReads).some((n) => !Number.isInteger(n) || n < 1)) problems.push(`${where}: sourceReads maps a binding to a count of one or more`);
    if (!Array.isArray(r.kinds)) problems.push(`${where}: kinds is a list`);
    if (r.sources !== null && (typeof r.sources !== "object" || Object.values(r.sources).some((v) => v !== "*" && !Array.isArray(v)))) problems.push(`${where}: sources is null or maps a source to "*" or a list of entry ids`);
    if (typeof r.note !== "string" || r.note.length > NOTE_MAX) problems.push(`${where}: note is a string of at most ${NOTE_MAX} characters`);
    if (ids.has(r.id)) problems.push(`${where}: id ${r.id} repeats`);
    ids.add(r.id);
    const last = rows.at(-1);
    if (last) {
      const order = cmp(last.path, r.path) || cmp(last.symbol, r.symbol);
      if (order === 0) problems.push(`${where}: ${r.path} ${r.symbol} repeats`);
      else if (order > 0) problems.push(`${where}: ${r.path} ${r.symbol} is out of order (sorted by path, then symbol)`);
    }
    rows.push(r);
  });
  return { rows, problems };
}

/** The backlog text of rows already in order, one line each. */
export const rowsText = (rows) => rows.map((r) => JSON.stringify(Object.fromEntries(ROW_KEYS.map((k) => [k, r[k]])))).join("\n") + (rows.length ? "\n" : "");

/** The rows of a path, by symbol. */
function byPath(rows) {
  const m = new Map();
  for (const r of rows) {
    if (!m.has(r.path)) m.set(r.path, new Map());
    m.get(r.path).set(r.symbol, r);
  }
  return m;
}

/** The share of an old symbol's words that a new symbol holds, 0.5 and over reading as the same code renamed. */
const CARRIED = 0.5;
const KEYWORDS = /^(return|const|let|var|if|else|for|of|in|function|new|await|async|null|true|false|typeof|export)$/;

/** The words (identifiers, numbers, strings) of a token stream. */
const wordsOf = (stream) => stream.split("\u0000").filter((t) => /^[\w$"'`]/.test(t) && !KEYWORDS.test(t));

/** The part of `was`'s words that `now` holds in the same order, by the longest common subsequence; 0 where `was` has none. */
function kept(was, now) {
  const a = wordsOf(was);
  const b = wordsOf(now);
  if (!a.length) return 0;
  let prev = new Array(b.length + 1).fill(0);
  for (const x of a) {
    const cur = [0];
    for (let j = 0; j < b.length; j++) cur.push(x === b[j] ? prev[j] + 1 : Math.max(prev[j + 1], cur[j]));
    prev = cur;
  }
  return prev[b.length] / a.length;
}

const sum = (o) => Object.values(o ?? {}).reduce((a, b) => a + b, 0);

/** @type {(row: Listing) => boolean} Whether a row lists a symbol for the words it reads a text by, and for no source. */
const isWordRow = (row) => row.reads === "records" && row.sources === null && row.transform === null && sum(row.sourceReads) === 0;

/** @type {(ranges: [number, number][], at: number) => boolean} */
const holdsAt = (ranges, at) => ranges.some(([x, y]) => at >= x && at < y);

/** @type {(s: {parsed: ReturnType<typeof parseModule>}, sym: {ranges: [number, number][]}|null|undefined) => ReturnType<typeof regexesOf>} The reads of a text by its words a symbol makes, excused ones too. */
const wordReadsIn = (s, sym) => regexesOf(s.parsed).filter((r) => !sym || holdsAt(sym.ranges, r.offset));

/* ----------------------------------------------------------------- state */

/**
 * One file's symbols and reads under a set of rows.
 *
 * @param {string} source
 * @param {string} rel
 * @param {(p: string) => boolean} has
 * @param {Set<string>|null} listed symbol names a row names in this file
 * @param {boolean} watched whether the file's reads count
 */
export function scanFile(source, rel, has, listed, watched) {
  const parsed = parseModule(source);
  const symbols = symbolsOf(parsed);
  const reads = watched && mayRead(source) ? readsOf(parsed, rel, has, symbols, listed) : [];
  return { parsed, symbols, reads };
}

/**
 * Whether a file is one of the cookbooks that hold entries.
 * @param {string} p
 */
const isCookbook = (p) => /^cookbook\/[^/]+\.json$/u.test(p) && p !== "cookbook/index.json";

/** @typedef {{name: string, ranges: [number, number][]}} Listed a top-level symbol of a module */

/**
 * Every cookbook entry of a tree, by id: a creature's other form, held on its
 * first's entry (`otherForm`), counts as an entry of its own.
 *
 * @param {Iterable<string>} files
 * @param {(p: string) => string|null} read
 * @returns {Map<string, {kind: string, book: string}>}
 */
function entriesOf(files, read) {
  /** @type {Map<string, {kind: string, book: string}>} */
  const m = new Map();
  for (const f of files) {
    const text = isCookbook(f) ? read(f) : null;
    if (text === null) continue;
    const doc = /** @type {{book?: string|{id: string}, entries?: Record<string, {kind: string, book?: string, otherForm?: {id: string}}>}} */ (JSON.parse(text));
    const whole = typeof doc.book === "string" ? doc.book : doc.book?.id;
    for (const [id, e] of Object.entries(doc.entries ?? {})) {
      const held = { kind: e.kind, book: e.book ?? whole ?? "" };
      m.set(id, held);
      if (e.otherForm) m.set(e.otherForm.id, held);
    }
  }
  return m;
}

/** @typedef {{id: string, path: string, symbol: string, reads: string, kinds: string[], sources: Record<string, string|string[]>|null, sourceReads: Record<string, number>, transform: string|null, note: string}} Listing a ratchet row, as its list is judged */

/**
 * The books that print each kind.
 *
 * @param {Map<string, {kind: string, book: string}>} entries
 * @returns {Map<string, Set<string>>}
 */
function booksOfKinds(entries) {
  /** @type {Map<string, Set<string>>} */
  const printed = new Map();
  for (const { kind, book } of entries.values()) printed.set(kind, (printed.get(kind) ?? new Set()).add(book));
  return printed;
}

/**
 * Whether a change only corrects what a row lists: the row's place and reads
 * stand, no book leaves but one that printed none of its kinds, a kindless row
 * alone gains kinds, and each book added printed one of them before the change.
 * The caller holds that the row's file is not in the change.
 *
 * @param {Listing} base
 * @param {Listing} row
 * @param {Map<string, Set<string>>} printed before the change
 */
function onlyRelisted(base, row, printed) {
  if (base.id !== row.id || !base.sources || !row.sources || base.reads !== row.reads) return false;
  if (JSON.stringify(base.sourceReads) !== JSON.stringify(row.sourceReads)) return false;
  if (base.kinds.length > 0 && base.kinds.join(" ") !== row.kinds.join(" ")) return false;
  const holds = (/** @type {string} */ book) => row.kinds.some((k) => printed.get(k)?.has(book));
  const { sources } = row;
  return Object.entries(base.sources).every(([book, v]) => JSON.stringify(sources[book]) === JSON.stringify(v) || (!(book in sources) && !holds(book)))
    && Object.keys(sources).every((book) => book in (base.sources ?? {}) || holds(book));
}

/**
 * The state rule `census`: a listed book that holds none of its row's kinds.
 *
 * @param {Listing[]} rows
 * @param {Map<string, {kind: string, book: string}>} entries
 * @returns {string[]}
 */
function censusProblems(rows, entries) {
  const printed = booksOfKinds(entries);
  return rows.filter((r) => r.sources !== null && r.kinds.length > 0 && r.kinds.every((k) => printed.has(k))).flatMap((r) =>
    Object.keys(r.sources ?? {}).filter((b) => b !== "*" && r.kinds.every((k) => !printed.get(k)?.has(b)))
      .map((b) => `census: ${r.id} ${r.path} ${r.symbol} lists ${b}, whose cookbook holds no ${r.kinds.join(" or ")}; take the book off the row`));
}

/**
 * The state rules over a tree: `read`, `stale` and `census`.
 *
 * @param {Listing[]} rows
 * @param {{files: string[], read: (p: string) => string|null}} tree
 * @returns {string[]} one line per problem
 */
export function stateProblems(rows, tree) {
  const problems = censusProblems(rows, entriesOf(tree.files, tree.read));
  const present = new Set(tree.files);
  const has = (p) => present.has(p);
  const index = byPath(rows);
  const actual = new Map();
  const bump = (row, key, n) => {
    const m = actual.get(row.id) ?? {};
    m[key] = (m[key] ?? 0) + n;
    actual.set(row.id, m);
  };
  const scans = new Map();
  const candidates = new Set([...tree.files.filter((f) => isWatched(f)), ...index.keys()].filter((f) => f.endsWith(".mjs") && present.has(f)));
  for (const rel of candidates) {
    const source = tree.read(rel);
    if (source === null) continue;
    const held = index.get(rel);
    if (!held && !(isWatched(rel) && mayRead(source))) continue;
    let scan;
    try {
      scan = scanFile(source, rel, has, held ? new Set(held.keys()) : null, isWatched(rel));
    } catch (error) {
      problems.push(`${rel}: cannot parse — ${String(error?.message ?? error).split("\n", 1)[0]}`);
      continue;
    }
    scans.set(rel, scan);
    for (const r of scan.reads) {
      const row = held?.get(r.symbol) ?? held?.get("*");
      if (!row) problems.push(`read: ${rel} ${r.symbol} reads a source (${r.key}${r.n > 1 ? ` x${r.n}` : ""}) and has no row in ${RATCHET_PATH}. Build it on a staging-record transform and an adapter instead (docs/importer/PIPELINE.md, "Pipeline terms")`);
      else bump(row, r.key, r.n);
    }
  }
  for (const row of rows) {
    if (!present.has(row.path)) {
      problems.push(`stale: ${row.id} ${row.path} is gone; delete the row`);
      continue;
    }
    const scan = /** @type {ReturnType<typeof scanFile>|undefined} */ (scans.get(row.path));
    if (!scan) continue;
    if (row.symbol !== "*" && scan.symbols.every((s) => !(s.name === row.symbol))) {
      problems.push(`stale: ${row.id} ${row.path} ${row.symbol} is gone; delete the row`);
      continue;
    }
    if (isWordRow(row) && !wordReadsIn(scan, scan.symbols.find((s) => s.name === row.symbol)).length) {
      problems.push(`stale: ${row.id} ${row.path} ${row.symbol} reads no text by its words; delete the row`);
      continue;
    }
    const have = actual.get(row.id) ?? {};
    for (const [key, n] of Object.entries(row.sourceReads)) {
      const now = have[key] ?? 0;
      if (now < n) problems.push(`stale: ${row.id} ${row.path} ${row.symbol} holds ${key} x${n} and reads it ${now} time(s); write the row down (the ratchet only shrinks)`);
    }
    for (const [key, n] of Object.entries(have)) {
      const held = row.sourceReads[key] ?? 0;
      if (n > held) problems.push(`read: ${row.id} ${row.path} ${row.symbol} reads ${key} x${n} where its row holds ${held}`);
    }
    const empty = row.sources !== null && Object.keys(row.sources).length === 0;
    if (empty && sum(row.sourceReads) === 0) problems.push(`stale: ${row.id} ${row.path} ${row.symbol} serves no source and reads none; delete the row`);
  }
  return problems;
}

/* ------------------------------------------------------------------ diff */

/** Sources of a row as a map of book to `"*"` or a set of ids; null is every book. */
function normalise(sources) {
  if (sources === null) return null;
  return new Map(Object.entries(sources).map(([b, v]) => [b, v === "*" ? "*" : new Set(v)]));
}

/** Whether a literal names an entry id: the id, or the id as the head of a dotted or slashed name. */
const names = (literal, id) => literal === id || literal.startsWith(`${id}.`) || literal.startsWith(`${id}/`) || literal.includes(`/${id}/`);

/**
 * The diff rules over a change.
 *
 * @param {object} c
 * @param {{path: string, status: string, old: string|null}[]} c.changes git's name-status with renames
 * @param {{rows: object[]|null, read: (p: string) => string|null, has: (p: string) => boolean}} c.from
 * @param {{rows: object[]|null, read: (p: string) => string|null, has: (p: string) => boolean}} c.to
 * @param {(side: "from"|"to") => Map<string, {kind: string, book: string}>} c.entries cookbook entries of a side
 * @param {((id: string) => Set<string>)|null} [c.writtenWith] over a range of commits, the modules written in the commits that changed a row; null where the change is one
 * @param {(line: string) => void} [c.note] where a skipped (row, book) is printed; stdout by default
 * @returns {string[]} one line per problem; empty where `from` holds no ratchet
 */
export function diffProblems({ changes, from, to, entries, writtenWith = null, note = (line) => console.log(line) }) {
  if (!from.rows) return [];
  const problems = [];
  const toRows = to.rows ?? [];
  const changed = new Map(changes.filter((c) => c.status !== "D").map((c) => [c.path, c]));
  const renamedTo = new Map(changes.filter((c) => c.old).map((c) => [c.old, c.path]));
  const deleted = new Set(changes.filter((c) => c.status === "D").map((c) => c.path));
  const baseOf = (p) => changed.get(p)?.old ?? p;
  const tipOf = (p) => renamedTo.get(p) ?? p;
  const fromIdx = byPath(from.rows);
  const toIdx = byPath(toRows);
  const cache = new Map();
  const scan = (side, rel) => {
    const k = `${side.name}:${rel}`;
    if (!cache.has(k)) {
      const text = side.read(rel);
      let s = null;
      if (text !== null) {
        try {
          const held = (side.name === "from" ? fromIdx : toIdx).get(rel);
          s = scanFile(text, rel, side.has, held ? new Set(held.keys()) : null, isWatched(rel));
        } catch {
          s = null;
        }
      }
      cache.set(k, s);
    }
    return cache.get(k);
  };
  const F = { ...from, name: "from" };
  const T = { ...to, name: "to" };

  const universe = (book, kinds) => [...entries("from")].filter(([, e]) => e.book === book && (!kinds.length || kinds.includes(e.kind))).map(([id]) => id);
  const allBooks = () => [...new Set([...entries("from").values()].map((e) => e.book))];
  /* A book is unserved by a row when every kind of the row is one the cookbook holds entries of and the book holds none of them: the listing was never true. A kind the cookbook holds no entry of (scene, zone and link rows live in `doc.scenes`) keeps the row out of the rule. */
  let kindSet = null;
  const entryKinds = () => (kindSet ??= new Set([...entries("from").values()].map((e) => e.kind)));
  const unserved = (book, kinds) => kinds.length > 0 && kinds.every((k) => entryKinds().has(k)) && universe(book, kinds).length === 0;
  const skipped = new Set();
  /* A `"*"` book is every book the cookbook holds, each whole; a row whose sources are only that is as unaudited as a null one. */
  const everyBook = (sources) => sources !== null && Object.keys(sources).length === 1 && sources["*"] === "*";
  const booksOf = (sources) => (sources !== null && sources["*"] === "*" ? new Map(allBooks().map((bk) => [bk, "*"])) : normalise(sources));
  const unaudited = (row) => row.sources === null || everyBook(row.sources);
  /* A transform in the change: scripts, not an adapter, no read; the literals of it and of what it imports, and the book ids standing where a row puts one. */
  const cleanSeen = new Map();
  const cleanTransform = (rel) => {
    if (!cleanSeen.has(rel)) cleanSeen.set(rel, readTransform(rel));
    return cleanSeen.get(rel);
  };
  const readTransform = (rel) => {
    if (!rel || !rel.startsWith("scripts/") || !rel.endsWith(".mjs") || isAdapter(rel) || !T.has(rel) || !changed.has(rel)) return null;
    const s = scan(T, rel);
    if (!s || s.reads.length) return null;
    const lits = literalsOf(s.parsed);
    const books = new Set(bookIdsOf(s.parsed));
    for (const spec of importSpecs(s.parsed)) {
      const target = resolveSpec(rel, spec, T.has);
      const text = target && T.has(target) ? T.read(target) : null;
      if (text === null) continue;
      if (target.endsWith(".json")) {
        lits.push(...(text.match(/"(?:[^"\\]|\\.)*"/g) ?? []).map((q) => q.slice(1, -1)));
        for (const b of bookIdsOfJson(text)) books.add(b);
        continue;
      }
      try {
        const imported = parseModule(text);
        lits.push(...literalsOf(imported));
        for (const b of bookIdsOf(imported)) books.add(b);
      } catch {
        /* a data file that does not parse names nothing */
      }
    }
    return { lits, books };
  };
  /* An entry id is named by a literal of the transform; a book id by a literal standing where the row format puts a book, or by one naming an entry of that book the row served. */
  const servedSeen = new Map();
  const evidenced = (transform, gone, kinds) => {
    const t = cleanTransform(transform);
    if (!t) return false;
    if (!gone.book) return t.lits.some((l) => names(l, gone.id));
    if (t.books.has(gone.id)) return true;
    const k = `${gone.id}\u0000${kinds.join(",")}`;
    if (!servedSeen.has(k)) servedSeen.set(k, new Set(universe(gone.id, kinds)));
    const served = servedSeen.get(k);
    return t.lits.some((l) => [...l.matchAll(/[./]/g)].map((m) => l.slice(0, m.index)).concat(l).some((head) => served.has(head)));
  };

  /* The sources a base row served that its tip row (null: deleted) no longer lists, as `{id, book}`; a null or `"*"` base served every book. */
  const shedOf = (base, row) => {
    if (row !== null && JSON.stringify(row.sources) === JSON.stringify(base.sources)) return [];
    const was = base.sources === null ? new Map(allBooks().map((bk) => [bk, "*"])) : booksOf(base.sources);
    const now = row === null ? new Map() : booksOf(row.sources);
    const gone = [];
    if (now === null) return gone;
    for (const [bk, v] of was) {
      const n = now.get(bk);
      // A scene row shrinks by id only from an explicit list: `universe` reads `doc.entries`, and scene, zone and link rows live in `doc.scenes`, so a `"*"` or `null` base cannot be narrowed by scene id.
      if (n === undefined) {
        // A book that holds none of the row's kinds was never served: leaving it unnamed is not refused, and each such skip is printed.
        if (unserved(bk, base.kinds)) {
          if (!skipped.has(`${base.id}\u0000${bk}`)) {
            skipped.add(`${base.id}\u0000${bk}`);
            note(`  skip: ${base.id} drops book ${bk}, which holds none of the row's kinds (${base.kinds.join(", ")}); it was never served`);
          }
          continue;
        }
        gone.push({ id: bk, book: true });
      } else if (v === "*" && n !== "*") {
        for (const id of universe(bk, base.kinds)) if (!n.has(id)) gone.push({ id, book: false });
      } else if (v !== "*" && n !== "*") {
        for (const id of v) if (!n.has(id)) gone.push({ id, book: false });
      }
    }
    return gone;
  };

  /* The kinds a base row listed that its tip row (null: deleted) no longer lists; a deleted row's kinds go with it and are judged as its sources. */
  const kindsShed = (base, row) => (row === null ? [] : base.kinds.filter((k) => !row.kinds.includes(k)));
  /* A transform names a kind where it names an entry of that kind in a book the row served; naming the book alone leaves its other kinds unjudged. */
  const kindEvidenced = (transform, kind, base) => {
    const t = cleanTransform(transform);
    if (!t) return false;
    const served = base.sources === null || base.sources["*"] === "*" ? null : new Set(Object.keys(base.sources));
    for (const [id, e] of entries("from")) {
      if (e.kind !== kind || (served && !served.has(e.book))) continue;
      if (t.lits.some((l) => names(l, id))) return true;
    }
    return false;
  };

  /* Where each base row's code stands in the tip. */
  const pick = (s, name) => (name === "*" ? null : s.symbols.find((x) => x.name === name));
  /** The word a symbol is used by: a method's key, else its name. */
  const wordOf = (name) => name.slice(name.lastIndexOf("#") + 1);
  const words = new Map();
  const wordSet = (side, rel, sym) => {
    const k = `${side.name}:${rel}:${sym.name}`;
    if (!words.has(k)) words.set(k, new Set(wordsOf(streamOf(scan(side, rel).parsed, sym))));
    return words.get(k);
  };
  const changedModules = [...changed.keys()].filter((rel) => rel.endsWith(".mjs"));
  const baseScan = (rel) => (F.has(baseOf(rel)) ? scan(F, baseOf(rel)) : null);
  /* The symbols a changed module of the tip gained: absent, by name, from what the module was. */
  const gained = changedModules.flatMap((rel) => {
    const after = scan(T, rel);
    const was = baseScan(rel);
    return (after?.symbols ?? []).filter((x) => x.name !== "<module>" && !was?.symbols.some((y) => y.name === x.name)).map((sym) => ({ rel, sym, scan: after }));
  });
  /* The words a changed module's symbols took up in place of `name`'s: each symbol that used it before the change and does not after gives the words it gained. */
  const tookOver = (name) => {
    const word = wordOf(name);
    const out = new Set();
    for (const rel of changedModules) {
      const after = scan(T, rel);
      const was = baseScan(rel);
      if (!after || !was) continue;
      for (const y of was.symbols) {
        if (y.name === name || !wordSet(F, baseOf(rel), y).has(word)) continue;
        const z = after.symbols.find((x) => x.name === y.name);
        if (!z) continue;
        const now = wordSet(T, rel, z);
        if (now.has(word)) continue;
        const old = wordSet(F, baseOf(rel), y);
        for (const w of now) if (!old.has(w)) out.add(w);
      }
    }
    return out;
  };
  /**
   * A base row's code in the tip: its symbol where it stands, else the
   * symbols of its kind a changed module gained that hold half its words in
   * order or took over a use of its name (renamed, moved, or split), each part
   * `{rel, sym, scan}`. Null where the change deleted it; undefined where it is
   * not judged.
   */
  const follow = (base) => {
    const before = scan(F, base.path);
    if (!before) return undefined;
    const b = pick(before, base.symbol);
    if (b === undefined) return undefined;
    const tipPath = tipOf(base.path);
    const after = deleted.has(base.path) ? null : scan(T, tipPath);
    const t = after ? pick(after, base.symbol) : undefined;
    if (t !== undefined) return { b, before, parts: [{ rel: tipPath, sym: t, scan: after }] };
    if (b === null) return null;
    const was = streamOf(before.parsed, b);
    const took = tookOver(base.symbol);
    const parts = gained.filter((g) => g.sym.what === b.what && (took.has(wordOf(g.sym.name)) || kept(was, streamOf(g.scan.parsed, g.sym)) >= CARRIED));
    return parts.length ? { b, before, parts } : null;
  };
  const followed = new Map();
  for (const base of /** @type {Listing[]} */ (from.rows)) {
    const tipPath = tipOf(base.path);
    const tipRow = toIdx.get(tipPath)?.get(base.symbol);
    // A kept row that shed sources is judged though its module is untouched.
    const narrowed = tipRow && ((!unaudited(base) && shedOf(base, tipRow).length > 0) || kindsShed(base, tipRow).length > 0);
    if (changed.has(tipPath) || deleted.has(base.path) || !tipRow || narrowed) followed.set(base.id, follow(base));
  }
  /* A row that went with its code: the base row of its id, whose symbol left its place for exactly the one this row names. */
  const travelled = (row) => {
    const base = from.rows.find((r) => r.id === row.id);
    const at = base && followed.get(base.id);
    if (!at || at.parts.length !== 1) return null;
    const [{ rel, sym }] = at.parts;
    return rel === row.path && sym?.name === row.symbol && (rel !== tipOf(base.path) || sym.name !== base.symbol) ? base : null;
  };

  /** @type {(row: Listing) => boolean} Whether a new row is a word row for code that stood before the change, in a file the change leaves alone. */
  const standsUnlisted = (row) => {
    if (!isWordRow(row) || changed.has(row.path) || isAdapter(row.path)) return false;
    const was = /** @type {ReturnType<typeof scanFile>|null} */ (scan(F, row.path));
    const sym = was?.symbols.find((x) => x.name === row.symbol);
    if (!was || !sym) return false;
    const ok = excusedLines(was.parsed.comments).lines;
    return wordReadsIn(was, sym).some((r) => !ok.has(r.line));
  };

  /* grow: rows */
  for (const row of /** @type {Listing[]} */ (toRows)) {
    const base = /** @type {Listing|null|undefined} */ (fromIdx.get(baseOf(row.path))?.get(row.symbol) ?? travelled(row));
    if (!base) {
      if (standsUnlisted(row)) {
        note(`  listed: ${row.id} ${row.path} ${row.symbol} read a text by its words before this change; its file is untouched`);
        continue;
      }
      problems.push(`grow: ${row.id} ${row.path} ${row.symbol} is a new row; the ratchet only shrinks. New work is built on a staging-record transform, with no row`);
      continue;
    }
    for (const [key, n] of Object.entries(row.sourceReads)) if (n > (base.sourceReads[key] ?? 0)) problems.push(`grow: ${row.id} ${row.path} ${row.symbol} raises ${key} to ${n} from ${base.sourceReads[key] ?? 0}`);
    if (!changed.has(row.path) && baseOf(row.path) === base.path && onlyRelisted(base, row, booksOfKinds(entries("from")))) {
      const more = Object.keys(row.sources ?? {}).filter((book) => !(book in (base.sources ?? {})));
      if (more.length) note(`  relisted: ${row.id} adds ${more.join(", ")}, which printed its kinds before this change; its code is untouched`);
      continue;
    }
    const was = booksOf(base.sources);
    const now = booksOf(row.sources);
    const wide = (() => {
      if (was === null) return false;
      if (now === null) return true;
      for (const [b, v] of now) {
        const w = was.get(b);
        if (w === undefined) return true;
        if (w === "*") continue;
        if (v === "*" || [...v].some((id) => !w.has(id))) return true;
      }
      return false;
    })();
    if (wide) problems.push(`grow: ${row.id} ${row.path} ${row.symbol} widens its sources`);
    if (row.kinds.some((k) => !base.kinds.includes(k))) problems.push(`grow: ${row.id} ${row.path} ${row.symbol} widens its kinds`);
  }

  /* grow: new entries a row serves */
  if (changes.some((c) => /^cookbook\/[^/]+\.json$/.test(c.path))) {
    const before = entries("from");
    for (const [id, e] of entries("to")) {
      if (before.has(id)) continue;
      const serving = toRows.filter((r) => r.kinds.includes(e.kind));
      if (!serving.length) continue;
      if ([...changed.keys()].every((rel) => !cleanTransform(rel)?.lits.some((l) => l === id))) problems.push(`grow: new entry ${id} (${e.kind}, ${e.book}) goes through ${serving.length} listed reader(s) of its kind (${serving.slice(0, 4).map((r) => `${r.id} ${r.symbol}`).join(", ")}${serving.length > 4 ? ", ..." : ""}). Move it to a staging-record transform in this change that reads no source and names the id`);
    }
  }

  /* touch */
  /** Whether `now` is `was` with tokens removed and none added or reordered (the streams are NUL-joined tokens). */
  const onlyRemoves = (was, now) => {
    const old = was.split("\u0000");
    const next = now === "" ? [] : now.split("\u0000");
    let i = 0;
    for (const token of next) {
      while (i < old.length && old[i] !== token) i++;
      if (i === old.length) return false;
      i++;
    }
    return next.length < old.length;
  };
  /** Whether a module holds no row on either side: a reader's own module is never its transform. */
  const rowless = (rel) => !toIdx.has(rel) && !fromIdx.has(baseOf(rel));
  /** @type {(s: ReturnType<typeof scanFile>, rows: Iterable<{symbol: string}>|undefined, selves: (string|undefined)[]) => [number, number][]} */
  const skipOf = (s, rows, selves) => [...(rows ?? [])].filter((r) => !selves.includes(r.symbol) && r.symbol !== "*").flatMap((r) => s.symbols.filter((x) => x.name === r.symbol).flatMap((x) => x.ranges));
  const within = (ranges, inner) => (ranges === null ? true : inner.every(([x, y]) => ranges.some(([a, z]) => x >= a && y <= z)));
  /* The reads one symbol makes on one side, scanned with it the only listed symbol so a read in a nested function counts for it; `*` is the whole file. */
  const readsIn = (side, rel, name) => {
    const text = side.read(rel);
    if (text === null) return 0;
    const s = scanFile(text, rel, side.has, new Set([name]), isWatched(rel));
    return s.reads.filter((r) => name === "*" || r.symbol === name).reduce((n, r) => n + r.n, 0);
  };
  /**
   * The word patterns of some ranges of a module, less the ranges of other listed symbols and the excused lines.
   * @param {{parsed: ReturnType<typeof parseModule>}} s
   * @param {Listed|null} sym
   * @param {[number, number][]} skip
   * @returns {string[]}
   */
  const patternsIn = (s, sym, skip) => {
    const ok = excusedLines(s.parsed.comments).lines;
    return wordReadsIn(s, sym).filter((r) => !holdsAt(skip, r.offset) && !ok.has(r.line)).map((r) => r.key);
  };
  /**
   * The word patterns a base row's code held that its code in the tip still holds; one in an adapter reads a source where it may.
   * @param {{parsed: ReturnType<typeof parseModule>}} before
   * @param {Listed|null} b
   * @param {[number, number][]} skip
   * @param {{rel: string, scan: ReturnType<typeof scanFile>, sym: Listed|null}[]} parts
   */
  const patternsStanding = (before, b, skip, parts) => {
    const now = new Set(parts.filter((p) => !isAdapter(p.rel)).flatMap((p) => patternsIn(p.scan, p.sym, skipOf(p.scan, [...(toIdx.get(p.rel)?.values() ?? [])], [p.sym?.name]))));
    return [...new Set(patternsIn(before, b, skip))].filter((k) => now.has(k));
  };
  for (const base of /** @type {Listing[]} */ (from.rows)) {
    const at = followed.get(base.id);
    if (!at) continue;
    const { b, before, parts } = /** @type {{b: Listed|null, before: ReturnType<typeof scanFile>, parts: {rel: string, scan: ReturnType<typeof scanFile>, sym: Listed|null}[]}} */ (at);
    const tipPath = tipOf(base.path);
    const single = parts.length === 1 ? parts[0] : null;
    const moved = parts.some((p) => p.rel !== tipPath || (p.sym !== null && p.sym.name !== base.symbol));
    const goneTo = moved ? ` as ${parts.map((p) => `${p.rel} ${p.sym.name}`).join(", ")}` : "";
    const travelling = single && toIdx.get(single.rel)?.get(single.sym?.name);
    const row = /** @type {Listing|null} */ (toIdx.get(tipPath)?.get(base.symbol) ?? (travelling?.id === base.id ? travelling : null));
    const baseSkip = skipOf(before, [...(fromIdx.get(base.path)?.values() ?? [])], [base.symbol]).filter((r) => within(b ? b.ranges : null, [r]));
    let wasStream = streamOf(before.parsed, b, baseSkip);
    const nowStream = parts.map((p) => streamOf(p.scan.parsed, p.sym, skipOf(p.scan, [...(toIdx.get(p.rel)?.values() ?? [])], [base.symbol, p.sym?.name]).filter((r) => within(p.sym ? p.sym.ranges : null, [r])))).join("\u0000");
    // A new name alone changes nothing: the old one's uses read as the new one's.
    if (single?.sym && single.sym.name !== base.symbol) wasStream = wasStream.split("\u0000").map((w) => (w === wordOf(base.symbol) ? wordOf(single.sym.name) : w)).join("\u0000");
    const same = wasStream === nowStream || onlyRemoves(wasStream, nowStream);
    // The audit that fills in a row's `sources` is not a narrowing: a null or `"*"` base is judged on changed code only.
    const removed = unaudited(base) && same && row !== null ? [] : shedOf(base, row);
    const kindsOut = kindsShed(base, row);
    if (row !== null && same && !removed.length && !kindsOut.length) continue;
    const label = `${base.id} ${tipPath} ${base.symbol}`;
    const held = `its row holds ${sum(base.sourceReads)} read(s) and serves ${base.sources === null ? "sources not yet audited" : Object.keys(base.sources).join(", ") || "none"} (${base.note})`;
    if (isWordRow(base) && (row === null || isWordRow(row))) {
      const left = [...new Set(parts.filter((p) => !isAdapter(p.rel)).flatMap((p) => wordReadsIn(p.scan, p.sym).map((r) => r.key)))];
      if (left.length) problems.push(`touch: ${label} ${row === null ? "left the ratchet" : "changed"} while its code${goneTo} still reads a text by its words (${left.join(", ")}). Read it by position or shape, or by a key the staging record holds, and delete the row (${base.note})`);
      continue;
    }
    // A row still in the tip is judged on the transform it names; the base's names one only for a row deleted in this change.
    const transform = (row === null ? base.transform : row.transform) ?? null;
    // Code moved into a module that holds no row is judged as that module's: a clean transform naming the sources is the migration itself.
    const homes = [...new Set(parts.map((p) => p.rel))].filter((rel) => rel !== tipPath && rowless(rel));
    // A deleted row names no transform of its own, and an emptied one cannot stay to name it (`stale`), so any rowless transform in the change may carry its sources.
    const pool = row === null ? [transform, ...homes, ...changedModules.filter((rel) => rowless(rel) && (writtenWith === null || writtenWith(base.id).has(rel)))] : [transform, ...homes];
    const loose = removed.filter((gone) => pool.every((rel) => !evidenced(rel, gone, base.kinds))).map((gone) => gone.id);
    if (row === null) {
      // A source row whose code reads nothing on either side, by the classifier this run holds, leaves with nothing to name where no source left it: it counted reads (miscounted), or was never audited (sources null or only `{"*": "*"}`) and so held a row for nothing but its reads (finished). An audited row at no reads holds one for its parser, and a row that also reads records keeps them listed.
      const misread = base.reads === "source" && (sum(base.sourceReads) > 0 || unaudited(base)) && readsIn(F, base.path, base.symbol) === 0 && parts.every((p) => readsIn(T, p.rel, p.sym?.name ?? "*") === 0);
      // A row leaves only with its code, or with its sources taken over: its code standing anywhere in the tip keeps them listed.
      if (loose.length && !misread) problems.push(`touch: ${label} left the ratchet while its code stands${goneTo}, and ${loose.length} source(s) left without a transform in this change that names them (${loose.slice(0, 5).join(", ")}${loose.length > 5 ? ", ..." : ""}). Keep the row, moving it with its code under its id, or take them off through a transform the row names. ${held}`);
      else if (!misread) {
        const standing = patternsStanding(before, b, baseSkip, parts);
        if (standing.length) problems.push(`touch: ${label} left the ratchet while ${standing.length} word pattern(s) of its code stand${goneTo} (${standing.join(", ")}). The row leaves once its records are read by position and the patterns are gone. ${held}`);
      }
      continue;
    }
    const readsDown = sum(row.sourceReads) < sum(base.sourceReads);
    // A kind leaves a row with changed code that reads fewer sources, or with a transform in the change that names it.
    const looseKinds = kindsOut.filter((k) => !(wasStream !== nowStream && readsDown) && pool.every((rel) => !kindEvidenced(rel, k, base)));
    if (looseKinds.length) problems.push(`touch: ${label} dropped kind(s) ${looseKinds.join(", ")} from its row, and its code does not read fewer sources in this change nor does a transform in it name an entry of ${looseKinds.length > 1 ? "them" : "that kind"}; take the kind off through the transform the row names, or let the symbol's read of it go. ${held}`);
    if (loose.length && same) {
      problems.push(`touch: ${label} narrowed its sources with no code added, and ${loose.length} source(s) left without a transform in this change that names them (${loose.slice(0, 5).join(", ")}${loose.length > 5 ? ", ..." : ""}); name \`transform\` in the row. ${held}`);
    } else if (loose.length) {
      problems.push(`touch: ${label} changed${goneTo} and ${loose.length} source(s) left its row without a transform in this change that names them (${loose.slice(0, 5).join(", ")}${loose.length > 5 ? ", ..." : ""}); name \`transform\` in the row. ${held}`);
    } else if (!same && !readsDown && !removed.length) {
      problems.push(`touch: ${label} changed${goneTo} and its row did not shrink. A change to a listed symbol carries its row's whole migration (importer DECISIONS 2026-12-11): move every book and entry the row serves to a staging-record transform and take them off the row. ${held}`);
    }
  }

  /* parse */
  const held = new Set([...fromIdx.keys(), ...toIdx.keys()].map((p) => tipOf(p)));
  for (const [rel, ch] of changed) {
    if (!rel.startsWith("scripts/importer/") || !rel.endsWith(".mjs")) continue;
    if (ch.status !== "A" && !held.has(rel) && isAdapter(rel)) continue;
    const after = scan(T, rel);
    if (!after) continue;
    const before = ch.status === "A" ? null : scan(F, ch.old ?? rel);
    const count = (s) => {
      const m = new Map();
      for (const r of s ? regexesOf(s.parsed) : []) m.set(r.key, (m.get(r.key) ?? 0) + 1);
      return m;
    };
    const was = count(before);
    const tipRegexes = regexesOf(after.parsed);
    const seen = new Map();
    const ok = excusedLines(after.parsed.comments);
    if (ok.bare) problems.push(`parse: ${rel} holds a \`ratchet-ok\` comment with no reason`);
    const star = toIdx.get(rel)?.has("*");
    const listed = new Set(toIdx.get(rel)?.keys());
    const now = count(after);
    for (const r of tipRegexes) {
      const extra = (now.get(r.key) ?? 0) - (was.get(r.key) ?? 0);
      const nth = (seen.get(r.key) ?? 0) + 1;
      seen.set(r.key, nth);
      if (extra <= 0 || nth <= (now.get(r.key) ?? 0) - extra) continue;
      if (star || listed.has(symbolAt(after.symbols, r.offset, listed)?.name)) continue;
      if (ok.lines.has(r.line)) continue;
      problems.push(`parse: ${rel}:${r.line} reads a text by its words (${r.key.slice(0, 40)}) outside a listed symbol. A transform reads staged records and matches no words; if this one is mechanical, say why with \`// ratchet-ok: <reason>\``);
    }
  }
  return problems;
}

/* ------------------------------------------------------------------- git */

const git = (args, root = ROOT) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });

/**
 * The text a revision holds at a path, or null where it holds none.
 * @param {string} rev
 * @param {string} rel
 * @param {string} [root]
 * @returns {string|null}
 */
export function show(rev, rel, root = ROOT) {
  try {
    return git(["show", `${rev}:${rel}`], root);
  } catch {
    return null;
  }
}

/** One side of a diff: its rows, its files and a reader, all from git objects. */
function sideOf(rev, root = ROOT) {
  const files = new Set(git(["ls-tree", "-r", "--name-only", rev], root).split("\n").filter(Boolean));
  const text = show(rev, RATCHET_PATH, root);
  return { rows: text === null ? null : parseRows(text).rows, has: (p) => files.has(p), read: (p) => (files.has(p) ? show(rev, p, root) : null), files };
}

/**
 * A revision's ratchet lines by row id.
 * @param {string} rev
 * @param {string} root
 * @returns {Map<string, string>}
 */
const rowLines = (rev, root) => new Map((show(rev, RATCHET_PATH, root) ?? "").split("\n").filter(Boolean).map((l) => [/** @type {{id: string}} */ (JSON.parse(l)).id, l]));

/**
 * The modules a commit wrote, the ratchet file among them. A module it renamed is added under its new name to every set of `written` that holds the old one.
 * @param {string} sha
 * @param {string} root
 * @param {Map<string, Set<string>>} written
 * @returns {string[]}
 */
function pathsWritten(sha, root, written) {
  const out = /** @type {string} */ (git(["diff-tree", "-r", "-m", "--root", "--no-commit-id", "--name-status", "-M", "-z", sha, "--", "scripts", RATCHET_PATH], root)).split("\0").filter(Boolean).values();
  const paths = [];
  for (const status of out) {
    const first = String(out.next().value);
    const to = /^[CR]/u.test(status) ? String(out.next().value) : first;
    paths.push(to);
    if (to !== first) for (const set of written.values()) if (set.has(first)) set.add(to);
  }
  return paths;
}

/**
 * Over a range of commits, the modules written in the commits that changed a
 * ratchet row, by row id, under the names the tip knows them by. Null where the
 * range is one change: a tree, or a commit and its parent.
 *
 * @param {string} fromRev
 * @param {string} toRev
 * @param {string} root
 * @returns {((id: string) => Set<string>)|null}
 */
function rangeOf(fromRev, toRev, root) {
  /** @type {string[]} */
  let commits;
  try {
    commits = /** @type {string} */ (git(["rev-list", "--reverse", "--topo-order", `${fromRev}..${toRev}`], root)).split("\n").filter(Boolean);
  } catch {
    return null; // a tree id has no commits
  }
  if (commits.length < 2) return null;
  /** @type {Map<string, Set<string>>} */
  const written = new Map();
  for (const sha of commits) {
    const paths = pathsWritten(sha, root, written);
    if (!paths.includes(RATCHET_PATH)) continue;
    const now = rowLines(sha, root);
    for (const [id, line] of rowLines(`${sha}~1`, root)) if (now.get(id) !== line) written.set(id, new Set([...(written.get(id) ?? []), ...paths]));
  }
  return (id) => written.get(id) ?? new Set();
}

/**
 * The diff rules between two revisions of a repository.
 *
 * @param {string} fromRev
 * @param {string} toRev
 * @param {string} [root]
 * @param {{from?: object[], to?: object[]}} [rows] rows to use in place of the ones the revisions hold, for a range that predates the file
 * @returns {string[]}
 */
export function diffBetween(fromRev, toRev, root = ROOT, rows = {}) {
  const from = sideOf(fromRev, root);
  if (rows.from) from.rows = rows.from;
  if (!from.rows) return [];
  const to = sideOf(toRev, root);
  if (rows.to) to.rows = rows.to;
  const out = git(["diff", "--name-status", "-M", "-z", fromRev, toRev, "--", "scripts", "cookbook", "register", RATCHET_PATH], root).split("\0").filter(Boolean);
  const changes = [];
  for (let i = 0; i < out.length;) {
    const status = out[i][0];
    if (status === "R" || status === "C") {
      changes.push({ status: "R", path: out[i + 2], old: out[i + 1] });
      i += 3;
    } else {
      changes.push({ status, path: out[i + 1], old: null });
      i += 2;
    }
  }
  const entryCache = {};
  const entries = (side) => {
    if (!entryCache[side]) {
      const s = side === "from" ? from : to;
      entryCache[side] = entriesOf(s.files, s.read);
    }
    return entryCache[side];
  };
  return diffProblems({ changes, from, to, entries, writtenWith: rows.from || rows.to ? null : rangeOf(fromRev, toRev, root) });
}

/** 64 MiB of git's list. */
const LIST_BUFFER = 67_108_864;

/**
 * The files git tracks or would take, as `/`-separated paths from `root`, so a
 * path this machine ignores is never read.
 *
 * @param {string} root
 * @returns {string[]}
 */
function listFiles(root) {
  const out = execFileSync("git", ["-C", root, "ls-files", "-co", "--exclude-standard", "-z"], { encoding: "utf8", maxBuffer: LIST_BUFFER });
  return out.split("\0").filter((f) => f && fs.existsSync(path.join(root, f))).sort();
}

/* ------------------------------------------------------------------- CLI */
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const diff = argv.indexOf("--diff");
  let problems;
  if (diff !== -1) {
    const [fromRev, toRev] = [argv[diff + 1], argv[diff + 2]];
    if (!fromRev || !toRev) {
      console.error("check-ratchet: --diff takes <from> <to>");
      process.exit(2);
    }
    const at = argv.indexOf("--skip");
    const skip = at !== -1 ? String(argv[at + 1] ?? "").split(",").filter(Boolean) : [];
    const unknown = skip.filter((r) => !DIFF_RULES.includes(r));
    if (at !== -1 && (!skip.length || unknown.length)) {
      console.error(`check-ratchet: --skip takes some of ${DIFF_RULES.join(", ")}${unknown.length ? `, not ${unknown.join(", ")}` : ""}`);
      process.exit(2);
    }
    problems = diffBetween(fromRev, toRev).filter((p) => !skip.includes(p.split(":", 1)[0]));
  } else {
    const text = fs.existsSync(path.join(ROOT, RATCHET_PATH)) ? fs.readFileSync(path.join(ROOT, RATCHET_PATH), "utf8") : null;
    if (text === null) {
      console.error(`check-ratchet: cannot read ${RATCHET_PATH}`);
      process.exit(1);
    }
    const { rows, problems: bad } = parseRows(text);
    const files = listFiles(ROOT);
    const tree = { files, read: (p) => (fs.existsSync(path.join(ROOT, p)) ? fs.readFileSync(path.join(ROOT, p), "utf8") : null) };
    problems = [...bad, ...stateProblems(rows, tree)];
    if (!problems.length) console.log(`  ok: the ratchet holds — ${rows.length} row(s), ${rows.reduce((n, r) => n + sum(r.sourceReads), 0)} read(s) listed`);
  }
  if (problems.length) {
    for (const p of problems) console.error(`  FAIL: ${p}`);
    console.error(`\ncheck-ratchet: ${problems.length} problem(s)`);
    process.exit(1);
  }
  if (diff !== -1) console.log("  ok: the change leaves the ratchet shrinking");
}
