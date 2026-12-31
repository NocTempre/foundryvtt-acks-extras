// @ts-check
/**
 * Book art: the pictures an import cut from the Judge's own books, read for a
 * treasure card's back, its face, or a texture laid over it (see
 * docs/lib/API.md, "`bookArt`"). Pure module: no Foundry imports.
 *
 * The rows live in one registry document, `bookArt`, one table per book:
 * `{side, pool, band, kind, src, cite, licence?}`. Lib matches pool, band and
 * kind by equality and never interprets them; the pool vocabulary and the band
 * count are the treasure feature's.
 */
import { getDoc, hasDoc, onTablesChanged } from "./tables.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** The registry document that holds every book's art rows. */
export const BOOK_ART_DOC = "bookArt";

/** The books whose pictures are imported, one table of the document each. */
export const ART_BOOKS = Object.freeze(["jj", "rr", "tt", "ax1", "ax2", "ax3", "ax4", "ax5", "ax6", "jsi", "sks"]);

/** What a row pictures: a card's back, its face, or a texture over it. */
export const ART_SIDES = Object.freeze(["back", "face", "texture"]);

/**
 * One art row as the index reads it.
 * @typedef {object} ArtRow
 * @property {string} side
 * @property {string | null | undefined} pool
 * @property {number | null | undefined} band
 * @property {string} src
 * @property {string | null} cite
 * @property {string} [licence]
 */

/**
 * A row with its kind folded for matching.
 * @typedef {{row: ArtRow, kind: string | null}} ArtEntry
 */

/** @typedef {(entry: ArtEntry) => boolean} ArtTest */
/** @typedef {() => ArtEntry | false | null | undefined} ArtStep */
/** @typedef {{pool: string | null, band: number | null, kind: string | null}} ArtQuery */

/**
 * Whether a value names a side of a card.
 * @param {unknown} value
 * @returns {value is string}
 */
const isSide = (value) => typeof value === "string" && ART_SIDES.includes(value);

/**
 * @param {unknown} v
 * @returns {boolean}
 */
const nonEmpty = (v) => typeof v === "string" && v.length > 0;

/**
 * What is wrong with an art row's kind and pool.
 * @param {Record<string, unknown>} row
 * @returns {string[]}
 */
function placementProblems(row) {
  if (row["side"] === "texture") {
    return [
      ...(row["pool"] != null ? ["a texture has pool null"] : []),
      ...(nonEmpty(row["kind"]) ? [] : ["a texture needs a kind"]),
    ];
  }
  return [
    ...(nonEmpty(row["pool"]) ? [] : ["pool must be a non-empty string"]),
    ...(row["kind"] != null && !nonEmpty(row["kind"]) ? ["kind must be null or a non-empty string"] : []),
    ...(row["side"] === "back" && row["kind"] != null ? ["a back has kind null"] : []),
  ];
}

/**
 * What is wrong with one art row, as short messages; empty when it is sound.
 * A back and a face need a pool and a texture has none; a back has no kind and
 * a texture needs one. Band is null or an integer of 0 or more, never 1-based.
 *
 * @param {unknown} row
 * @returns {string[]}
 */
export function artRowProblems(row) {
  if (!row || typeof row !== "object") return ["row is not an object"];
  const fields = /** @type {Record<string, unknown>} */ (row);
  const band = fields["band"];
  return [
    ...(isSide(fields["side"]) ? [] : [`side must be one of ${ART_SIDES.join(", ")}`]),
    ...placementProblems(fields),
    ...(band != null && !(typeof band === "number" && Number.isInteger(band) && band >= 0) ? ["band must be null or an integer of 0 or more"] : []),
    ...(nonEmpty(fields["src"]) ? [] : ["src must be a non-empty string"]),
    ...(fields["cite"] != null && typeof fields["cite"] !== "string" ? ["cite must be a string or null"] : []),
    ...(fields["licence"] != null && typeof fields["licence"] !== "string" ? ["licence must be a string when present"] : []),
  ];
}

/**
 * A kind folded for matching: accents dropped, lower case, trimmed; null when empty.
 * @param {string | null | undefined} kind
 * @returns {string | null}
 */
function foldKind(kind) {
  if (kind == null) return null;
  const folded = kind.normalize("NFKD").replaceAll(/\p{M}/gu, "").toLowerCase().trim();
  return folded || null;
}

/**
 * side → rows `{row, kind}` in book-key then row order; null until first read or after a change.
 * @type {Map<string, ArtEntry[]> | null}
 */
let _index = null;
let _subscribed = false;

/**
 * One stored row as an index entry; null for anything that is not a row of a known side with a text `src`.
 * @param {unknown} raw
 * @returns {ArtEntry | null}
 */
function entryOf(raw) {
  if (!isRecord(raw) || !isSide(raw["side"]) || typeof raw["src"] !== "string") return null;
  const { pool, band, cite, licence, kind } = raw;
  /** @type {ArtRow} */
  const row = {
    side: raw["side"],
    pool: typeof pool === "string" || pool === null ? pool : undefined,
    band: typeof band === "number" || band === null ? band : undefined,
    src: raw["src"],
    cite: typeof cite === "string" ? cite : null,
  };
  if (typeof licence === "string") row.licence = licence;
  return { row, kind: foldKind(typeof kind === "string" ? kind : null) };
}

/**
 * The index, built from the registered document on first need.
 * @returns {Map<string, ArtEntry[]>}
 */
function index() {
  if (_index) return _index;
  /** @type {Map<string, ArtEntry[]>} */
  const built = new Map(ART_SIDES.map((side) => [side, []]));
  const tables = getDoc(BOOK_ART_DOC).tables ?? {};
  for (const book of Object.keys(tables).sort()) {
    const rows = tables[book];
    if (!Array.isArray(rows)) continue;
    for (const raw of rows) {
      const entry = entryOf(raw);
      if (entry) built.get(entry.row.side)?.push(entry);
    }
  }
  _index = built;
  return built;
}

/**
 * The imported textures whose kind opens with `prefix`, one for each kind.
 * @param {string} prefix
 * @returns {{kind: string, src: string}[]} in order of kind
 */
export function texturesUnder(prefix) {
  /** @type {Map<string, string>} */
  const found = new Map();
  for (const { kind, row } of index().get("texture") ?? []) if (kind?.startsWith(prefix) && !found.has(kind)) found.set(kind, row.src);
  return [...found].map(([kind, src]) => ({ kind, src })).toSorted((a, b) => a.kind.localeCompare(b.kind));
}

/**
 * An entry's answer: `{src, cite}`, plus `licence` when the row carries one.
 * @param {ArtEntry} entry
 * @returns {{src: string, cite: string | null, licence?: string}}
 */
function answer(entry) {
  const { src, cite, licence } = entry.row;
  return licence != null ? { src, cite, licence } : { src, cite };
}

// Every step that is not the kind step reads kind-null rows only, so a miss
// never answers with a picture keyed to another thing.
/** @type {ArtTest} */
const generic = (e) => e.kind === null;
/**
 * @param {string | null} pool
 * @returns {ArtTest}
 */
const atPool = (pool) => (e) => e.row.pool === pool;
/**
 * @param {number | null} band
 * @returns {ArtTest}
 */
const atBand = (band) => (e) => e.row.band === band;
/**
 * @param {string} kind
 * @returns {ArtTest}
 */
const ofKind = (kind) => (e) => e.kind === kind;

/**
 * The first entry of `rows` passing every test.
 * @param {ArtEntry[]} rows
 * @param {...ArtTest} tests
 * @returns {ArtEntry | undefined}
 */
const first = (rows, ...tests) => rows.find((e) => tests.every((t) => t(e)));

/**
 * A back: pool at the band, then pool at band null.
 * @param {ArtEntry[]} rows
 * @param {ArtQuery} query
 * @returns {ArtStep[]}
 */
function backSteps(rows, { pool, band }) {
  return [
    () => band != null && first(rows, generic, atPool(pool), atBand(band)),
    () => first(rows, generic, atPool(pool), atBand(null)),
  ];
}

/**
 * The generic entry of `pool` with the lowest band, if any has one.
 * @param {ArtEntry[]} rows
 * @param {string | null} pool
 * @returns {ArtEntry | null}
 */
function lowestBand(rows, pool) {
  /** @type {ArtEntry | null} */
  let low = null;
  let lowBand = Infinity;
  for (const e of rows) {
    const { band } = e.row;
    if (generic(e) && atPool(pool)(e) && band != null && band < lowBand) {
      low = e;
      lowBand = band;
    }
  }
  return low;
}

/**
 * A face: the kind at any pool, then the back's two steps, then the pool at its lowest band.
 * @param {ArtEntry[]} rows
 * @param {ArtQuery} query
 * @returns {ArtStep[]}
 */
function faceSteps(rows, { pool, band, kind }) {
  return [
    () => kind != null && first(rows, ofKind(kind)),
    () => band != null && first(rows, generic, atPool(pool), atBand(band)),
    () => first(rows, generic, atPool(pool), atBand(null)),
    () => lowestBand(rows, pool),
  ];
}

/**
 * A texture: the kind at the band, then the kind at band null; never another kind.
 * @param {ArtEntry[]} rows
 * @param {ArtQuery} query
 * @returns {ArtStep[]}
 */
function textureSteps(rows, { band, kind }) {
  return [
    () => kind != null && band != null && first(rows, ofKind(kind), atBand(band)),
    () => kind != null && first(rows, ofKind(kind), atBand(null)),
  ];
}

/** @type {Record<string, (rows: ArtEntry[], query: ArtQuery) => ArtStep[]>} */
const STEPS = { back: backSteps, face: faceSteps, texture: textureSteps };

/**
 * The picture for one side of a treasure card, or null when no row serves.
 * Synchronous: the index is built on first call and dropped whenever the
 * `bookArt` document changes, so an import, a removal or an override answers
 * with no reload. Band 0 is a band, distinct from null. A face with no kind
 * (a masked face not yet public) never reaches a kind-keyed row.
 *
 * @param {{side?: string, pool?: string|null, band?: number|null, kind?: string|null}} [query]
 * @returns {{src: string, cite: string|null, licence?: string}|null}
 */
export function treasureArt({ side, pool = null, band = null, kind = null } = {}) {
  if (!_subscribed) {
    _subscribed = true;
    onTablesChanged((docId) => {
      if (docId === BOOK_ART_DOC) _index = null;
    });
  }
  if (!isSide(side)) return null;
  const steps = STEPS[side];
  if (!steps || !hasDoc(BOOK_ART_DOC)) return null;
  const rows = index().get(side) ?? [];
  for (const step of steps(rows, { pool, band, kind: foldKind(kind) })) {
    const hit = step();
    if (hit) return answer(hit);
  }
  return null;
}
