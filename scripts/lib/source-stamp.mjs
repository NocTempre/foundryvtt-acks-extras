// @ts-check
/**
 * The one shape of the source stamp, `flags["acks-extras"].cookbook`, that every
 * document the importer writes carries, and the readers of it. The stamp names
 * which entry a document answers for, from which book, on which page, and under
 * which module version it was last written; it holds ids, page references and
 * a version, never a printed name, figure or sentence (the record keys, which
 * hold what was read from a Judge's own copy, are world-only).
 *
 * `STAMP_KEYS` is the allowlist, by part. `tools/importer/check-source-stamp.mjs`
 * holds every writer under a `cookbook` key to it, so a key added anywhere else
 * is a failed gate before it is a second shape. Pure: no Foundry import, and
 * the module version is read from `globalThis` when called.
 */
import { MODULE_ID } from "./constants.mjs";
import { REGISTRY } from "./books.mjs";
import { bookOfCite } from "./cites.mjs";
import { printedText } from "./words.mjs";

/**
 * Every key a `cookbook` stamp may carry, by part:
 *
 *  - `identity`  the keys a document stamp is required to carry: the entry id,
 *    its book (a `BOOKS` key or a registered source id), its register kind, the
 *    printed page reference and the module version that last wrote it (`run`).
 *  - `optional`  `merged` (ids a merged entry absorbed), `edition`, `url`.
 *  - `record`    what repair compares a Judge's edit against: block digests,
 *    the figures the page gave, the printed name and who printed it, the
 *    assembled Adventure's own record, the rows a faction was given once, and
 *    `unfinished` until an import's last write.
 *  - `relations` ids of the documents this one points at.
 *  - `scene`     a scene's own part keys (a zone, its sludge, a link, a light and its ordinal).
 *  - `row`       `part`, the key a table row carries: its engine key or ordinal.
 *  - `retiring`  keys written today that are folded into another or deleted; the
 *    gate holds each to the baseline of sites that still write it, so the list
 *    only shrinks.
 */
export const STAMP_KEYS = Object.freeze({
  identity: Object.freeze(["id", "book", "kind", "cite", "run"]),
  optional: Object.freeze(["merged", "edition", "url"]),
  record: Object.freeze(["sums", "sum", "read", "printed", "printedBy", "type", "writtenAt", "sourcesHash", "given", "unfinished"]),
  relations: Object.freeze(["sibling", "follows", "leadersOf", "controls", "contents", "maps"]),
  scene: Object.freeze(["zone", "sludge", "link", "links", "light", "n", "indoors", "place", "pixelsPerPoint"]),
  row: Object.freeze(["part", "added"]),
  retiring: Object.freeze([]),
});

/** Every key of `STAMP_KEYS`, whatever its part. */
export const ALL_STAMP_KEYS = new Set(Object.values(STAMP_KEYS).flat());

/** The keys a document stamp is required to carry (`STAMP_KEYS.identity`). */
const REQUIRED = STAMP_KEYS.identity;

/**
 * A stamp: the `cookbook` object, keys as `STAMP_KEYS` names them.
 * @typedef {Record<string, unknown>} Stamp
 */

/**
 * A document or an index row as the readers see it: its flags, and the
 * `system.source` a Judge types the page and book into.
 * @typedef {object} Stamped
 * @property {{"acks-extras"?: {cookbook?: unknown}} | undefined} [flags]
 * @property {{source?: Record<string, unknown>}} [system]
 */

/**
 * The module version, or null where no Foundry world is loaded (an offline suite).
 * @returns {string | null}
 */
export const moduleVersion = () => {
  const world = /** @type {{game?: {modules?: {get?: (id: string) => {version?: unknown} | undefined}}}} */ (globalThis);
  const version = world.game?.modules?.get?.(MODULE_ID)?.version;
  return typeof version === "string" && version ? version : null;
};

/**
 * The messages already logged this session: a stamp problem is told once per shape, never once per document.
 * @type {Set<string>}
 */
const told = new Set();

/**
 * Logs `message` once per session as a warning.
 * @param {string} message
 */
function tell(message) {
  if (told.has(message)) return;
  told.add(message);
  console.warn(`${MODULE_ID} | source stamp: ${message}`);
}

/** Forgets what was logged, so a scratch check can see a message again. */
export const forgetStampWarnings = () => {
  told.clear();
};

/**
 * A stamp value as text: a string or a number as written, anything else "".
 * @param {unknown} value
 * @returns {string}
 */
const textOf = (value) => (typeof value === "string" || typeof value === "number" ? String(value) : "");

/**
 * The first segment of an id: the shape of a stamp for a log line, never its entry.
 * @param {unknown} id
 * @returns {string}
 */
const shapeOf = (id) => textOf(id).split(".", 1)[0] || "no id";

/**
 * Builds a stamp from its fields. An unknown key is logged and dropped; a
 * required key that is missing is logged (a warning, once per shape). A
 * stamp carrying `part` is a table row's: it never carries `run`, which sits on
 * documents, and requires only `part`. A document stamp is given `run`, the
 * module version, unless `run` is passed or no version can be read. Keys keep
 * the order given.
 *
 * @param {Record<string, unknown> | null} [fields] the stamp's keys; an `undefined` value is left out
 * @param {{run?: boolean, require?: readonly string[]}} [options] `run: false` leaves `run` to the write
 *   that creates the document (`createDoc`); `require` names the keys whose absence is logged
 *   (default `STAMP_KEYS.identity`), which a writer not yet complete narrows to what it writes
 * @returns {Stamp}
 */
export function sourceStamp(fields = {}, { run = true, require = REQUIRED } = {}) {
  /** @type {Stamp} */
  const out = {};
  const shape = shapeOf(fields?.["id"]);
  for (const [key, value] of Object.entries(fields ?? {})) {
    if (value === undefined) continue;
    if (!ALL_STAMP_KEYS.has(key)) {
      tell(`${shape}: unknown key "${key}" dropped`);
      continue;
    }
    out[key] = value;
  }
  if ("part" in out) {
    delete out["run"];
    return out;
  }
  if (run && !("run" in out)) {
    const version = moduleVersion();
    if (version) out["run"] = version;
  }
  const missing = require.filter((key) => !(key in out) && !(key === "run" && !(run && moduleVersion())));
  if (missing.length) tell(`${shape}: missing ${missing.join(", ")}`);
  return out;
}

/** FNV-1a's 32-bit offset basis. */
const FNV_OFFSET_BASIS = 0x81_1C_9D_C5;

/** FNV-1a's 32-bit prime. */
const FNV_PRIME = 0x01_00_01_93;

/** The base `hash36` writes in. */
const HASH_RADIX = 36;

/**
 * FNV-1a over a text, one step a unit of it, as an unsigned 32-bit number.
 * @param {string} text
 * @param {(at: number) => number} unitAt the unit standing at a UTF-16 place
 * @param {(unit: number) => number} width how many places the unit takes
 */
function fnv(text, unitAt, width) {
  let hash = FNV_OFFSET_BASIS;
  for (let i = 0; i < text.length; i += width(unitAt(i))) hash = Math.imul(hash ^ unitAt(i), FNV_PRIME) >>> 0;
  return hash;
}

/**
 * FNV-1a over a string's UTF-16 units, in base 36: a short key, not a secret.
 * It is what an id built from a name holds in place of the name.
 * @param {string | number | null | undefined} text
 * @returns {string}
 */
export function hash36(text) {
  const s = String(text ?? "");
  return fnv(s, (i) => s.charCodeAt(i), () => 1).toString(HASH_RADIX);
}

/** How many characters each of an id's three hashes gives, and how long a document id is. */
const HASH_DIGITS = 7;
const ID_LENGTH = 16;

/**
 * A document id derived from a seed, the same in every world: what an import
 * writes each document under, from the document's own claim.
 * @param {string} seed
 * @returns {string}
 */
export function stableDocId(seed) {
  return ["a", "b", "c"].map((salt) => hash36(`${salt}|${seed}`).padStart(HASH_DIGITS, "0")).join("").slice(0, ID_LENGTH);
}

/** The last code point one UTF-16 unit holds. */
const LAST_UNIT = 0xFF_FF;
/** The base a block's sum is written in, and its digits. */
const SUM_RADIX = 16;
const SUM_DIGITS = 8;

/**
 * A short checksum of a written text block (FNV-1a over its code points, hex): the read
 * stamp a block write records, so a later write can tell a Judge's edit inside
 * the block from the block as the import wrote it.
 * @param {unknown} text
 * @returns {string}
 */
export function blockSum(text) {
  const s = printedText(text);
  return fnv(s, (i) => s.codePointAt(i) ?? 0, (point) => (point > LAST_UNIT ? 2 : 1)).toString(SUM_RADIX).padStart(SUM_DIGITS, "0");
}

/** The `kind` of a folder's stamp. */
const FOLDER_KIND = "kind.folder";

/**
 * The stamp a folder the importer makes carries. Its id holds a hash of the
 * folder's name, never the name, since a name may be printed (a book's title,
 * a region's). It names no book: a folder is filed by its pack and holds
 * documents from many books. Folders are still FOUND by type, name and parent;
 * the stamp only marks them as the import's.
 *
 * @param {string} type the document type the folder files
 * @param {string} name the folder's name
 * @returns {object}
 */
export function folderStamp(type, name) {
  return sourceStamp({ id: `folder.${type}.${hash36(name)}`, kind: FOLDER_KIND, cite: "" }, { require: ["id", "kind", "cite"] });
}

/** The prefix of a hazard Item's claim (`hazard.<key>`): it names no book, so the claim files on the library's own unlined shelf. */
export const HAZARD_CLAIM = "hazard.";

/**
 * The stamp a hazard Item carries. A hazard is made by the import from the
 * module's own key list and read from no book, so the stamp holds its claim and
 * its kind and nothing else: no book, no page, and nothing is logged for the
 * absent keys. The claim is what presence checks and Remove ALL Imports find
 * the document by.
 *
 * @param {string} key the hazard key (`scripts/formation/hazard-keys.mjs`)
 * @returns {object}
 */
export function hazardStamp(key) {
  return sourceStamp({ id: `${HAZARD_CLAIM}${key}`, kind: "kind.hazard", cite: "" }, { run: false, require: ["id", "kind", "cite"] });
}

/**
 * The stamp a document or an index row holds, or null.
 * @param {{flags?: Stamped["flags"]} | null | undefined} doc
 * @returns {Stamp | null}
 */
export const stampOf = (doc) => {
  const stamp = doc?.flags?.[MODULE_ID]?.cookbook;
  return stamp && typeof stamp === "object" ? /** @type {Stamp} */ (stamp) : null;
};

/**
 * Every id a stamp answers for: its own, then those merged into it.
 * @param {unknown} stamp
 * @returns {string[]}
 */
export function claimIds(stamp) {
  const held = /** @type {Stamp | null | undefined} */ (stamp);
  const merged = held?.["merged"];
  return [held?.["id"], ...(Array.isArray(merged) ? /** @type {unknown[]} */ (merged) : [])].filter(Boolean).map(String);
}

/**
 * Whether a stamp answers for `id`, as its own or a merged one.
 * @param {unknown} stamp
 * @param {unknown} id
 * @returns {boolean}
 */
export const answersFor = (stamp, id) => Boolean(id) && claimIds(stamp).includes(String(id));

/** The identity and optional keys a row takes from its table's stamp where it states none. */
const INHERITED = [...STAMP_KEYS.identity, ...STAMP_KEYS.optional];

/**
 * The book a stamp with no `book` was read from: the one its id opens with, else the one its page names.
 * @param {Stamp} stamp
 * @returns {string | null}
 */
function bookOfClaim(stamp) {
  const opens = textOf(stamp["id"]).split(".", 1)[0] ?? "";
  return Object.hasOwn(REGISTRY, opens) ? opens : bookOfCite(textOf(stamp["cite"]));
}

/**
 * The source of a document or of a plain index row, as one object: its stamp's
 * keys (a copy, `{}` where it has none). A row given its `parent` table takes
 * the table's identity and optional keys where it states none of its own. A
 * missing `book` is worked out from its id and its page (`bookOfClaim`), unless
 * `lookup` is false, which a read that runs per index row passes.
 *
 * @param {Stamped|null} doc a document or an index row
 * @param {Stamped|null} [parent] the table document or row a table row belongs to
 * @param {{lookup?: boolean}} [options]
 * @returns {Stamp}
 */
export function sourceOf(doc, parent = null, { lookup = true } = {}) {
  const own = stampOf(doc);
  const up = parent ? stampOf(parent) : null;
  /** @type {Stamp} */
  const out = {};
  if (up) for (const key of INHERITED) if (up[key] !== undefined) out[key] = up[key];
  if (own) Object.assign(out, own);
  if (lookup && out["book"] === undefined && out["id"]) {
    const book = bookOfClaim(out);
    if (book) out["book"] = book;
  }
  return out;
}

/**
 * The text a hand-set field holds, trimmed; "" where it holds none.
 * @param {unknown} value
 * @returns {string}
 */
const handSet = (value) => (typeof value === "string" ? value.trim() : "");

/**
 * The page a document answers for: what a Judge typed in its own `system.source`
 * field (`cite`; a good's is `page`, named by `field`) when that is non-empty,
 * else the page the import read (the stamp's `cite`), else "". A re-import or a
 * repair never writes the field, so what a Judge typed always wins, and clearing
 * it brings the import's page back.
 *
 * @param {Stamped|null} doc a document or a plain row with `system` and `flags`
 * @param {{field?: string}} [options] `field` the `system.source` key a Judge types the page in
 * @returns {string}
 */
export function sourcePageOf(doc, { field = "cite" } = {}) {
  return handSet(doc?.system?.source?.[field]) || textOf(sourceOf(doc, null, { lookup: false })["cite"]);
}

/**
 * The book a document answers for: the Judge's own `system.source.book` when
 * non-empty, else the stamp's `book` (worked out where the stamp names none,
 * unless `lookup` is false), else "".
 *
 * @param {Stamped|null} doc a document or a plain row with `system` and `flags`
 * @param {{lookup?: boolean}} [options] as `sourceOf`
 * @returns {string}
 */
export function sourceBookOf(doc, { lookup = true } = {}) {
  return handSet(doc?.system?.source?.["book"]) || textOf(sourceOf(doc, null, { lookup })["book"]);
}

/**
 * Creation data with the module version as `cookbook.run`, a copy. The data
 * is returned as it came where it carries no stamp, where its stamp already
 * names a `run` or carries `part` (a table row's, which never does), or where
 * no version can be read.
 *
 * @template {Stamped} T
 * @param {T} data a document's creation data
 * @param {string|null} [run] the version; the module's own by default
 * @returns {T}
 */
export function withRun(data, run = moduleVersion()) {
  const stamp = stampOf(data);
  if (!stamp || !run || stamp["run"] !== undefined || "part" in stamp) return data;
  return { ...data, flags: { ...data.flags, [MODULE_ID]: { ...data.flags?.[MODULE_ID], cookbook: { ...stamp, run } } } };
}

/**
 * A copy of a `flags` object without `[module].cookbook.run`: the version that
 * wrote a document says nothing about its content, so every test of whether a
 * document changed reads it through this. Path-exact; no other key named `run`
 * is touched. The object itself is returned where it has no `run`.
 *
 * @template {NonNullable<Stamped["flags"]>} F
 * @param {F | undefined} flags a document's `flags`
 * @returns {F | undefined}
 */
export function withoutRun(flags) {
  const stamp = flags?.[MODULE_ID]?.cookbook;
  if (!stamp || typeof stamp !== "object" || !("run" in stamp)) return flags;
  const { run: _run, ...rest } = stamp;
  return { ...flags, [MODULE_ID]: { ...flags[MODULE_ID], cookbook: rest } };
}
