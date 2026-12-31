/**
 * What the importer ratchet reads out of a JavaScript module: its symbols, the
 * source reads each one makes, and the regular expressions it holds. Shared by
 * `check-ratchet.mjs` and the edit hook `.claude/hooks/ratchet-row.mjs`, so
 * both name a symbol and count a read the same way.
 *
 * A file is classed by what it reads, never by what it is called. A source
 * adapter is a module that opens a source (a book's text or hosted copy, a data
 * pack) through its extraction map; `ADAPTERS` lists them. A read is a use, in
 * any other file, of a binding an adapter exports: `READS` names the modules
 * whose exports read, `PURE` the exports that only fold, hash or label, and a
 * new export of a listed module is a read until `PURE` says otherwise. The
 * seat's open-book map, `.sessionDocs`, is a read too, except a `.sessionDocs.has(…)` presence test, which reads none of the book.
 * A transform is any other file with no read.
 *
 * A symbol is a top-level declaration (`name`), a class method (`Class#name`,
 * a private one `Class##name`), or the statements at module scope
 * (`<module>`). A symbol nested in another is the outer one's. `*` in a row
 * names the whole file. Its token stream leaves out comments and whitespace, so
 * a comment-only edit is no touch.
 *
 * The parser is Node's bundled acorn, which needs `--expose-internals`.
 */
import { createRequire } from "node:module";
import path from "node:path";

let acorn;
try {
  acorn = createRequire(import.meta.url)("internal/deps/acorn/acorn/dist/acorn");
} catch (error) {
  console.error(`ratchet-symbols: cannot reach Node's bundled acorn — ${String(error?.message ?? error).split("\n", 1)[0]}`);
  console.error("ratchet-symbols: run with --expose-internals; this gate does not skip.");
  process.exit(2);
}

/** The importer's own directory; a read binding is a tap module's export. */
const IMPORTER = "scripts/importer/";

/**
 * The source adapters: files that open a source, exempt from the `read` rule.
 * Under `scripts/importer/`, the modules that read a book through its
 * extraction map or hold the map, `books.mjs`, `books/**`, the training
 * reader, `arb/extract.mjs` and `pd/extract.mjs`, which read a hosted post
 * through its map, `arb/press.mjs` and `pd/press.mjs`, which run those reads,
 * `region-press.mjs`, which reads a
 * region's maps, zones, place rows and market rows from the seat's open book,
 * `ability-press.mjs`, which reads the abilities from the seat's open book,
 * and `entry-press.mjs`, which
 * reads one cookbook entry from the seat's open book into staging records, and
 * `grid-press.mjs`, which finds a printed grid in the seat's open book by its
 * columns and returns its rows as staging records, and `table-press.mjs`,
 * which reads the rules tables through their extractions into staging records,
 * and `open-books.mjs`, which opens, holds and releases the seat's books.
 * `scripts/lib/pdf.mjs`, which opens a PDF for the importer and the character sheet.
 * Anything under `vendor/pdfjs/` is one too.
 */
export const ADAPTERS = /^(scripts\/importer\/(extract|arb\/extract|arb\/press|pd\/extract|pd\/press|region-press|ability-press|entry-press|grid-press|table-press|open-books|executor|table-extract|prose-rows|printed-name|parsed-book|picture-reads|picture-text|ocr|book-handle|book-match|book-text|book-save|books|wall-trace|training-terms|table-extractions[^/]*)\.mjs|scripts\/importer\/books\/.+|scripts\/lib\/pdf\.mjs|vendor\/pdfjs\/.+)$/;

/** Files whose reads are never counted: the form reader and the tooling. */
const EXEMPT = /^(scripts\/character-sheet\/pdf\/|tools\/|vendor\/)/;

/**
 * The tap modules, as paths under `scripts/importer/`, whose exports read a
 * source. `"*"` is every export that `PURE` does not name; a list names exports.
 */
export const READS = Object.freeze({
  "extract.mjs": "*",
  "executor.mjs": "*",
  "table-extract.mjs": "*",
  "prose-rows.mjs": "*",
  "picture-reads.mjs": "*",
  "picture-text.mjs": "*",
  "ocr.mjs": "*",
  "wall-trace.mjs": "*",
  "../lib/pdf.mjs": "*",
  "book-handle.mjs": "*",
  "parsed-book.mjs": "*",
  "book-save.mjs": "*",
  "book-match.mjs": "*",
  "book-text.mjs": "*",
  "table-extractions.mjs": "*",
  "table-extractions-magic-items.mjs": "*",
  "table-extractions-treasure.mjs": "*",
  "arb/extract.mjs": ["extractPost", "readSection"],
  "arb/body.mjs": ["normaliseBody", "findSection", "findBoldSection"],
  "pd/extract.mjs": ["extractCreatures", "readSpans"],
});

/**
 * Exports of a tap module that only fold, hash, label or hold a constant: a
 * use of one is no read of a source. A name listed here is pure in every tap
 * module that exports it.
 */
export const PURE = new Set([
  // helpers that act on text already read
  "convertName", "joinContinuation", "isPixelMiss", "stemNw", "frequencyTextOf", "slugLabel", "hash36",
  "printKey", "printedNameOf", "titleCaseHeading", "escapeText", "pictureBlob", "cropBox", "spoilsIn",
  "wirePdfjs", "holdingLive",
  // a picked file paired with a book by its name, its size and the registry's title pattern
  "matchFilesToBooks",
  // a loaded cookbook folded into the pages its `ocr` instructions name, with each page's extraction
  "ocrPictureExtractions",
  // which books an extraction names: opens no book
  "EXTRACTION_BOOKS",
  // constants and state vocabulary of a tap module
  "CLAUSE_FIELDS", "LOCATABLE_FIELDS", "FREQ", "IDLE_MS", "PARSE_STAMP", "TEXT_STATES", "WALL_MODES",
  "WALL_TRACE_VERSION", "KIND", "BOX_PAD", "SCALE",
  // lint and wording over a register's own data
  "wallsProblems", "wallsWarnings", "refusalKind", "rowActions", "tally", "textState", "frequencyFieldsOf",
]);

/** The member name a seat's open-book map is read through. */
const SESSION_MEMBER = "sessionDocs";

/** Whether a repository path is a source adapter. */
export const isAdapter = (rel) => ADAPTERS.test(rel);

/** Whether a repository path is a file the read rule watches: runtime code outside the adapters. */
export const isWatched = (rel) => rel.startsWith("scripts/") && rel.endsWith(".mjs") && !EXEMPT.test(rel) && !ADAPTERS.test(rel);

/** A cheap text test: whether a file could name a tap module or `.sessionDocs`. */
const MAYBE_READS = new RegExp(`(${Object.keys(READS).map((n) => path.posix.basename(n).replaceAll(".", "\\.")).join("|")})|${SESSION_MEMBER}`);
export const mayRead = (source) => MAYBE_READS.test(source);

/**
 * Parses a module with its tokens and comments kept.
 *
 * @param {string} source
 * @returns {{ast: object, tokens: {start: number, end: number}[], comments: {text: string, start: number, end: number, line: number, last: number, trailing: boolean}[], source: string}}
 */
export function parseModule(source) {
  const tokens = [];
  const comments = [];
  const ast = acorn.parse(source, {
    ecmaVersion: "latest",
    sourceType: "module",
    locations: true,
    allowHashBang: true,
    allowAwaitOutsideFunction: true,
    // The end-of-file token is empty and sits at the source's length, inside the range of a symbol that ends the file, so it is not kept.
    onToken: (t) => t.type.label !== "eof" && tokens.push({ start: t.start, end: t.end }),
    onComment: (block, text, start, end, from, to) =>
      comments.push({
        text: block ? text.replaceAll(/^[ \t]*\*+ ?/gm, "") : text,
        start,
        end,
        line: from.line,
        last: to.line,
        trailing: source.slice(source.lastIndexOf("\n", start - 1) + 1, start).trim() !== "",
      }),
  });
  return { ast, tokens, comments, source };
}

const fnInit = (init) => init && (init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression");

/** The names a binding pattern declares. */
function namesOf(pattern, out = []) {
  if (!pattern) return out;
  switch (pattern.type) {
    case "Identifier": out.push(pattern.name); break;
    case "ObjectPattern": for (const p of pattern.properties) namesOf(p.type === "RestElement" ? p.argument : p.value, out); break;
    case "ArrayPattern": for (const e of pattern.elements) namesOf(e, out); break;
    case "AssignmentPattern": namesOf(pattern.left, out); break;
    case "RestElement": namesOf(pattern.argument, out); break;
  }
  return out;
}

/**
 * The symbols of a parsed module, each with the source ranges it covers.
 * Statement-level code that declares nothing, and a re-export, is `<module>`;
 * imports and bare `export {}` lists belong to no symbol.
 *
 * @param {ReturnType<typeof parseModule>} parsed
 * @returns {{name: string, what: string, ranges: [number, number][]}[]}
 */
export function symbolsOf({ ast }) {
  const out = [];
  const moduleRanges = [];
  const push = (name, what, start, end) => out.push({ name, what, ranges: [[start, end]] });
  for (const top of ast.body) {
    const d = top.type === "ExportNamedDeclaration" || top.type === "ExportDefaultDeclaration" ? (top.declaration ?? null) : top;
    if (top.type === "ExportAllDeclaration" || (top.type === "ExportNamedDeclaration" && !top.declaration && top.source)) {
      moduleRanges.push([top.start, top.end]);
      continue;
    }
    if (top.type === "ImportDeclaration" || (top.type === "ExportNamedDeclaration" && !top.declaration)) continue;
    if (!d) continue;
    if (d.type === "FunctionDeclaration") push(d.id?.name ?? "default", "function", top.start, top.end);
    else if (d.type === "ClassDeclaration" || d.type === "ClassExpression") {
      const cls = d.id?.name ?? "default";
      push(cls, "class", top.start, top.end);
      for (const m of d.body.body) {
        if (m.type === "StaticBlock" || !m.key) continue;
        const key = m.key.type === "PrivateIdentifier" ? `#${m.key.name}` : (m.key.name ?? String(m.key.value));
        push(`${cls}#${key}`, "method", m.start, m.end);
      }
    } else if (d.type === "VariableDeclaration") {
      for (const v of d.declarations) {
        const names = namesOf(v.id);
        const what = fnInit(v.init) ? "function" : "table";
        const [s, e] = d.declarations.length === 1 ? [top.start, top.end] : [v.start, v.end];
        for (const n of names) push(n, what, s, e);
      }
    } else if (d.type === "ExportDefaultDeclaration" || top.type === "ExportDefaultDeclaration") push("default", "table", top.start, top.end);
    else moduleRanges.push([top.start, top.end]);
  }
  if (moduleRanges.length) out.push({ name: "<module>", what: "function", ranges: moduleRanges });
  return out;
}

/**
 * The symbol an offset belongs to: the innermost of those that cover it (a
 * method over its class). With `listed`, a symbol a row names wins over an
 * unlisted one that sits inside it.
 */
export function symbolAt(symbols, offset, listed = null) {
  const covering = [];
  for (const s of symbols) {
    let width = null;
    for (const [a, b] of s.ranges) if (offset >= a && offset < b) width = b - a;
    if (width !== null) covering.push({ sym: s, width });
  }
  const pool = listed && covering.some((c) => listed.has(c.sym.name)) ? covering.filter((c) => listed.has(c.sym.name)) : covering;
  pool.sort((x, y) => x.width - y.width);
  return pool[0]?.sym ?? null;
}

/**
 * The tokens of one symbol as one string, the ranges of `skip` left out. A row
 * for `*` is the whole file.
 *
 * @param {ReturnType<typeof parseModule>} parsed
 * @param {{ranges: [number, number][]}|null} symbol null is the whole file
 * @param {[number, number][]} skip ranges of nested listed symbols
 * @returns {string}
 */
export function streamOf(parsed, symbol, skip = []) {
  const ranges = symbol ? symbol.ranges : [[0, parsed.source.length]];
  const parts = [];
  for (const t of parsed.tokens) {
    if (ranges.every(([a, b]) => !(t.start >= a && t.end <= b))) continue;
    if (skip.some(([a, b]) => t.start >= a && t.end <= b)) continue;
    parts.push(parsed.source.slice(t.start, t.end));
  }
  return parts.join("\u0000");
}

/** The text a string literal or an interpolation-free template holds, else null. */
export function staticText(node) {
  if (node?.type === "Literal" && typeof node.value === "string") return node.value;
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0) return node.quasis[0].value.cooked ?? node.quasis[0].value.raw;
  return null;
}

/** Walks every node under `root`, calling `fn(node, parent)`. */
export function walk(root, fn, parent = null) {
  if (!root || typeof root.type !== "string") return;
  fn(root, parent);
  for (const key of Object.keys(root)) {
    if (key === "loc") continue;
    const child = root[key];
    if (Array.isArray(child)) for (const c of child) walk(c, fn, root);
    else if (child && typeof child === "object") walk(child, fn, root);
  }
}

/** Where a relative specifier lands, as a repository path (`.mjs` supplied where a file answers to it). */
export function resolveSpec(from, spec, has) {
  if (typeof spec !== "string" || !spec.startsWith(".")) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  return [base, `${base}.mjs`, `${base}/index.mjs`].find((c) => has(c)) ?? base;
}

/**
 * A tap module's path as `READS` names it, from `scripts/importer/`.
 * @param {unknown} tap
 */
const tapName = (tap) => path.posix.relative(IMPORTER, String(tap));

/** A read binding's key in a row: the tap's name, `#`, the export. */
const keyOfBinding = (tap, name) => `${tapName(tap)}#${name}`;

/** Whether an export of a tap module reads: listed by `READS` and not `PURE`. */
function reads(tap, name) {
  const rule = READS[tapName(tap)];
  if (!rule || PURE.has(name)) return false;
  return rule === "*" || rule.includes(name);
}

/**
 * Every source read a file makes, each at the symbol it sits in: a use of a
 * read binding a tap module exports (static or namespace import, re-export, a
 * literal `import()`) and `.sessionDocs` other than a `.has` callee.
 *
 * @param {ReturnType<typeof parseModule>} parsed
 * @param {string} rel repository path of the file
 * @param {(p: string) => boolean} has whether a repository path is a file
 * @param {ReturnType<typeof symbolsOf>} symbols
 * @param {Set<string>|null} [listed] symbol names a row names
 * @returns {{symbol: string, key: string, n: number}[]}
 */
export function readsOf(parsed, rel, has, symbols, listed = null) {
  const found = new Map();
  const at = (offset, key) => {
    const symbol = symbolAt(symbols, offset, listed)?.name ?? "<module>";
    const k = `${symbol}\u0000${key}`;
    found.set(k, (found.get(k) ?? 0) + 1);
  };
  const tapOf = (spec) => {
    const target = resolveSpec(rel, spec, has);
    return target && READS[tapName(target)] ? target : null;
  };
  const bound = new Map();
  const spaces = new Map();
  for (const n of parsed.ast.body) {
    if (n.type === "ImportDeclaration") {
      const tap = tapOf(n.source.value);
      if (!tap) continue;
      for (const s of n.specifiers) {
        if (s.type === "ImportNamespaceSpecifier") spaces.set(s.local.name, tap);
        else {
          const name = s.type === "ImportDefaultSpecifier" ? "default" : s.imported.name;
          if (reads(tap, name)) bound.set(s.local.name, keyOfBinding(tap, name));
        }
      }
    } else if ((n.type === "ExportNamedDeclaration" && n.source) || n.type === "ExportAllDeclaration") {
      const tap = tapOf(n.source.value);
      if (!tap) continue;
      if (n.type === "ExportAllDeclaration") at(n.start, keyOfBinding(tap, "*"));
      else for (const s of n.specifiers) if (reads(tap, s.local.name)) at(n.start, keyOfBinding(tap, s.local.name));
    }
  }
  // `.sessionDocs` asked only whether a book is open (`….sessionDocs.has(id)`) reads none of it.
  const presence = new Set();
  walk(parsed.ast, (node, parent) => {
    if (node.type === "ImportDeclaration" || node.type === "ExportAllDeclaration" || (node.type === "ExportNamedDeclaration" && node.source)) return;
    if (node.type === "CallExpression" && node.callee.type === "MemberExpression" && !node.callee.computed && node.callee.property.name === "has") {
      const held = node.callee.object;
      if (held.type === "MemberExpression" && !held.computed && held.property.name === SESSION_MEMBER) presence.add(held.property.start);
    }
    if (node.type === "ImportExpression") {
      const spec = staticText(node.source);
      const tap = spec && tapOf(spec);
      if (tap) at(node.start, keyOfBinding(tap, "*"));
      return;
    }
    if (node.type === "Identifier") {
      if (parent?.type === "ImportSpecifier" || parent?.type === "ImportDefaultSpecifier" || parent?.type === "ImportNamespaceSpecifier") return;
      if (parent?.type === "MemberExpression" && parent.property === node && !parent.computed) {
        if (node.name === SESSION_MEMBER && !presence.has(node.start)) at(node.start, SESSION_MEMBER);
        return;
      }
      if (parent?.type === "Property" && parent.key === node && !parent.computed && !parent.shorthand) return;
      if (bound.has(node.name)) at(node.start, bound.get(node.name));
      return;
    }
    if (node.type === "MemberExpression" && node.object.type === "Identifier" && spaces.has(node.object.name)) {
      const name = node.computed ? staticText(node.property) : node.property.name;
      const tap = spaces.get(node.object.name);
      if (name === null || reads(tap, name)) at(node.start, keyOfBinding(tap, name ?? "*"));
    }
  });
  return [...found].map(([k, n]) => {
    const [symbol, key] = k.split("\u0000", 2);
    return { symbol, key, n };
  });
}

/** Whether a pattern or literal carries a word: two letters in a row outside an escape and a character class. */
export const wordBearing = (text) => /[A-Z]{2,}/i.test(String(text).replaceAll(/\\./g, "").replaceAll(/\[[^\]]*\]/g, ""));

/** The string methods that find, cut or change a text by the literal they are given. */
const TEXT_CALLS = new Set(["split", "indexOf", "lastIndexOf", "includes", "startsWith", "endsWith", "search", "match", "matchAll", "replace", "replaceAll"]);

/** A name of the module's own, which no page prints: words glued by dots (`def.power.`, `system.hp`) or an extension (`.json`). */
const DOTTED_NAME = /^(?:[a-z][\w-]*(?:\.[a-z][\w-]*)+\.?|\.[a-z]\w*|def\.)$/iu;

/** What stands in a fixed text for a part only a run knows. */
const UNKNOWN = "…";

/** A syntax node, by the fields the readers of a fixed text use. */
/** @typedef {{type: string, start: number, end: number, loc: {start: {line: number}}, name?: string, value?: unknown, regex?: {pattern: string, flags: string}, kind?: string, computed?: boolean, quasi?: Node, quasis?: {value: {cooked?: string|null, raw: string}}[], expressions?: Node[], left?: Node, right?: Node, consequent?: Node, alternate?: Node, elements?: (Node|null)[], properties?: Node[], argument?: Node, arguments?: Node[], callee?: Node, object?: Node, property?: Node, params?: Node[], param?: Node|null, declarations?: Node[], id?: Node, init?: Node|null}} Node */

/** @typedef {(use: Node) => Node|null} Constants what a name holds where it stands, null where only a run knows */

/** @type {(target: Node|null|undefined) => string[]} The names a declaration or a parameter binds. */
function namesBound(target) {
  if (!target) return [];
  if (target.type === "Identifier") return [target.name ?? ""];
  if (target.type === "ObjectPattern") return (target.properties ?? []).flatMap((p) => namesBound(p.argument ?? /** @type {Node|undefined} */ (p.value)));
  if (target.type === "ArrayPattern") return (target.elements ?? []).flatMap(namesBound);
  return namesBound(target.left ?? target.argument);
}

/** The nodes a name declared inside them is in reach of. */
const SCOPE = /^(?:Program|BlockStatement|StaticBlock|SwitchStatement|CatchClause|For\w*Statement|\w*Function\w*)$/u;

/** @type {(node: Node) => Node[]} The nodes right under one. */
const under = (node) => Object.values(node).flat().filter((child) => typeof (/** @type {Node|null|undefined} */ (child)?.type) === "string");

/**
 * Finds, for a module, the first value of the `const` in reach of a name.
 * @param {Node} program
 * @returns {Constants}
 */
function constantsOf(program) {
  /** @type {Map<string, {from: number, to: number, value: Node|null}[]>} */
  const held = new Map();
  /** @type {(bound: Node|null|undefined, scope: Node, value?: Node|null) => void} */
  const hold = (bound, scope, value = null) => {
    for (const name of namesBound(bound)) held.set(name, [...(held.get(name) ?? []), { from: scope.start, to: scope.end, value }]);
  };
  /** @type {(node: Node, scope: Node) => void} */
  const visit = (node, scope) => {
    for (const d of node.declarations ?? []) hold(d.id, scope, node.kind === "const" && d.id?.type === "Identifier" ? d.init : null);
    for (const bound of [...(node.params ?? []), node.param]) hold(bound, node);
    const inner = SCOPE.test(node.type) ? node : scope;
    for (const child of under(node)) visit(child, inner);
  };
  visit(program, program);
  return (use) => (held.get(use.name ?? "") ?? []).filter((h) => h.from <= use.start && use.end <= h.to).toSorted((a, z) => z.from - a.from)[0]?.value ?? null;
}

/** @type {(node: Node|null|undefined) => boolean} Whether an expression is a call of `RegExp`, with `new` or without. */
const buildsPattern = (node) => (node?.type === "NewExpression" || node?.type === "CallExpression") && node.callee?.name === "RegExp";

/** @typedef {(node: Node|null|undefined) => string} Read */

/** @type {(node: Node, read: Read, raw?: boolean) => string} A template's own text and its parts', as written where `raw`. */
const templateText = ({ quasis = [], expressions = [] }, read, raw = false) =>
  quasis.map(({ value }, i) => (raw ? value.raw : value.cooked ?? value.raw) + (i < expressions.length ? read(expressions[i]) : "")).join("");

/** @type {(value: unknown) => string} */
const literalText = (value) => (typeof value === "string" || typeof value === "number" ? String(value) : UNKNOWN);

/** @type {(node: Node, read: Read) => string} What a call answers, where it joins a list, freezes a value or builds a pattern. */
function callText(node, read) {
  if (node.callee?.property?.name === "join") return read(node.callee.object);
  return buildsPattern(node) || node.callee?.property?.name === "freeze" ? read(node.arguments?.[0]) : UNKNOWN;
}

/** @type {Record<string, (node: Node, read: Read) => string>} The fixed text of each kind of expression that holds one. */
const TEXT_OF = {
  Literal: (node) => node.regex?.pattern ?? literalText(node.value),
  TemplateLiteral: (node, read) => templateText(node, read),
  TaggedTemplateExpression: (node, read) => (node.quasi ? templateText(node.quasi, read, true) : UNKNOWN),
  BinaryExpression: (node, read) => `${read(node.left)}${read(node.right)}`,
  LogicalExpression: (node, read) => `${read(node.left)}|${read(node.right)}`,
  ConditionalExpression: (node, read) => `${read(node.consequent)}|${read(node.alternate)}`,
  ArrayExpression: (node, read) => (node.elements ?? []).map(read).join("|"),
  SpreadElement: (node, read) => read(node.argument),
  NewExpression: (node, read) => read(node.arguments?.[0]),
  MemberExpression: (node, read) => (node.property?.name === "source" ? read(node.object) : UNKNOWN),
  CallExpression: callText,
};

/**
 * The fixed text of an expression, `UNKNOWN` for each part only a run knows: a
 * literal, a template (`String.raw` too), a sum, a choice, a joined list, a
 * pattern's `.source`, and a constant of the module that holds one of them.
 * @param {Node|null|undefined} node
 * @param {Constants} constants
 * @param {Node[]} [seen] the constants being read, so one that names itself ends
 * @returns {string}
 */
function fixedText(node, constants, seen = []) {
  if (node?.type === "Identifier") {
    const value = constants(node);
    return value === null || seen.includes(value) ? UNKNOWN : fixedText(value, constants, [...seen, value]);
  }
  return node ? TEXT_OF[node.type]?.(node, (part) => fixedText(part, constants, seen)) ?? UNKNOWN : UNKNOWN;
}

/** @type {(node: Node, constants: Constants) => string|null} The key of a method's read by a word, null where it makes none. */
function methodRead(node, constants) {
  const method = node.callee?.type === "MemberExpression" && !node.callee.computed ? node.callee.property?.name ?? "" : "";
  const given = node.arguments?.[0];
  if (!given || !TEXT_CALLS.has(method)) return null;
  // A pattern given to a method is named where it is written.
  const pattern = given.type === "Identifier" ? constants(given) : given;
  if (pattern?.regex || buildsPattern(pattern)) return null;
  const text = fixedText(given, constants);
  return wordBearing(text) && !DOTTED_NAME.test(text.replaceAll(UNKNOWN, "")) ? `${method}:${text}` : null;
}

/**
 * The places a file reads a text by its words: a `RegExp` literal, a `RegExp()`
 * whose fixed text (`fixedText`) carries a word, and a call of `TEXT_CALLS`
 * given one. A key is the pattern with its flags, or the method, a colon and
 * its text. A `DOTTED_NAME` given to a method is no word.
 *
 * It cannot tell a page's text from the module's own, so a test of an id or a
 * path is named too. A comparison (`===`), a set or a map lookup is not seen.
 *
 * @param {ReturnType<typeof parseModule>} parsed
 * @returns {{key: string, offset: number, line: number}[]}
 */
export function regexesOf(parsed) {
  /** @type {{key: string, offset: number, line: number}[]} */
  const out = [];
  const program = /** @type {Node} */ (parsed.ast);
  const constants = constantsOf(program);
  /** @type {(key: string, node: Node) => void} */
  const add = (key, node) => {
    out.push({ key, offset: node.start, line: node.loc.start.line });
  };
  walk(program, (/** @type {Node} */ node) => {
    if (node.regex) {
      if (wordBearing(node.regex.pattern)) add(`${node.regex.pattern}/${node.regex.flags}`, node);
    } else if (buildsPattern(node)) {
      const text = fixedText(node.arguments?.[0], constants);
      if (wordBearing(text)) add(`${text}/${fixedText(node.arguments?.[1], constants).replaceAll(UNKNOWN, "")}`, node);
    } else if (node.type === "CallExpression") {
      const key = methodRead(node, constants);
      if (key !== null) add(key, node.callee?.property ?? node);
    }
  });
  return out;
}

/**
 * The lines a `// ratchet-ok: <reason>` comment excuses, and whether one has no
 * reason. A comment after code excuses its own lines, one standing alone the
 * line below it too.
 */
export function excusedLines(comments) {
  const lines = new Set();
  let bare = false;
  for (const c of comments) {
    if (!/^\s*ratchet-ok\b/.test(c.text)) continue;
    if (!/^\s*ratchet-ok:\s*\S/.test(c.text.replaceAll(/\s*\n\s*/g, " "))) {
      bare = true;
      continue;
    }
    for (let n = c.line; n <= c.last + (c.trailing ? 0 : 1); n++) lines.add(n);
  }
  return { lines, bare };
}

/** The literal strings of a module (`names` checks one against an id). */
export function literalsOf(parsed) {
  const out = [];
  walk(parsed.ast, (node) => {
    if (node.type === "Literal" && typeof node.value === "string") out.push(node.value);
    else if (node.type === "TemplateElement") out.push(node.value.cooked ?? node.value.raw);
  });
  return out;
}

/** The key name of an object property, or null where it is computed. */
const keyName = (p) => (p.computed ? null : p.key.type === "Identifier" ? p.key.name : staticText(p.key));

/**
 * The strings a module holds where a book id stands in the row format: the key
 * of an object property (a map of books), the value of a `book` property, and
 * the initialiser of a `BOOK` declaration. A string anywhere else (a call
 * argument, a list element) is no book id even where it equals one.
 *
 * @param {ReturnType<typeof parseModule>} parsed
 * @returns {string[]}
 */
export function bookIdsOf(parsed) {
  const out = [];
  walk(parsed.ast, (node) => {
    if (node.type === "Property") {
      const key = keyName(node);
      if (key !== null) out.push(key);
      const value = key === "book" ? staticText(node.value) : null;
      if (value !== null) out.push(value);
    } else if (node.type === "VariableDeclarator" && node.id.type === "Identifier" && node.id.name === "BOOK") {
      const value = staticText(node.init);
      if (value !== null) out.push(value);
    }
  });
  return out;
}

/** The strings of a JSON text that stand where a book id does: an object key, or the value of a `book` key. */
export function bookIdsOfJson(text) {
  const out = [];
  const visit = (value) => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) {
        out.push(k);
        if (k === "book" && typeof v === "string") out.push(v);
        visit(v);
      }
    }
  };
  try {
    visit(JSON.parse(text));
  } catch {
    /* a file that does not parse names nothing */
  }
  return out;
}

/** The relative import specifiers of a module, static and re-export. */
export function importSpecs(parsed) {
  return parsed.ast.body.filter((n) => (n.type === "ImportDeclaration" || n.type === "ExportAllDeclaration" || (n.type === "ExportNamedDeclaration" && n.source))).map((n) => n.source.value).filter((s) => typeof s === "string" && s.startsWith("."));
}
