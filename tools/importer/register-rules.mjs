/**
 * Register rules over an adventure's rows that a suite can feed invented rows:
 * key spaces and parents, the monster a lair is the lair of, the pairing of a place two books print, the places
 * a market grid's columns name, the printing errors its rows declare, revisions,
 * the kinds labelled by ordinal, the shape of a scene link, a book's lone
 * region map, the pictures laid on a region output, and the isolation of an
 * ACKS adventure's rows from each other. `lint-register.mjs` reports what they
 * return. Each returns a list of problems, every one opening with the row's id,
 * and never throws.
 */
import { REGISTRY, laterBook } from "../../scripts/importer/books.mjs";
import {
  gridProblems, inputPlacement, inputProblems, isRegionExtraction, isRegionInput, isRegionOutput, latticeCell, outputProblems, placedCrop,
} from "../../scripts/importer/scene-binding.mjs";
import { CORRECTION_CEILING, CORRECTION_SHARE } from "../../scripts/importer/wall-trace.mjs";
import { frameCells } from "../../scripts/importer/transforms/hex-decode.mjs";
import { countryProblems, keyedOverlaps, weighedCells } from "../../scripts/importer/transforms/hex-terrain.mjs";
import { marketRecordProblems } from "./market-record-rules.mjs";
import { roomRowProblems, spanProblems } from "./scenario-rules.mjs";
import { linkEndBox, stairProblems } from "../../scripts/importer/stair-link.mjs";
import { ROUTE_KEY_KIND, routesProblems } from "../../scripts/importer/transforms/hex-lines.mjs";

/** @typedef {{[key: string]: unknown}} Bag an authored block, read key by key */
/** @typedef {{x0: number, x1: number, y0: number, y1: number}} Box a box in page points */
/** @typedef {Partial<Row>} Entry a register entry as read from a file, whose id (or any field) may be missing */
/** @typedef {Record<string, {seriesOrder?: unknown}|undefined>|null} Registry the book registry, which says which books are ACKS adventures */
/** @typedef {{id: string, at: Point}|null} Place a place a picture draws */
/** @typedef {{scene?: Scalar, level?: Scalar, box?: Box, place?: Scalar, secret?: Scalar}} LinkEnd */
/** @typedef {Record<string, {files: Record<string, {width: number, height: number}>}>} Rasters */
/** @typedef {{id: string, who: string, scene: Scene, raster: boolean, book?: string}} Member a picture laid on a region output */
/** @typedef {{rows: Map<string, Row>, members: Map<string, Member>, o: Row, O: Scene, f: Crop, slack: number, flats: number, registry: Registry, placed: Map<string, {crop: Crop, toRef: (p: Point) => Point}>, out: string[]}} OutputCtx */
/** @typedef {{x: number, y: number, w: number, h: number}} Crop a rectangle in page points */
/** @typedef {[number, number]} Point */
/** @typedef {{hash?: Scalar, number?: Scalar, display?: Scalar, as?: unknown, op?: unknown}} Anchor */
/** @typedef {string|number|boolean|undefined} Scalar an authored value a message may print */
/** @typedef {{[key: string]: unknown, space?: string, parent?: string, of?: Scalar, sameAs?: Scalar, revisedBy?: Scalar, convertedBy?: Scalar, edition?: Scalar, actor?: Scalar, gateToll?: Scalar, group?: Scalar, title?: Scalar, market?: Scalar, place?: Scalar, role?: Scalar, gridClassErratum?: Scalar, familiesErratum?: Scalar, category?: Scalar}} Meta */
/** @typedef {{nameBox?: unknown, nameJoinSpace?: unknown, notes?: unknown, grids?: unknown, anchorBox?: unknown, numberBox?: unknown, nameSpan?: {box?: unknown, hash?: unknown, at?: unknown}}} Assists */
/** @typedef {{[key: string]: unknown, grid?: {family: string, box: {w: number, h: number}}, turn?: unknown, anchor?: {at: Point, on: Point}, crop?: Crop, window?: Crop, frame?: Crop, show?: unknown[], inputOf?: string, places?: Place[], levels?: Crop[], rasters?: {key?: unknown, source: string, file: string, grid?: unknown, anchor?: unknown}[]}} Scene */
/** @typedef {{[field: string]: unknown, id: string, kind: string, book: string, name?: Scalar, pages?: unknown, anchor?: Anchor, ocr?: {name?: Anchor}, meta?: Meta, assists?: Assists, scene?: Scene, class?: {profList?: {spans?: unknown, moreSpans?: unknown}}}} Row a register row as authored */
/** @typedef {{rows: Map<string, Row>, claimed: Map<string, string>, out: string[]}} GridCtx */

/** A row id of some book: `ax1.fort9a`. */
const ROW_ID = /^[a-z][a-z0-9]{1,3}\.[A-Za-z0-9-]+$/;
/** @type {(id: unknown) => string} The book a row id belongs to. */
const bookOf = (id) => String(id).split(".", 1)[0];
/** @type {(v: unknown) => boolean} Whether `v` is a finite number. */
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/**
 * A key number as an adventure prints it before a keyed place: "30.", "36U.",
 * "20/20U.", a range, "1-3." or "1–3.", or a range of a key's lettered rooms,
 * "11c-l.". A pointer of the same standing as a page number.
 */
export const KEY_NUMBER = /^[A-Z]?\d+(?:[A-Za-z][-–][A-Za-z]|[A-Za-z]?(?:[-–]\d+[A-Za-z]?)?)(?:\/[A-Z]?\d+[A-Za-z]?)?\.?$/;

/** A key number without its closing stop, a printed en dash written as a hyphen. */
export const bareKey = (number) => String(number).replace(/\.$/, "").replaceAll("–", "-");

/**
 * The id and label a keyed area in a key space is held to. The id is the
 * space's stem and the key, hyphenated when the stem ends in a digit so that
 * "l1" and "12" cannot read as "l112"; a slashed key takes its first half, as a
 * settlement's does. The label is the space's name and the whole key.
 * @param {Entry} space
 * @param {Scalar} number
 * @returns {{id: string, label: string}}
 */
export function spaceKeyed(space, number) {
  const key = bareKey(number);
  const [book, stem] = String(space.id).split(".", 2);
  const sep = /\d$/.test(stem) ? "-" : "";
  return { id: `${book}.${stem}${sep}${key.split("/", 1)[0]}`, label: `${String(space.name)} ${key}` };
}

/** @type {(r: Row) => Anchor|undefined} The row's anchor, or its `ocr.name` heading standing in for it. */
const anchorOf = (r) => r.anchor ?? (r.ocr?.name?.op === "heading" ? r.ocr.name : undefined);

/** @type {(r: Row, spaces: Set<string>) => string|undefined} The space a row's children sit in: its own, or itself when it is one. */
const containerOf = (r, spaces) => r.meta?.space ?? (spaces.has(r.id) ? r.id : undefined);

/** @type {(s: string|undefined) => string} inSpace */
const inSpace = (s) => (s === undefined ? "outside every key space" : `in the key space ${s}`);

/** @type {(rows: Map<string, Row>, id: string, out: string[]) => void} A key space's anchor: by hash on its heading, pushed onto `out` when it is not. */
function keySpaceProblems(rows, id, out) {
  const s = rows.get(id);
  if (s?.kind === "kind.location" && s.meta?.space === undefined && anchorOf(s)?.hash === undefined) {
    out.push(`${id}: a key space anchors by hash on its heading, never by its printed words`);
  }
}

/** @type {(r: Row, s: Row, number: Scalar, out: string[]) => void} The label and id of a keyed area in its space, against what `spaceKeyed` derives. */
function keyedAreaProblems(r, s, number, out) {
  if (!KEY_NUMBER.test(String(number))) return;
  const want = spaceKeyed(s, number);
  if (r.name !== want.label) out.push(`${r.id}: a keyed area of ${s.id} is named "${want.label}"; its printed name is read at import`);
  if (r.id !== want.id) out.push(`${r.id}: a keyed area of ${s.id} keyed ${JSON.stringify(number)} has the id "${want.id}"`);
}

/** @type {(r: Row, rows: Map<string, Row>, out: string[]) => void} A row's `meta.space` against the key space it names. */
function spaceRefProblems(r, rows, out) {
  const { id } = r;
  const meta = r.meta ?? {};
  const s = rows.get(meta.space);
  const anchor = anchorOf(r);
  if (r.kind !== "kind.location") out.push(`${id}: meta.space belongs on a location row only`);
  else if (!s) out.push(`${id}: meta.space names ${JSON.stringify(meta.space)}, which no row defines`);
  else if (s.book !== r.book) out.push(`${id}: meta.space names ${s.id}, a key space of another book`);
  else if (s.kind !== "kind.location") out.push(`${id}: meta.space names ${s.id}, which is not a location row`);
  else if (s.meta?.space !== undefined) out.push(`${id}: meta.space names ${s.id}, which is itself in a key space; spaces do not nest`);
  else if (meta.room !== undefined) roomRowProblems(r, rows, Boolean(anchorOf(r)), out);
  else if (anchor?.number !== undefined) keyedAreaProblems(r, s, anchor.number, out);
  else if (anchor?.hash === undefined) out.push(`${id}: a row in a key space anchors by its key number or by hash, never by its printed words`);
}

/** @type {(r: Row, rows: Map<string, Row>, spaces: Set<string>, out: string[]) => void} A row's `meta.parent` against the row it names and the space they share. */
function parentRefProblems(r, rows, spaces, out) {
  const { id } = r;
  const meta = r.meta ?? {};
  const p = rows.get(meta.parent);
  if (r.kind !== "kind.location") out.push(`${id}: meta.parent belongs on a location row only`);
  else if (!p) out.push(`${id}: meta.parent names ${JSON.stringify(meta.parent)}, which no row defines`);
  else if (p.id === id) out.push(`${id}: meta.parent names the row itself`);
  else if (p.book !== r.book) out.push(`${id}: meta.parent names ${p.id}, a row of another book`);
  else if (p.kind !== "kind.location") out.push(`${id}: meta.parent names ${p.id}, which is not a location row`);
  else if (meta.space !== containerOf(p, spaces)) out.push(`${id}: meta.parent ${p.id} holds rows ${inSpace(containerOf(p, spaces))}, and this row is ${inSpace(meta.space)}`);
}

/** @type {(r: Row, rows: Map<string, Row>, out: string[]) => void} A row on a `meta.parent` cycle reports it; a row leading into one is reported through it. */
function parentCycleProblems(r, rows, out) {
  const seen = new Set([r.id]);
  /** @type {Row|undefined} */
  let at = r;
  for (; at?.meta?.parent !== undefined && at.meta.parent !== at.id; at = rows.get(at.meta.parent)) {
    if (!seen.has(at.meta.parent)) {
      seen.add(at.meta.parent);
      continue;
    }
    if (at.meta.parent === r.id) out.push(`${r.id}: meta.parent runs in a cycle back to this row`);
    break;
  }
}

/**
 * Key spaces and nesting, over every row at once (`rows`: id -> row).
 *
 * A key space is a location row some keyed area names in `meta.space`; it
 * anchors by hash and sits in no space itself. A row in a space anchors by its
 * key number, under the id and label `spaceKeyed` derives, or by hash. A
 * `meta.parent` names a location row of the same book whose space is the
 * row's own, or is the row's space itself; parents never run in a cycle. A
 * row read from a picture anchors by its `ocr.name` heading's number or hash,
 * which stands in for `anchor`.
 * @param {Map<string, Row>} rows
 * @returns {string[]}
 */
export function spaceProblems(rows) {
  const out = [];
  const spaces = new Set();
  for (const r of rows.values()) if (r.meta?.space !== undefined) spaces.add(r.meta.space);
  for (const id of spaces) keySpaceProblems(rows, id, out);
  for (const r of rows.values()) {
    if (r.meta?.space !== undefined) spaceRefProblems(r, rows, out);
    if (r.meta?.parent !== undefined) parentRefProblems(r, rows, spaces, out);
  }
  for (const r of rows.values()) parentCycleProblems(r, rows, out);
  return out;
}

/** The kinds of ACKS II row a lair is the lair of, and the book that prints them. */
const LAIR_OF_KINDS = Object.freeze(["kind.monster", "kind.monsterTemplate"]);
const LAIR_OF_BOOK = "mm";

/**
 * A lair's `meta.of`, over every row at once (`rows`: id -> row). It names the
 * ACKS II monster or monster template the place is the lair of, by the row id
 * the Monstrous Manual's rows carry, and is read off a keyed place only: a row
 * carrying `meta.space`. It is authored, so a row naming a row nobody defines
 * (a typo, a withdrawn monster) is reported here and never guessed at import.
 * @param {Map<string, Row>} rows
 * @returns {string[]}
 */
export function lairOfProblems(rows) {
  const out = [];
  for (const r of rows.values()) {
    const { id } = r;
    const meta = r.meta ?? {};
    if (meta.of === undefined) continue;
    if (r.kind !== "kind.location" || meta.space === undefined) {
      out.push(`${id}: meta.of belongs on a keyed place (a location row in a key space) only`);
      continue;
    }
    const to = rows.get(meta.of);
    if (typeof meta.of !== "string" || !ROW_ID.test(meta.of)) out.push(`${id}: meta.of is the row id of an ACKS II monster`);
    else if (!to) out.push(`${id}: meta.of names ${meta.of}, which no row defines`);
    else if (bookOf(to.id) !== LAIR_OF_BOOK) out.push(`${id}: meta.of names ${to.id}, which is no ACKS II monster (a row of ${LAIR_OF_BOOK})`);
    else if (!LAIR_OF_KINDS.includes(to.kind)) out.push(`${id}: meta.of names ${to.id}, which is no monster or monster template row`);
  }
  return out;
}

/**
 * The creature replacements (`register/_refs/creatureReplacement.json`), over
 * every row at once (`rows`: id -> row). A pair is keyed by a base-36 hash, so
 * it ships no name, and holds exactly a `ref`, the id of an ACKS II monster
 * row (a creature, as a roster links to one: no template), and `books`, the
 * books it was reviewed for, each a book some row belongs to. The spell
 * replacements (`spellReplacement.json`) are held to the same, over spell rows.
 * @param {Record<string, {ref?: Scalar, books?: unknown}|null>|undefined} table
 * @param {Map<string, Row>} rows
 * @param {unknown} [registry] the table's name: `spellReplacement` pairs spells, any other creatures
 * @returns {string[]}
 */
export function replacementProblems(table, rows, registry = "creatureReplacement") {
  const out = [];
  const spells = registry === "spellReplacement";
  const books = new Set([...rows.values()].map((r) => r.book));
  for (const [key, row] of Object.entries(table ?? {})) {
    if (!/^[0-9a-z]{1,7}$/.test(key)) out.push(`${key}: a replacement is keyed by the hash of the printed form`);
    const extra = Object.keys(row ?? {}).filter((k) => k !== "ref" && k !== "books");
    if (extra.length) out.push(`${key}: a replacement holds a ref and its books only (${extra.join(", ")})`);
    const to = rows.get(row?.ref);
    if (!to) out.push(`${key}: ref names ${row?.ref}, which no row defines`);
    else if (spells) {
      if (to.kind !== "kind.spell") out.push(`${key}: ref names ${to.id}, which is no spell row`);
    } else if (bookOf(to.id) !== LAIR_OF_BOOK || to.kind !== "kind.monster") out.push(`${key}: ref names ${to.id}, which is no ACKS II monster row`);
    if (!Array.isArray(row?.books) || !row.books.length || row.books.some((b) => !books.has(b))) out.push(`${key}: books names the books it was reviewed for, each one with rows`);
  }
  return out;
}

/** @type {(id: string, book: string, other: string, out: string[]) => void} Whether a `sameAs` between `book` and `other` is declared on the earlier book's side; pushes `where`'s message otherwise. */
function pairOrderProblems(id, book, other, out) {
  const later = laterBook(book, other);
  if (later === null) out.push(`${id}: no printing order ranks ${book} and ${other}; a pair between them waits until the register records which came first`);
  else if (later !== other) out.push(`${id}: meta.sameAs is declared on the earlier book's row, and ${other} is earlier than ${book}`);
}

/** @type {(r: Row, sameAs: string, rows: Map<string, Row>, out: string[]) => void} The row a `meta.sameAs` names, against the row that names it: a place, or a market's record where the later book seats its site on the market, whose id is then the place's claim. */
function pairTargetProblems(r, sameAs, rows, out) {
  const { id } = r;
  const meta = r.meta ?? {};
  const t = rows.get(sameAs);
  const problem = !t || t.kind === "kind.marketRecord" ? pairTargetProblem(rows, sameAs) ?? (t ? null : "which no row defines") : null;
  if (problem) out.push(`${id}: meta.sameAs names ${sameAs}, ${problem}`);
  if (!t || t.kind === "kind.marketRecord") return;
  if (t.kind !== r.kind) out.push(`${id}: meta.sameAs names ${sameAs}, a row of another kind`);
  if ((t.meta?.role ?? null) !== (meta.role ?? null)) out.push(`${id}: meta.sameAs names ${sameAs}, a place of another role`);
  if (t.meta?.market !== undefined || t.meta?.place !== undefined) out.push(`${id}: meta.sameAs names ${sameAs}, which binds onto a market or an adventure and builds no place to pair`);
}

/** @type {(id: string, unique: unknown, out: string[]) => void} The reviewer's `meta.unique` of a pair. */
function pairUniqueProblems(id, unique, out) {
  if (unique === undefined) out.push(`${id}: a pair carries meta.unique, the reviewer's list of this printing's paragraphs the later one lacks ([] for none)`);
  else if (!Array.isArray(unique) || unique.some((n) => !(Number.isInteger(n) && n > 0))) out.push(`${id}: meta.unique is a list of 1-based paragraph ordinals`);
  else if (new Set(unique).size !== unique.length) out.push(`${id}: meta.unique repeats an ordinal`);
}

/** @type {(r: Row, rows: Map<string, Row>, claimed: Map<string, string>, out: string[]) => void} One row's `meta.sameAs` and `meta.unique`; `claimed` maps `${book} ${target}` to the first row that pairs with it. */
function pairRowProblems(r, rows, claimed, out) {
  const { id } = r;
  const meta = r.meta ?? {};
  const { sameAs, unique } = meta;
  if (sameAs === undefined) {
    if (unique !== undefined) out.push(`${id}: meta.unique belongs beside meta.sameAs`);
    return;
  }
  if (r.kind !== "kind.location") out.push(`${id}: meta.sameAs pairs places; it belongs on a location row only`);
  if (typeof sameAs !== "string" || !ROW_ID.test(sameAs)) {
    out.push(`${id}: meta.sameAs is one row id of another book`);
    return;
  }
  const other = bookOf(sameAs);
  if (other === r.book) out.push(`${id}: meta.sameAs pairs with another book's row, never one of ${r.book}`);
  else pairOrderProblems(id, r.book, other, out);
  pairTargetProblems(r, sameAs, rows, out);
  if (meta.market !== undefined || meta.place !== undefined) out.push(`${id}: a row bound onto a market or an adventure builds no place to pair`);
  const key = `${r.book} ${sameAs}`;
  if (claimed.has(key)) out.push(`${id}: ${sameAs} is already paired with ${claimed.get(key)}; one place is one row per book`);
  else claimed.set(key, id);
  pairUniqueProblems(id, unique, out);
}

/**
 * A place two books print, over every row at once (`rows`: id -> row).
 *
 * The pair is declared once, as `meta.sameAs` on the EARLIER book's location
 * row, naming a row of a later book (`laterBook`) of the same kind and place
 * role, or a later book's market by its record's id (`pairTargetProblem`). Declaring it on the earlier side is what keeps it from being declared
 * from both. Books whose years tie, or that carry none, cannot be paired. Every
 * pair carries the reviewer's `meta.unique`: the 1-based ordinals of the
 * earlier printing's paragraphs that the later one lacks, positive and
 * unrepeated, `[]` for none. A book pairs one row with each later place.
 * Neither side binds onto a market or an adventure (`meta.market`,
 * `meta.place`): a pair joins two places the importer builds, and that row
 * builds none.
 * @param {Map<string, Row>} rows
 * @returns {string[]}
 */
export function pairProblems(rows) {
  const out = [];
  const claimed = new Map();
  for (const r of rows.values()) pairRowProblems(r, rows, claimed, out);
  return out;
}

/**
 * The row id a place row is paired with, or undefined: its own `meta.sameAs`,
 * else, for a site bound onto a market (`meta.market`), the `sameAs` of the
 * column of its book's grid that market is, since that column declares the
 * pair a bound site cannot.
 * @param {Map<string, Row>} rows every register row, by id
 * @param {Row|undefined} row
 * @returns {string|undefined}
 */
export function placeTwinOf(rows, row) {
  if (typeof row?.meta?.sameAs === "string") return row.meta.sameAs;
  const market = row?.meta?.market;
  if (typeof market !== "string") return undefined;
  for (const g of rows.values()) {
    const twin = g.kind === "kind.marketGrid" && g.book === row.book ? g.meta?.markets?.[market]?.sameAs : undefined;
    if (typeof twin === "string") return twin;
  }
  return undefined;
}

/** @type {(r: Row, rows: Map<string, Row>) => Set<string>} The markets a grid's `meta.markets` may name: its own, and any market a row of the book claims that no band of the book's grids prints, whose place is made from that row. */
function gridMarketKeys(r, rows) {
  const cols = marketKeysOf(r);
  const banded = new Set([...rows.values()].filter((g) => g.book === r.book && g.kind === "kind.marketGrid").flatMap((g) => [...marketKeysOf(g)]));
  for (const o of rows.values()) if (o.book === r.book && typeof o.meta?.market === "string" && !banded.has(o.meta.market)) cols.add(o.meta.market);
  return cols;
}

/** @type {(r: Row, ctx: GridCtx, at: string, to: unknown) => void} A grid column that names a `place`: the book's settlement, or a location row of the book that builds a place. */
function columnPlaceProblems(r, ctx, at, to) {
  const { rows, out } = ctx;
  if (to === "adventure") return;
  if (typeof to !== "string" || !ROW_ID.test(to) || bookOf(to) !== r.book) {
    out.push(`${at}.place is "adventure" or the id of a row of ${r.book}`);
    return;
  }
  const t = rows.get(to);
  if (!t) out.push(`${at}.place names ${to}, which no row defines`);
  else if (t.kind !== "kind.location") out.push(`${at}.place names ${to}, which builds no place`);
  else if (t.meta?.market !== undefined || t.meta?.place !== undefined) out.push(`${at}.place names ${to}, which binds onto another place and builds none`);
}

/** @type {(r: Row, ctx: GridCtx, col: string, to: unknown) => void} A grid column that pairs (`sameAs`) with a place of a later book; `claimed` maps `${book} ${target}` to the row (and column) that pairs with it. */
function columnSameAsProblems(r, ctx, col, to) {
  const { rows, claimed, out } = ctx;
  const at = `${r.id}: meta.markets.${col}`;
  if (typeof to !== "string" || !ROW_ID.test(to)) {
    out.push(`${at}.sameAs is one row id of another book`);
    return;
  }
  const other = bookOf(to);
  if (other === r.book) out.push(`${at}.sameAs pairs with another book's market, never one of ${r.book}`);
  else {
    const later = laterBook(r.book, other);
    if (later === null) out.push(`${at}: no printing order ranks ${r.book} and ${other}; a pair between them waits until the register records which came first`);
    else if (later !== other) out.push(`${at}.sameAs is declared on the earlier book's grid, and ${other} is earlier than ${r.book}`);
  }
  const problem = pairTargetProblem(rows, to);
  if (problem) out.push(`${at}.sameAs names ${to}, ${problem}`);
  const key = `${r.book} ${to}`;
  if (claimed.has(key)) out.push(`${at}: ${to} is already paired with ${claimed.get(key)}; one place is one row per book`);
  else claimed.set(key, `${r.id} ${col}`);
}

/** @type {(r: Row, ctx: GridCtx) => void} One market grid's `meta.markets`: each column names exactly one of `sameAs` or `place`. */
function gridColumnsProblems(r, ctx) {
  const { rows, out } = ctx;
  const cols = gridMarketKeys(r, rows);
  for (const [col, named] of Object.entries(r.meta.markets)) {
    const at = `${r.id}: meta.markets.${col}`;
    if (!cols.has(col)) out.push(`${at} is no market of the grid`);
    const keys = Object.keys(named ?? {});
    if (keys.length !== 1 || !["sameAs", "place"].includes(keys[0])) out.push(`${at} names exactly one of sameAs or place`);
    else if (named.place !== undefined) columnPlaceProblems(r, ctx, at, named.place);
    else columnSameAsProblems(r, ctx, col, named.sameAs);
  }
}

/**
 * A market grid's columns that say which place they are (`meta.markets`), over
 * every row at once. Each key is one of the grid's own column keys, or a market
 * a row of the book claims that no band of the book's grids prints, and names exactly one of
 * `sameAs` or `place`. `sameAs` pairs the column's market with
 * a place a later book's (`laterBook`) own steps claim (`pairTargetProblem`);
 * the pair is declared on the earlier book's grid for the reason a place pair
 * is, and a later place pairs with one row of a book, the location rows that
 * pair with it counted. `place` is the book's own settlement ("adventure") or
 * a location row of the same book that builds a place.
 * @param {Map<string, Row>} rows
 * @returns {string[]}
 */
export function marketColumnProblems(rows) {
  const out = marketRecordProblems(rows);
  const claimed = new Map([...rows.values()].filter((r) => typeof r.meta?.sameAs === "string").map((r) => [`${r.book} ${r.meta.sameAs}`, r.id]));
  for (const r of rows.values()) {
    const { id } = r;
    const meta = r.meta ?? {};
    if (meta.markets === undefined) continue;
    if (r.kind !== "kind.marketGrid") out.push(`${id}: meta.markets names a market grid's columns; it belongs on a market grid row only`);
    else if (!meta.markets || typeof meta.markets !== "object" || Array.isArray(meta.markets)) out.push(`${id}: meta.markets maps a column key to what it names`);
    else gridColumnsProblems(r, { rows, claimed, out });
  }
  return out;
}

/** @type {(rows: Map<string, Row>, to: string) => string|null} Why a grid column cannot pair with `to`, or null. A pair is found by the id the later book's step claims the place under, so `to` is that id: a market's (`<book>.mkt<n>`), which its record, a location row naming it (`meta.market`) or its grid alone prints, or the row's own id for a location that builds a place. A market a grid column lands on a place, and a location bound onto a market or a settlement, are claimed under another id. */
function pairTargetProblem(rows, to) {
  const t = rows.get(to);
  if (t?.kind === "kind.marketRecord") return t.meta?.place === undefined ? null : "which binds onto its book's settlement and builds no market to pair";
  if (t?.kind === "kind.location") {
    if (t.meta?.market !== undefined) return `which is claimed as its market; pair with ${bookOf(to)}.${t.meta.market}`;
    return t.meta?.place === undefined ? null : "which binds onto its book's settlement and builds no place to pair";
  }
  if (t) return "which is no market record or place";
  const book = bookOf(to);
  const key = to.slice(book.length + 1);
  const ofBook = [...rows.values()].filter((r) => r.book === book);
  const lands = ofBook.find((r) => r.kind === "kind.marketGrid" && r.meta?.markets?.[key]?.place !== undefined);
  if (lands) return `which ${lands.id} lands on ${lands.meta.markets[key].place}; pair with that place`;
  if (ofBook.some((r) => r.kind === "kind.location" && r.meta?.market === key && r.meta.place === undefined)) return null;
  if (ofBook.some((r) => r.kind === "kind.marketGrid" && marketKeysOf(r).has(key))) return null;
  return "which no row defines";
}

/** @type {(r: Row) => Set<string>} A market grid's market keys: its columns where it is transposed, else its row bands. */
const marketKeysOf = (r) =>
  new Set(Object.values(r.assists?.grids ?? {}).flatMap((g) => (g?.transpose ? g?.cols : g?.rowBands) ?? []).map((b) => b.key));

/** @type {(errataIds: Set<string>, id: unknown, at: string, out: string[]) => void} A `meta` key naming an erratum: pushes when `errataIds` does not define it. */
function knownErratum(errataIds, id, at, out) {
  if (typeof id !== "string" || !errataIds.has(id)) out.push(`${at} names ${JSON.stringify(id)}, which ERRATA.md does not define`);
}

/** @type {(rows: Map<string, Row>) => {banded: Map<string, Set<string>>, claimed: Map<string, Set<string>>}} Every market key a grid of each book bands (`banded`) and every one a row of it claims (`claimed`), by book. */
function marketKeyIndex(rows) {
  const banded = new Map();
  const claimed = new Map();
  const into = (map, book) => map.get(book) ?? map.set(book, new Set()).get(book);
  for (const r of rows.values()) {
    if (r.kind === "kind.marketGrid") for (const k of marketKeysOf(r)) into(banded, r.book).add(k);
    if (typeof r.meta?.market === "string") into(claimed, r.book).add(r.meta.market);
  }
  return { banded, claimed };
}

/** @type {(r: Row, index: {banded: Map<string, Set<string>>, claimed: Map<string, Set<string>>}, errataIds: Set<string>, out: string[]) => void} A market grid's `meta.errata`: each corrected market is the grid's own, or one a row of the book claims. */
function gridErrataProblems(r, index, errataIds, out) {
  const { id } = r;
  const meta = r.meta ?? {};
  if (r.kind !== "kind.marketGrid") out.push(`${id}: meta.errata names a market grid's corrected markets; it belongs on a market grid row only`);
  else if (!meta.errata || typeof meta.errata !== "object" || Array.isArray(meta.errata)) out.push(`${id}: meta.errata maps a market key to an erratum id`);
  else {
    const own = marketKeysOf(r);
    for (const [market, erratum] of Object.entries(meta.errata)) {
      const at = `${id}: meta.errata.${market}`;
      knownErratum(errataIds, erratum, at, out);
      if (own.has(market)) continue;
      if (index.banded.get(r.book)?.has(market)) out.push(`${at} is a market another grid of ${r.book} bands`);
      else if (!index.claimed.get(r.book)?.has(market)) out.push(`${at} is no market of the grid, and no row of ${r.book} claims it`);
    }
  }
}

/** @type {(r: Row, key: string, errataIds: Set<string>, out: string[]) => void} A market record's `meta.<key>` erratum id (`gridClassErratum`, `familiesErratum`). */
function recordErratumProblems(r, key, errataIds, out) {
  if (r.meta?.[key] === undefined) return;
  if (r.kind !== "kind.marketRecord") out.push(`${r.id}: meta.${key} belongs on a market record only`);
  else knownErratum(errataIds, r.meta[key], `${r.id}: meta.${key}`, out);
}

/**
 * The printing errors a book's market rows declare, each by an id
 * `docs/importer/ERRATA.md` holds. A grid's `meta.errata` names the markets whose figures the module
 * reads from a band other than the one printed beside the name: a market of
 * the grid, or one a row of the book claims (`meta.market`) whose figures no
 * band of any of its grids holds. A record's `meta.gridClassErratum` says the
 * grid's class for its row is the misprint, so the two are not a conflict, and
 * its `meta.familiesErratum` says the record's own family count is.
 * @param {Map<string, Row>} rows every register row, by id
 * @param {Set<string>} errataIds the ids `ERRATA.md` defines
 * @returns {string[]}
 */
export function erratumProblems(rows, errataIds) {
  const out = [];
  const index = marketKeyIndex(rows);
  for (const r of rows.values()) {
    const meta = r.meta ?? {};
    if (meta.errata !== undefined) gridErrataProblems(r, index, errataIds, out);
    recordErratumProblems(r, "gridClassErratum", errataIds, out);
    recordErratumProblems(r, "familiesErratum", errataIds, out);
  }
  return out;
}

/**
 * The erratum ids an `ERRATA.md` defines: each entry opens with a level-two
 * heading that is its id alone, so its anchor is the id.
 * @param {Scalar|null} markdown
 * @returns {Set<string>}
 */
export const errataIdsOf = (markdown) =>
  new Set([...String(markdown ?? "").matchAll(/^##[ \t]+([a-z0-9]+(?:-[a-z0-9]+)*)[ \t]*$/gm)].map((m) => m[1]));

/** @type {(e: Entry, out: string[]) => void} `meta.revisedBy` of a row: the row id of a later printing. */
function revisedByProblems(e, out) {
  const { id = "?" } = e;
  const meta = e.meta ?? {};
  const to = meta.revisedBy;
  if (typeof to !== "string" || !ROW_ID.test(to)) out.push(`${id}: meta.revisedBy is the row id of a later printing`);
  else if (laterBook(e.book, bookOf(to)) !== bookOf(to)) out.push(`${id}: meta.revisedBy names ${to}, and ${bookOf(to)} is not a later printing than ${e.book}`);
}

/** @type {(e: Entry, out: string[]) => void} The single-valued kind-bound keys: `meta.actor`, `meta.gateToll`, `meta.treasureTax`, `meta.edition`. */
function oneValueMetaProblems(e, out) {
  const { id = "?", meta = {} } = e;
  if (meta.actor !== undefined) {
    if (e.kind !== "kind.npc") out.push(`${id}: meta.actor belongs on an npc row only`);
    else if (meta.actor !== "character") out.push(`${id}: meta.actor ${JSON.stringify(meta.actor)} is not an actor a person binds to (character)`);
  }
  if (meta.gateToll !== undefined) {
    if (e.kind !== "kind.marketRecord") out.push(`${id}: meta.gateToll belongs on a market record only`);
    else if (meta.gateToll !== "city") out.push(`${id}: meta.gateToll ${JSON.stringify(meta.gateToll)} is not a gate toll a record switches to (city)`);
  }
  if (meta.treasureTax !== undefined && (e.kind !== "kind.marketRecord" || !Number.isInteger(meta.treasureTax?.page) || typeof meta.treasureTax.crop !== "object")) out.push(`${id}: meta.treasureTax gives a market record the page and the crop of its city's picture`);
  if (meta.edition !== undefined) {
    if (e.kind !== "kind.class" && e.kind !== "kind.spell") out.push(`${id}: meta.edition belongs on a class or spell row only`);
    else if (meta.edition !== "acks1") out.push(`${id}: meta.edition ${JSON.stringify(meta.edition)} is not an edition a class or spell is printed in (acks1)`);
  }
}

/**
 * Meta keys one row decides alone. `meta.revisedBy` sends a row's import to a
 * later printing, so it names a row of a book `laterBook` ranks after the
 * row's own. `meta.actor` binds a person to a core character instead of a
 * monster and is read off an npc row only, with the one value "character".
 * `meta.gateToll` switches the market a record binds to the toll of its
 * city's own gate, and is read off a market record only, with the one value
 * "city". `meta.edition` marks a class or spell row as printed in an earlier
 * edition (the one value "acks1") and `meta.convertedBy` names the cookbook id
 * of its ACKS II conversion, which may have no row; it belongs on a row whose
 * `meta.edition` is "acks1".
 * @param {Entry} e
 * @returns {string[]}
 */
export function rowMetaProblems(e) {
  const out = [];
  const { id = "?" } = e;
  const meta = e.meta ?? {};
  if (meta.revisedBy !== undefined) revisedByProblems(e, out);
  oneValueMetaProblems(e, out);
  out.push(...typedFigureProblems(e));
  if (meta.convertedBy !== undefined) {
    // The conversion's row need not exist: a Judge's own guide supplies it at import.
    if (meta.edition !== "acks1") out.push(`${id}: meta.convertedBy belongs on a class row whose meta.edition is acks1`);
    else if (typeof meta.convertedBy !== "string" || !/^def\.class\.[A-Za-z0-9]+$/.test(meta.convertedBy)) out.push(`${id}: meta.convertedBy is the cookbook id of the ACKS II conversion (def.class.<name>)`);
  }
  return out;
}

/** What a row types that only its page may say: a menu row's roll band, name and cost, and a class's Intellect bonus. */
function typedFigureProblems(/** @type {Entry} */ e) {
  const { template, class: spec } = /** @type {{template?: {menu?: {rows?: Record<string, {as?: string}|undefined>[]}}, class?: object}} */ (e);
  const typed = (template?.menu?.rows ?? []).flatMap((row, i) => ["min", "max", "label", "cost"].filter((key) => row[key] !== undefined && !row[key].as).map((key) => `menu row ${i}'s ${key}`));
  if (spec && "templatesAssumeIntBonus" in spec) typed.push("templatesAssumeIntBonus");
  return typed.map((what) => `${e.id}: ${what} is typed; state the place the page prints it`);
}

/**
 * What is wrong with a class row's `profList.spans` and `profList.moreSpans`, the proficiency list stated
 * by position (the second, the continuation the page turns the list over into): a list of entries, each a
 * `name` and optionally a `selection` and a `rank` as `[from, to]` pairs of whole numbers, and optionally a
 * `ref` that is a definition id, or `unresolved: true` where the library holds no entry the name answers
 * to (never with a `ref`). A span ships no word; the compiler proves what each one holds.
 * @param {Entry} e a register row
 * @returns {string[]}
 */
export function profListSpanProblems(e) {
  const id = e.id ?? "?";
  const out = [];
  for (const key of ["spans", "moreSpans"]) {
    const spans = e.class?.profList?.[key];
    if (spans === undefined) continue;
    if (e.kind !== "kind.class") return [`${id}: profList.${key} belongs on a class row only`];
    if (!Array.isArray(spans) || spans.length === 0) {
      out.push(`${id}: profList.${key} is a non-empty list of entries`);
      continue;
    }
    if (key === "moreSpans" && !e.class.profList.spans) out.push(`${id}: profList.moreSpans continues profList.spans, which the row does not state`);
    const pair = (p) => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isInteger(n) && n >= 0) && p[0] < p[1];
    spans.forEach((s, i) => {
      for (const field of ["name", "selection", "rank"]) {
        if (s?.[field] === undefined && field !== "name") continue;
        if (!pair(s?.[field])) out.push(`${id}: profList.${key} entry ${i} ${field} is a [from, to] pair of whole numbers`);
      }
      if (s?.ref !== undefined && !/^def\.[a-z]+\.[A-Za-z0-9-]+$/.test(String(s.ref))) out.push(`${id}: profList.${key} entry ${i} ref is a definition id`);
      if (s?.unresolved !== undefined && (s.unresolved !== true || s.ref !== undefined)) out.push(`${id}: profList.${key} entry ${i} unresolved is true and carries no ref`);
    });
  }
  return out;
}

/**
 * The kinds that carry no printed word in their label or id: each row is named `<label> <n>` with the id
 * `<book>.<stem><n>`, and anchors by hash, or not at all where it is geometry other rows locate.
 */
export const ORDINAL_KINDS = Object.freeze({
  "kind.pregen": { label: "PC", stem: "pc", anchor: "hash" },
  "kind.prose": { label: "Prose", stem: "prose", anchor: "hash" },
  "kind.adventureItem": { label: "Item", stem: "item", anchor: "hash" },
  "kind.door": { label: "Door", stem: "door", anchor: "hash" },
  "kind.sceneLink": { label: "Link", stem: "link", anchor: "none" },
  "kind.terrainKey": { label: "Terrain key", stem: "terrainKey", anchor: "none" },
  "kind.routeKey": { label: "Route key", stem: "routeKey", anchor: "none" },
  "kind.tradeRoute": { label: "Trade route", stem: "tradeRoute", anchor: "none" },
  "kind.domainRecord": { label: "Domain", stem: "dom", anchor: "hash" },
});

/** @type {(e: Entry, id: string, bookId: string, idN: string|undefined, out: string[]) => void} A magic item's name and its anchor: an "Item <n>" row anchors by hash, any other by display or hash. */
function magicItemNameProblems(e, id, bookId, idN, out) {
  const name = String(e.name ?? "");
  const neutral = /^Item (\d+)$/.exec(name)?.[1];
  if (neutral !== undefined) {
    if (idN && neutral !== idN) out.push(`${id}: a row named "Item ${neutral}" has the id "${bookId}.item${neutral}"`);
    if (e.anchor?.hash === undefined) out.push(`${id}: an "Item <n>" row anchors by hash, never by its printed words`);
    if (e.named !== undefined) out.push(`${id}: an "Item <n>" row is not a cleared name and carries no "named"`);
    return;
  }
  if (/\d/.test(name)) out.push(`${id}: a name with a digit in it is a figure, so the row is "Item <n>"`);
  if (typeof e.named !== "string" || !e.named) out.push(`${id}: a row with its common name carries "named", the date a reviewer cleared it`);
  const hasDisplay = e.anchor?.display !== undefined;
  if (hasDisplay && e.anchor.display !== name) out.push(`${id}: a cleared row's display anchor is its name`);
  if (!hasDisplay && e.anchor?.hash === undefined) out.push(`${id}: a cleared row anchors by display, or by hash where the display anchor failed`);
}

/** @type {(pages: unknown) => boolean} Whether `pages` lists every page of an entry, ascending and contiguous. */
const isContiguousPages = (pages) => Array.isArray(pages) && pages.length > 0 && pages.every((p, i) => Number.isInteger(p) && (i === 0 || p === pages[i - 1] + 1));

/** @type {(id: string, keys: unknown, out: string[]) => void} A magic item's `alsoKeys`: distinct non-empty keys. */
function alsoKeysProblems(id, keys, out) {
  if (!Array.isArray(keys) || keys.some((k) => typeof k !== "string" || !k)) out.push(`${id}: alsoKeys is a list of keys`);
  else if (new Set(keys).size !== keys.length) out.push(`${id}: alsoKeys lists a key twice`);
}

/**
 * A magic-item row (`kind.magicItem`). Its id is `<book>.item<n>`. A heading
 * that holds a figure or a proper name ships `Item <n>`, with the same n as
 * the id and an `anchor.hash`; any other ships its common name, which holds no
 * digit, with the reviewer's `named` date, anchored by display (the name
 * itself) or, where the display anchor failed, by hash. `meta.category` is in
 * `categories`; `pages` lists every page of the entry, ascending and
 * contiguous; `values` is a list, empty where the header's figures are not the
 * entry's own; `alsoKeys` are distinct non-empty keys.
 * @param {Entry} e the row
 * @param {string} bookId the book's directory
 * @param {readonly string[]} categories the category vocabulary
 */
export function magicItemProblems(e, bookId, categories) {
  const out = [];
  const id = e.id ?? "?";
  const idN = new RegExp(`^${bookId}\\.item(\\d+)$`).exec(id)?.[1];
  if (!idN) out.push(`${id}: a magic item's id is "${bookId}.item<n>"`);
  magicItemNameProblems(e, id, bookId, idN, out);
  if (!categories.includes(e.meta?.category)) out.push(`${id}: meta.category ${JSON.stringify(e.meta?.category)} is not a magic-item category (${categories.join("|")})`);
  if (!isContiguousPages(e.pages)) out.push(`${id}: pages lists every page of the entry, ascending and contiguous`);
  if (e.values !== undefined && !Array.isArray(e.values)) out.push(`${id}: values is a list of locators, empty where the header's figures are not the entry's own`);
  if (e.alsoKeys !== undefined) alsoKeysProblems(id, e.alsoKeys, out);
  return out;
}

/**
 * Over every row at once: an `alsoKey` is the key of one row's spelling in a
 * table, so it names one row of its book, and neither another row's `alsoKey`
 * nor another row's own heading hash.
 * @param {Map<string, Row>} rows
 * @returns {string[]}
 */
export function magicItemKeyProblems(rows) {
  const out = [];
  const owner = new Map(); // "<book> <key>" -> the row id that claimed it
  const claim = (row, key) => {
    const at = `${row.book ?? bookOf(row.id)} ${key}`;
    if (owner.has(at) && owner.get(at) !== row.id) out.push(`${row.id}: key ${key} also names ${owner.get(at)}`);
    else owner.set(at, row.id);
  };
  const items = [...rows.values()].filter((r) => r.kind === "kind.magicItem");
  for (const r of items) if (r.anchor?.hash !== undefined) claim(r, String(r.anchor.hash));
  for (const r of items) for (const key of Array.isArray(r.alsoKeys) ? r.alsoKeys : []) claim(r, String(key));
  return out;
}

/**
 * The magic items a later book reprints, over every row at once. An item's
 * `meta.revisedBy` names the row of the later printing the import defers to,
 * and that row is a magic item (`kind.magicItem`) of a later book
 * (`rowMetaProblems` holds the printing order, `supersedes` included) that is
 * built as the same core type (`coreTypeOf` maps a category to it), so the one
 * document can stand for both. A later row is named by one row of each earlier
 * book, never two: two rows folded into one document would lose one.
 * @param {Map<string, Row>} rows id -> row
 * @param {(category: string) => string} coreTypeOf the core item type a category is built as
 * @returns {string[]}
 */
export function magicItemPairProblems(rows, coreTypeOf) {
  const out = [];
  const claimed = new Map(); // `${book} ${target}` -> first row id
  for (const r of rows.values()) {
    const to = r.kind === "kind.magicItem" ? r.meta?.revisedBy : undefined;
    if (to === undefined) continue;
    const t = typeof to === "string" ? rows.get(to) : null;
    if (!t) {
      out.push(`${r.id}: meta.revisedBy names ${to}, which no row defines`);
      continue;
    }
    if (t.kind !== "kind.magicItem") out.push(`${r.id}: meta.revisedBy names ${to}, which is no magic item`);
    else if (coreTypeOf(r.meta?.category) !== coreTypeOf(t.meta?.category)) {
      out.push(`${r.id}: meta.revisedBy names ${to}, which is built as another core type (${coreTypeOf(t.meta?.category)}, not ${coreTypeOf(r.meta?.category)})`);
    }
    const key = `${r.book} ${to}`;
    if (claimed.has(key)) out.push(`${r.id}: ${to} is already named by ${claimed.get(key)}; one printing's item is one row of each earlier book`);
    else claimed.set(key, r.id);
  }
  return out;
}

/**
 * A row of an `ORDINAL_KINDS` kind against its label, id and anchor rule.
 * @param {Entry} e
 * @param {string} bookId
 * @returns {string[]}
 */
export function ordinalProblems(e, bookId) {
  const rule = ORDINAL_KINDS[e.kind];
  if (!rule) return [];
  const out = [];
  const id = e.id ?? "?";
  const n = new RegExp(`^${rule.label} (\\d+)$`).exec(e.name ?? "")?.[1];
  if (!n) out.push(`${id}: a ${e.kind.slice(5)} row is named "${rule.label} <n>"`);
  else if (id !== `${bookId}.${rule.stem}${n}`) out.push(`${id}: a row named "${rule.label} ${n}" has the id "${bookId}.${rule.stem}${n}"`);
  if (rule.anchor === "hash" && e.anchor?.hash === undefined) out.push(`${id}: a ${e.kind.slice(5)} row anchors by hash, never by its printed words`);
  if (rule.anchor === "none" && e.anchor !== undefined) out.push(`${id}: a ${e.kind.slice(5)} row has no text anchor; its scenes locate it`);
  return out;
}

/** The grids a domain record may author, each optional. */
export const DOMAIN_GRIDS = Object.freeze(["facts", "counts", "structures", "totals", "revenue", "expenses", "morale", "vassals"]);
/** The grids whose rows are keyed by authored bands, and the key stem of each. */
const DOMAIN_BANDED = Object.freeze({ structures: "s", vassals: "v" });
const BOX_KEYS = ["x0", "x1", "y0", "y1"];
/** @type {(b: unknown) => boolean} isBox */
const isBox = (b) => Boolean(b) && typeof b === "object" && BOX_KEYS.every((k) => typeof b[k] === "number") && b.x0 < b.x1 && b.y0 < b.y1;

/** @type {(e: Entry, id: string, out: string[]) => void} A domain record's page, market and the boxes its `assists` carry. */
function domainAssistProblems(e, id, out) {
  if (!/^mkt\d+$/.test(String(e.meta?.market ?? ""))) out.push(`${id}: a domain record's meta.market is the "mkt<n>" it stands on`);
  if (e.pages?.length !== 1) out.push(`${id}: a domain record reads one page`);
  const a = e.assists ?? {};
  if (!isBox(a.nameBox)) out.push(`${id}: a domain record needs assists.nameBox {x0, x1, y0, y1}`);
  if (a.nameJoinSpace !== undefined && !(Array.isArray(a.nameJoinSpace) && a.nameJoinSpace.every(Number.isInteger))) out.push(`${id}: assists.nameJoinSpace is a list of run indexes`);
  if (a.notes !== undefined && !(Array.isArray(a.notes) && a.notes.every(isBox))) out.push(`${id}: assists.notes is a list of boxes, one a paragraph`);
}

/** @type {(at: string, g: Bag|undefined, out: string[]) => void} The label and columns of one domain grid (`at` names it in a message). */
function domainGridColumnProblems(at, g, out) {
  if (!g?.label || typeof g.label.x0 !== "number" || typeof g.label.x1 !== "number") out.push(`${at} needs a label span {x0, x1}`);
  const cols = Array.isArray(g?.cols) ? g.cols : [];
  if (!cols.length) out.push(`${at} needs cols`);
  for (const c of cols) {
    if (!/^[a-z][A-Za-z0-9]*$/.test(String(c?.key ?? "")) || typeof c.x0 !== "number" || typeof c.x1 !== "number" || c.pattern !== "raw") out.push(`${at}: a column is {key, x0, x1, pattern: "raw"}`);
  }
}

/** @type {(at: string, g: Bag|undefined, stem: string, out: string[]) => Set<unknown>} The authored bands of a banded domain grid, keyed `<stem><n>`; returns the band keys it holds. */
function domainBandProblems(at, g, stem, out) {
  const bands = Array.isArray(g?.rowBands) ? g.rowBands : [];
  if (!bands.length) out.push(`${at} needs rowBands`);
  const seen = new Set();
  for (const b of bands) {
    if (!new RegExp(`^${stem}\\d+$`).test(String(b?.key ?? "")) || typeof b.y0 !== "number" || typeof b.y1 !== "number" || b.y0 >= b.y1) out.push(`${at}: a band is {key "${stem}<n>", y0, y1}`);
    else if (seen.has(b.key)) out.push(`${at}: band ${b.key} is written twice`);
    seen.add(b?.key);
  }
  return seen;
}

/** @type {(e: Entry, name: string, g: Bag|undefined, keysOf: Record<string, Set<unknown>>, out: string[]) => void} One entry of a domain record's `assists.grids`; `keysOf` collects the band keys of each banded grid. */
function domainGridProblems(e, name, g, keysOf, out) {
  const at = `${e.id ?? "?"}: assists.grids.${name}`;
  if (!DOMAIN_GRIDS.includes(name)) {
    out.push(`${at} is not a domain grid (${DOMAIN_GRIDS.join("|")})`);
    return;
  }
  if (g?.page !== e.pages?.[0]) out.push(`${at}.page is the row's own page`);
  if (!isBox(g?.box)) out.push(`${at} needs a box`);
  domainGridColumnProblems(at, g, out);
  const stem = DOMAIN_BANDED[name];
  if (stem) keysOf[name] = domainBandProblems(at, g, stem, out);
  else if (g?.rowBands !== undefined) out.push(`${at} has no bands`);
}

/** @type {(d: unknown, id: string, bookId: string, keysOf: Record<string, Set<unknown>>, out: string[]) => void} A domain record's `domain` block: its ruler and the domain row each vassal band names. */
function domainBlockProblems(d, id, bookId, keysOf, out) {
  if (!d || typeof d !== "object" || Array.isArray(d)) {
    out.push(`${id}: domain is a block {ruler, vassals}`);
    return;
  }
  for (const k of Object.keys(d)) if (!["ruler", "vassals", "note"].includes(k)) out.push(`${id}: domain has an unknown key "${k}"`);
  const idOk = (v) => typeof v === "string" && ROW_ID.test(v) && bookOf(v) === bookId;
  if (d.ruler !== undefined && !idOk(d.ruler)) out.push(`${id}: domain.ruler is an entry id of this book`);
  if (d.vassals === undefined) return;
  if (!d.vassals || typeof d.vassals !== "object" || Array.isArray(d.vassals)) {
    out.push(`${id}: domain.vassals maps a vassal band to a domain row id`);
    return;
  }
  for (const [key, to] of Object.entries(d.vassals)) {
    if (!keysOf.vassals?.has(key)) out.push(`${id}: domain.vassals names band "${key}", which the vassals grid does not author`);
    if (!idOk(to) || to === id) out.push(`${id}: domain.vassals.${key} is ANOTHER domain row of this book`);
  }
}

/**
 * A domain record (`kind.domainRecord`) against its own rules. The row names
 * the market it stands on (`meta.market`, "mkt<n>"), its ruler and its
 * vassals BY ID in a `domain` block, and ships geometry for the page's grids:
 * a nameBox the heading is proved in, optional `notes` boxes (one a
 * paragraph) and `grids`, each of the `DOMAIN_GRIDS` over this row's page
 * with raw cells, the structure and vassal grids banded `s<n>` and `v<n>`.
 * A vassal key must be a band of the vassals grid. What the ids name is held
 * against every row by the lint, since only it sees them all.
 * @param {Entry} e
 * @param {string} bookId
 * @returns {string[]}
 */
export function domainProblems(e, bookId) {
  const out = [];
  const id = e.id ?? "?";
  domainAssistProblems(e, id, out);
  const keysOf = {};
  const grids = e.assists?.grids;
  if (grids !== undefined && (!grids || typeof grids !== "object" || Array.isArray(grids))) out.push(`${id}: assists.grids maps a grid name to its geometry`);
  else for (const [name, g] of Object.entries(grids ?? {})) domainGridProblems(e, name, g, keysOf, out);
  if (e.domain !== undefined) domainBlockProblems(e.domain, id, bookId, keysOf, out);
  return out;
}

/**
 * A prepared party, over every row at once. A pregen's `meta.group` is absent
 * or "Party <n>", never a printed name, and each such group is introduced by a
 * prose row of the same book whose `meta.title` is the same string: the
 * Adventure's journal carries that row as the party's page.
 * @param {Map<string, Row>} rows
 * @returns {string[]}
 */
export function partyProblems(rows) {
  const out = [];
  const introduced = new Set();
  for (const r of rows.values()) {
    if (r.kind === "kind.prose" && typeof r.meta?.title === "string") introduced.add(`${r.book} ${r.meta.title}`);
  }
  for (const r of rows.values()) {
    if (r.kind !== "kind.pregen" || r.meta?.group === undefined) continue;
    const group = r.meta.group;
    if (typeof group !== "string" || !/^Party \d+$/.test(group)) out.push(`${r.id}: a pregen's meta.group is "Party <n>", never a printed name`);
    else if (!introduced.has(`${r.book} ${group}`)) out.push(`${r.id}: ${group} has no prose row of ${r.book} titled "${group}"`);
  }
  return out;
}

/**
 * A region's keyed site. A site its page keys by number anchors by that
 * number (checked with every number-anchored row); a site printed under a
 * run-in title anchors by hash with `as: "runin"` and is labelled and
 * identified by its ordinal, `Site <n>` and `<book>.site<n>`.
 * @param {Entry} e
 * @param {string} bookId
 * @returns {string[]}
 */
export function siteProblems(e, bookId) {
  if (e.anchor?.number !== undefined) return [];
  const id = e.id ?? "?";
  if (e.anchor?.hash === undefined || e.anchor.as !== "runin") {
    return [`${id}: a keyed site anchors by its key number, or by hash with as "runin" where its page prints a title, never by its printed words`];
  }
  const n = /^Site (\d+)$/.exec(e.name ?? "")?.[1];
  if (!n) return [`${id}: a site anchored by hash is named "Site <n>"`];
  return id === `${bookId}.site${n}` ? [] : [`${id}: a site named "Site ${n}" has the id "${bookId}.site${n}"`];
}

/** @type {(id: string, a: Assists, out: string[]) => void} A lair's name-cell and number-cell boxes; it carries no name span. */
function lairBoxProblems(id, a, out) {
  if (!isBox(a.anchorBox)) out.push(`${id}: a lair needs assists.anchorBox {x0, x1, y0, y1} over its name cell`);
  if (!isBox(a.numberBox)) out.push(`${id}: a lair needs assists.numberBox {x0, x1, y0, y1} over its number cell`);
  if (a.nameSpan !== undefined) out.push(`${id}: a lair is named by its name cell, not by a name span`);
}

/** @type {(id: string, a: Assists, out: string[]) => void} A settlement's `assists.nameSpan`: the box of the runs its name stands in, their hash and the name's span inside it. */
function settlementSpanProblems(id, a, out) {
  const s = a.nameSpan;
  if (!isBox(s?.box)) out.push(`${id}: assists.nameSpan needs a box {x0, x1, y0, y1} over the runs its name stands in`);
  if (typeof s?.hash !== "string" || !s.hash) out.push(`${id}: assists.nameSpan needs the hash of its box's text`);
  if (!Array.isArray(s?.at) || s.at.length !== 2 || !s.at.every(Number.isInteger) || s.at[0] < 0 || s.at[0] >= s.at[1]) out.push(`${id}: assists.nameSpan.at is a [from, to] range of its box's text`);
  if (a.anchorBox !== undefined || a.numberBox !== undefined) out.push(`${id}: a settlement is named by a name span, not by a name cell`);
}

/**
 * A place a region map draws and no gazetteer describes (a row of the "Region —
 * Map places" group), labelled and identified by its ordinal, never by its
 * printed name, and anchored by the hash of its name. A lair is a row of a table:
 * `Lair <n>`, `<book>.lair<n>`, with `assists.anchorBox` over its name cell and
 * `assists.numberBox` over the number beside it. A settlement's name stands in
 * running text: `Settlement <n>`, `<book>.settlement<n>`, with
 * `assists.nameSpan` (the box of the runs the name stands in, the hash of their
 * text and the span of the name inside it).
 * @param {Entry} e the row
 * @param {string} bookId the book the row's directory names
 * @returns {string[]}
 */
export function mapPlaceProblems(e, bookId) {
  const id = e.id ?? "?";
  const a = e.assists ?? {};
  const out = [];
  if (!Array.isArray(e.pages) || e.pages.length !== 1) out.push(`${id}: a map place stands on one page`);
  const name = String(e.name ?? "");
  const kinds = [["Lair ", "lair"], ["Settlement ", "settlement"]];
  const [stem, idStem] = kinds.find(([label]) => name.startsWith(label)) ?? [];
  const n = stem ? name.slice(stem.length) : "";
  if (!stem || !/^\d+$/.test(n)) out.push(`${id}: a map place is named "Lair <n>" or "Settlement <n>", never by its printed name`);
  else if (id !== `${bookId}.${idStem}${n}`) out.push(`${id}: a place named "${stem}${n}" has the id "${bookId}.${idStem}${n}"`);
  if (e.anchor?.hash === undefined || e.anchor.number !== undefined) out.push(`${id}: a map place anchors by the hash of its name alone, never by its printed words`);
  if (stem === "Lair ") lairBoxProblems(id, a, out);
  else settlementSpanProblems(id, a, out);
  return out;
}

/** The keys a scene link's block, and each of its ends, may carry. */
const LINK_KEYS = new Set(["mode", "ends", "both", "confirm", "note"]);
const END_KEYS = new Set(["scene", "box", "band", "level", "place", "secret", "note"]);
/** How far apart, in page points, the boxes of a level link's ends may sit once each is carried to the first storey. */
const LEVEL_BOX_SLACK = 0.5;

/** @type {(scene: Scene|undefined, level: number) => Crop|undefined} The page corner of storey `level` of a scene extraction: its crop's for 0, else that `levels` corner. */
const storeyCorner = (scene, level) => (level ? scene?.levels?.[level - 1] : scene?.crop);
/** How a link moves a token: to another scene, to another level of one the player picks, or straight on over a stair two levels share. */
export const LINK_MODES = Object.freeze(["teleport", "level", "stair"]);

/**
 * A book's lone region maps (`isRegionExtraction`) among every row (`rows`: id
 * -> row): one at most. A grid plan that names no place reads as the region's
 * map and would stand on the region's place, so a second is a plan missing its
 * `place`. A region output and the pictures that are its inputs are not lone
 * maps and are skipped: `regionInputProblems` holds them.
 * @param {Map<string, Entry>} rows
 * @returns {string[]}
 */
export function regionMapProblems(rows) {
  const out = [];
  const first = new Map(); // book -> the first region map's id
  for (const r of rows.values()) {
    if (r.kind !== "kind.scene" || !isRegionExtraction(r.scene) || isRegionOutput(r.scene) || isRegionInput(r.scene)) continue;
    const book = r.book ?? bookOf(r.id);
    if (!first.has(book)) first.set(book, r.id);
    else out.push(`${r.id}: a grid map that names no place is ${book}'s region map, and ${first.get(book)} already is one; a plan names the place it draws (scene.place)`);
  }
  return out;
}

/** How far a picture's drawn cell may differ in aspect from the output's, as a share. Corners and flats swapped is about 13%. */
const REGION_ASPECT_SLACK = 0.05;
/** How far an anchor point may sit from a cell centre of its lattice, in cells. */
const REGION_ANCHOR_SLACK = 0.1;
/** How far a placed crop may lie off the output's frame, and the frame beyond the placed crops' union, in cells. */
const REGION_FRAME_SLACK = 0.5;
/** How far a picture's placed window may lie outside its placed crop, in page points: float noise only. */
const WINDOW_SLACK = 0.01;

/** @type {(v: unknown) => boolean} Whether `v` is an `[x, y]` pair of finite numbers. */
const isPoint = (v) => Array.isArray(v) && v.length === 2 && v.every(isNum);
/** @type {(n: number) => number} A figure to two decimals. */
const fmt = (n) => Math.round(n * 100) / 100;

/** @type {() => Map<string, {id: string, who: string, scene: object, raster: boolean, book?: string}>} The pictures laid on one region output, by id: each scene row whose `scene.inputOf` names it, and each of its `rasters` as a picture whose crop is the file (`raster: true`, no `window`). */
function outputMembers(scenes, output, rasters) {
  const members = new Map();
  for (const r of scenes) {
    if (isRegionInput(r.scene) && r.scene.inputOf === output.id) members.set(r.id, { id: r.id, who: r.id, scene: r.scene, raster: false, book: r.book });
  }
  for (const entry of Array.isArray(output.scene.rasters) ? output.scene.rasters : []) {
    if (!entry || typeof entry.key !== "string") continue;
    const file = rasters?.[entry.source]?.files?.[entry.file];
    const crop = file ? { x: 0, y: 0, w: file.width, h: file.height } : undefined;
    members.set(entry.key, { id: entry.key, who: `${output.id}: raster ${entry.key}`, scene: { grid: entry.grid, anchor: entry.anchor, crop }, raster: true });
  }
  return members;
}

/** @type {() => boolean} Whether a picture of a region output can be held to its lattice. A raster entry states no lattice of its own, only its box and anchor. */
function usableMember(m) {
  const sc = m.scene;
  return m.raster
    ? Boolean(sc.crop) && sc.grid?.box?.w > 0 && sc.grid?.box?.h > 0 && isPoint(sc.anchor?.at) && isPoint(sc.anchor?.on)
    : !inputProblems(sc).length && !gridProblems(sc.grid).length;
}

/** @type {(rows: Map<string, Row>, scenes: Row[], out: string[]) => void} Every `inputOf` of a scene row names a region output. */
function inputOfProblems(rows, scenes, out) {
  for (const r of scenes) {
    if (!isRegionInput(r.scene)) continue;
    const to = rows.get(r.scene.inputOf);
    if (to?.kind !== "kind.scene" || !isRegionOutput(to.scene)) out.push(`${r.id}: scene.inputOf names ${r.scene.inputOf}, which is no region output`);
  }
}

/** @type {(o: Row, members: Map<string, Member>, out: string[]) => void} The output's `show` against the pictures that are its inputs: each is listed and each listed id is one. */
function showProblems(o, members, out) {
  const show = o.scene.show.filter((id) => typeof id === "string");
  for (const id of show) {
    if (!members.has(id)) out.push(`${o.id}: show names ${id}, which is no input of ${o.id} (a picture row whose scene.inputOf names it, or one of its rasters)`);
  }
  for (const m of members.values()) if (!show.includes(m.id)) out.push(`${m.raster ? m.who : `${m.id}:`} is an input of ${o.id}, whose show does not list it`);
}

/** @type {(ctx: OutputCtx, m: Member, lead: string) => void} One picture's grid against the output's: family, drawn-cell aspect, and where its anchor points sit on each lattice. */
function memberGridProblems(ctx, m, lead) {
  const { o, O, out } = ctx;
  const sc = m.scene;
  const aspect = sc.grid.box.w / sc.grid.box.h / (O.grid.box.w / O.grid.box.h);
  if (!m.raster && sc.grid.family !== O.grid.family) out.push(`${lead}: scene.grid.family ${sc.grid.family} is not ${o.id}'s (${O.grid.family})`);
  if (Math.abs(aspect - 1) > REGION_ASPECT_SLACK) out.push(`${lead}: its drawn cell's aspect differs from ${o.id}'s by ${fmt(Math.abs(aspect - 1) * 100)}%, over ${REGION_ASPECT_SLACK * 100}%`);
  if (!m.raster) {
    const own = latticeCell(sc.grid, sc.turn, sc.anchor.at).off;
    if (own > REGION_ANCHOR_SLACK) out.push(`${lead}: anchor.at lies ${fmt(own)} cell from a cell centre of its own lattice, over ${REGION_ANCHOR_SLACK}`);
  }
  const onOff = latticeCell(O.grid, O.turn, sc.anchor.on).off;
  if (onOff > REGION_ANCHOR_SLACK) out.push(`${lead}: anchor.on lies ${fmt(onOff)} cell from a cell centre of ${o.id}'s lattice, over ${REGION_ANCHOR_SLACK}`);
  if (!m.raster && sc.anchor.at[0] === sc.anchor.on[0] && sc.anchor.at[1] === sc.anchor.on[1] && (sc.grid.box.w !== O.grid.box.w || sc.grid.box.h !== O.grid.box.h)) {
    out.push(`${lead}: anchor.at is anchor.on, so the picture is the output's own and carries its grid.box exactly`);
  }
}

/** @type {(ctx: OutputCtx, m: Member, lead: string) => void} One picture's crop, placed on the output, against the output's frame, and its window against its crop; records the placement. */
function memberPlacementProblems(ctx, m, lead) {
  const { o, O, f, slack, placed, out } = ctx;
  const sc = m.scene;
  const crop = placedCrop(sc, O);
  placed.set(m.id, { crop, toRef: inputPlacement(sc, O).toRef });
  if (crop.x < f.x - slack || crop.y < f.y - slack || crop.x + crop.w > f.x + f.w + slack || crop.y + crop.h > f.y + f.h + slack) {
    out.push(`${lead}: its crop, placed on ${o.id}, lies more than half a cell off the frame`);
  }
  if (!sc.window) return;
  const w = placedCrop({ ...sc, crop: sc.window }, O);
  if (w.x < crop.x - WINDOW_SLACK || w.y < crop.y - WINDOW_SLACK || w.x + w.w > crop.x + crop.w + WINDOW_SLACK || w.y + w.h > crop.y + crop.h + WINDOW_SLACK) {
    out.push(`${lead}: its window, placed on ${o.id}, lies outside its placed crop`);
  }
}

/** @type {(ctx: OutputCtx) => void} The output's frame against the union of its pictures' placed crops: it exceeds it by no more than half a cell a side. */
function frameGapProblems(ctx) {
  const { o, f, slack, flats, placed, out } = ctx;
  if (!placed.size) return;
  const crops = [...placed.values()].map((p) => p.crop);
  const sides = {
    left: Math.min(...crops.map((c) => c.x)) - f.x, top: Math.min(...crops.map((c) => c.y)) - f.y,
    right: f.x + f.w - Math.max(...crops.map((c) => c.x + c.w)), bottom: f.y + f.h - Math.max(...crops.map((c) => c.y + c.h)),
  };
  for (const [side, gap] of Object.entries(sides)) {
    if (gap > slack) out.push(`${o.id}: its frame exceeds its pictures' placed crops by ${fmt(gap / flats)} cell at the ${side}, over ${REGION_FRAME_SLACK}`);
  }
}

/** @type {(ctx: OutputCtx) => void} Every picture of the output held to its lattice, in `members` order. */
function membersProblems(ctx) {
  const { members, registry, out } = ctx;
  for (const m of members.values()) {
    if (!usableMember(m)) continue;
    const lead = m.raster ? m.who : m.id;
    memberGridProblems(ctx, m, lead);
    memberPlacementProblems(ctx, m, lead);
    if (m.raster || Number.isInteger(registry?.[m.book]?.seriesOrder)) continue;
    for (const k of ["country", "routes"]) {
      if (m.scene[k] !== undefined) out.push(`${lead}: scene.${k} is not an input picture's; an input states its geometry and places only`);
    }
  }
}

/** @type {(ctx: OutputCtx, a: Member, pl: NonNullable<Place>, twin: string) => void} A place on picture `a` that is the same place as one on another picture of the output: both points stand in one cell. */
function twinPlaceProblems(ctx, a, pl, twin) {
  const { o, O, members, placed, out } = ctx;
  const cellOf = (m, p) => latticeCell(O.grid, O.turn, placed.get(m.id).toRef(p));
  for (const b of members.values()) {
    if (b === a || b.raster || !placed.has(b.id)) continue;
    const other = (Array.isArray(b.scene.places) ? b.scene.places : []).find((x) => x?.id === twin);
    if (!other || !isPoint(other.at)) continue;
    const ca = cellOf(a, pl.at);
    const cb = cellOf(b, other.at);
    if (ca.q !== cb.q || ca.r !== cb.r) out.push(`${a.id}: ${pl.id} and ${twin} are one place and stand in different cells of ${o.id}'s lattice (${ca.q},${ca.r} and ${cb.q},${cb.r})`);
  }
}

/** @type {(ctx: OutputCtx) => void} The places of each picture that another picture of the output also draws. */
function twinProblems(ctx) {
  const { rows, members } = ctx;
  for (const a of members.values()) {
    if (a.raster || !ctx.placed.has(a.id)) continue;
    for (const pl of Array.isArray(a.scene.places) ? a.scene.places : []) {
      const twin = placeTwinOf(rows, rows.get(pl?.id));
      if (typeof twin !== "string" || !isPoint(pl.at)) continue;
      twinPlaceProblems(ctx, a, pl, twin);
    }
  }
}

/** @type {(env: {rows: Map<string, Row>, scenes: Row[], rasters: Rasters, registry: Registry, out: string[]}, o: Row) => void} One region output against its pictures; `env` carries the rows, their scene rows, the raster registry, the book registry and the problem list. */
function outputPicturesProblems(env, o) {
  const { rows, scenes, rasters, registry, out } = env;
  const O = o.scene;
  const outputSound = outputProblems(O, rasters).length === 0;
  const members = outputMembers(scenes, o, rasters);
  showProblems(o, members, out);
  if (!outputSound) return;
  const flats = O.grid.family === "hexCols" ? O.grid.box.h : O.grid.box.w;
  const ctx = { rows, members, o, O, f: O.frame, slack: REGION_FRAME_SLACK * flats, flats, registry, placed: new Map(), out };
  membersProblems(ctx);
  frameGapProblems(ctx);
  twinProblems(ctx);
}

/**
 * The pictures laid on each region output, over every row at once (`rows`: id
 * -> row). Every id in an output's `show` is a picture row whose
 * `scene.inputOf` names the output, or one of its own `rasters` (checked
 * against `rasters`, the raster registry), and every such picture is in `show`;
 * `inputOf` names an output. Each picture is held to the output's lattice: the
 * same `grid.family` (a raster entry states none), a drawn cell within five
 * percent of the output's in aspect, `anchor.at` within a tenth of a cell of
 * its own lattice (a raster entry states no lattice) and `anchor.on` within a
 * tenth of a cell of the output's; a picture anchored at the same point it
 * stands on carries the output's box exactly; its crop, placed on the output,
 * lies within half a cell of the `frame`, and the `frame` exceeds the union of
 * the placed crops by no more than half a cell a side. A picture of a book
 * outside the ACKS adventure line states no `country` or `routes`. Where a place
 * on one picture is the same place (`placeTwinOf`) as a place on another of the
 * output, both points stand in one cell of the output's lattice.
 * A picture or output whose own shape is wrong is reported by `inputProblems`
 * and `outputProblems` and its geometry skipped here.
 * @param {Map<string, Row>} rows
 * @param {Rasters} [rasters]
 * @param {Registry} [registry] the book registry
 * @returns {string[]}
 */
export function regionInputProblems(rows, rasters = {}, registry = REGISTRY) {
  const out = [];
  const scenes = [...rows.values()].filter((r) => r.kind === "kind.scene" && r.scene && typeof r.scene === "object");
  inputOfProblems(rows, scenes, out);
  const env = { rows, scenes, rasters, registry, out };
  for (const o of scenes.filter((r) => isRegionOutput(r.scene))) outputPicturesProblems(env, o);
  return out;
}

/**
 * How much of its picture each terrain recipe of a region output weighs, and how
 * much of the whole map the recipes weigh together, over every row at once. A
 * recipe weighs what it states: its stated cells and stated regions (an area a
 * seed, the default ground or an exclusion marks weighs nothing, and so
 * does every row that applies an imported value to an area: a zone, a link's
 * box, a place, and a keyed ring, whose ground the Judge's copy gives:
 * `weighedCells` and its `KEYED_RING_WEIGHS`). No weight needs the page, so each figure is exact. A recipe's
 * share is the largest, over the pictures it serves, of its weighed cells over
 * that picture's cells (inside its placed crop, and inside its `window` where it
 * has one); the build's is the same recipe's weighed cells, once each, over the
 * union of the cells the output's `decode` pictures frame (a build reads one
 * base, so recipes are never summed). The larger governs: either figure past
 * `CORRECTION_CEILING` is a problem (exactly the ceiling is not past), and past
 * `CORRECTION_SHARE` a warning. An output with no `country`, or a malformed
 * one (`countryProblems`), or whose own shape is wrong, is skipped.
 * @param {Map<string, Row>} rows
 * @param {Rasters} [rasters]
 * @returns {{problems: string[], warnings: string[], figures: {output: string, recipe: number|null, picture: string|null, weighed: number, cells: number, share: number}[]}}
 */
export function regionShares(rows, rasters = {}) {
  const result = { problems: [], warnings: [], figures: [] };
  const scenes = [...rows.values()].filter((r) => r.kind === "kind.scene" && r.scene && typeof r.scene === "object");
  const keyOf = (c) => `${c.q},${c.r}`;
  const judge = (output, label, weighed, cells, share, recipe, picture) => {
    result.figures.push({ output, recipe, picture, weighed, cells, share });
    const text = `${output}: ${label} weighs ${weighed} of ${cells} cells (${fmt(share * 100)}%)`;
    if (share > CORRECTION_CEILING + 1e-9) result.problems.push(`${text}, past the ${CORRECTION_CEILING * 100}% ceiling; what the picture cannot be read for is left to the brush`);
    else if (share > CORRECTION_SHARE + 1e-9) result.warnings.push(`${text}, past the ${CORRECTION_SHARE * 100}% share`);
  };
  for (const o of scenes.filter((r) => isRegionOutput(r.scene))) {
    const O = o.scene;
    if (O.country === undefined || outputProblems(O, rasters).length || countryProblems(O.country, O.decode).length) continue;
    const members = outputMembers(scenes, o, rasters);
    const frames = new Map();
    for (const id of O.decode ?? []) {
      const m = members.get(id);
      if (m && usableMember(m)) frames.set(id, frameCells({ output: O, picture: m.scene }));
    }
    const everyCell = new Set([...frames.values()].flatMap((cells) => cells.map(keyOf)));
    O.country.forEach((item, i) => {
      const build = new Set();
      let share = 0;
      let top = null;
      for (const id of item.serves) {
        const cells = frames.get(id);
        if (!cells) continue;
        const frame = { cells, n: cells.length, indexOf: (q, r) => cells.findIndex((c) => c.q === q && c.r === r) };
        const weighed = weighedCells(frame, item);
        const twice = keyedOverlaps(frame, item);
        if (twice) result.warnings.push(`${o.id}: terrain recipe ${i} on ${id} has ${twice} cell(s) that two keyed rings claim; the later point's key wins them`);
        for (const k of weighed) build.add(keyOf(cells[k]));
        const s = cells.length ? weighed.size / cells.length : 0;
        if (s >= share) { share = s; top = { id, weighed: weighed.size, cells: cells.length }; }
      }
      if (top) judge(o.id, `terrain recipe ${i} on ${top.id}`, top.weighed, top.cells, share, i, top.id);
      if (top && everyCell.size) judge(o.id, `terrain recipe ${i} over the map`, build.size, everyCell.size, build.size / everyCell.size, i, null);
    });
  }
  return result;
}

/** The keys the block of each kind of hint row may carry. */
const HINT_KEYS = Object.freeze({ terrainKey: ["box", "hash", "at", "name"], routeKey: ["box", "hash", "at", "name", "depth", "current"], tradeRoute: ["box", "hash", "at", "name", "joins"] });

/**
 * Hint rows of one kind against their shape: one page and a `block` (`terrainKey`
 * or `routeKey`) of `box` (a box over whole lines), `hash` and `name` (each a
 * `printKey`, the name omitted for an area with none) and `at` (`[from, to]`,
 * whole numbers, from before to), and no other key: a hint ships positions and
 * hashes, never a word.
 * @param {Map<string, Entry>} rows
 * @param {string} kind the row kind
 * @param {string} block the row's block key, also the sentence's name for it
 * @param {string} what what the row is called in a sentence
 * @returns {string[]}
 */
export function hintRowProblems(rows, kind, block, what) {
  const out = [];
  const printKey = (v) => typeof v === "string" && /^[0-9a-z]{1,7}$/.test(v);
  for (const r of rows.values()) {
    if (r.kind !== kind) continue;
    const id = r.id ?? "?";
    if (!Array.isArray(r.pages) || r.pages.length !== 1) out.push(`${id}: a ${what} reads one page`);
    const t = r[block];
    if (!t || typeof t !== "object" || Array.isArray(t)) { out.push(`${id}: a ${what} needs a "${block}" block`); continue; }
    for (const k of Object.keys(t)) if (!HINT_KEYS[block].includes(k)) out.push(`${id}: ${block} has an unknown key "${k}"`);
    if (!isBox(t.box)) out.push(`${id}: ${block}.box is {x0, x1, y0, y1} over the lines`);
    if (!printKey(t.hash)) out.push(`${id}: ${block}.hash is a hash of the box's text (base 36)`);
    if (t.name !== undefined && !printKey(t.name)) out.push(`${id}: ${block}.name is the key of the area's name word (base 36), or absent`);
    out.push(...spanProblems(id, block, { at: t.at, depth: t.depth, current: t.current }));
  }
  return out;
}

/**
 * The hint rows (`kind.terrainKey`) against their shape, and every `keyFrom` of a
 * region output's recipe against the rows (`hintRowProblems`). A recipe point's `keyFrom` names only hint rows, and no two of
 * them from one book, since a book states its one hint for an area.
 * @param {Map<string, Row>} rows
 * @returns {string[]}
 */
export function terrainKeyProblems(rows) {
  const out = hintRowProblems(rows, "kind.terrainKey", "terrainKey", "terrain key");
  for (const o of rows.values()) {
    if (o.kind !== "kind.scene" || !o.scene || typeof o.scene !== "object" || !Array.isArray(o.scene.country)) continue;
    o.scene.country.forEach((item, i) => {
      (Array.isArray(item?.points) ? item.points : []).forEach((p, k) => {
        if (!Array.isArray(p?.keyFrom)) return;
        const where = `${o.id}: country[${i}].points[${k}].keyFrom`;
        const books = new Map();
        for (const id of p.keyFrom) {
          const hint = rows.get(id);
          if (hint?.kind !== "kind.terrainKey") { out.push(`${where} names ${JSON.stringify(id)}, which is no terrain key row`); continue; }
          if (books.has(hint.book)) out.push(`${where} names ${books.get(hint.book)} and ${id}, two hints of one book for one point`);
          else books.set(hint.book, id);
        }
      });
    });
  }
  return out;
}

/**
 * The route hint rows (`kind.routeKey`) against their shape, and every item of a
 * region output's `routes` against `routesProblems` with the rows as the ids it
 * may name. An item's `keyFrom` names only route key rows, and no two of them from
 * one book, since a book states its one hint for a road network or a river.
 * @param {Map<string, Row>} rows
 * @returns {string[]}
 */
export function routeKeyProblems(rows) {
  const out = hintRowProblems(rows, ROUTE_KEY_KIND, "routeKey", "route key");
  const known = (id) => rows.get(id)?.kind === ROUTE_KEY_KIND;
  for (const o of rows.values()) {
    if (o.kind !== "kind.scene" || !o.scene || typeof o.scene !== "object" || o.scene.routes === undefined) continue;
    for (const problem of routesProblems(o.scene.routes, o.scene.decode, known)) out.push(`${o.id}: ${problem}`);
    if (!Array.isArray(o.scene.routes)) continue;
    o.scene.routes.forEach((item, i) => {
      if (!Array.isArray(item?.keyFrom)) return;
      const books = new Map();
      for (const id of item.keyFrom) {
        const hint = rows.get(id);
        if (hint?.kind !== ROUTE_KEY_KIND) continue;
        if (books.has(hint.book)) out.push(`${o.id}: routes[${i}].keyFrom names ${books.get(hint.book)} and ${id}, two hints of one book for one ${item.kind}`);
        else books.set(hint.book, id);
      }
    });
  }
  return out;
}

/**
 * An ACKS adventure's rows (a row of a book whose registry entry has an integer
 * `seriesOrder`) among every row (`rows`: id -> row): none names another
 * adventure's rows, so the book can be held or left out without breaking
 * another's. Every string of a row is read, `note` keys aside, and one that opens
 * with another such book's id and a stop is refused, whether or not the row it
 * names exists. Excepted: `meta.sameAs` and `meta.markets.<column>.sameAs`,
 * which pair a place the later book prints, and a zone's `scene` and a link
 * end's `scene` when they name a region map, which is how a rule or a way is laid
 * over the map. Such a row states no `country` or `routes`, at its top level or
 * in its `scene`.
 * @param {Map<string, Entry>} rows
 * @param {Registry} [registry] the book registry
 * @returns {string[]}
 */
export function isolationProblems(rows, registry = REGISTRY) {
  const out = [];
  /** @type {(book: string) => boolean} */
  const isAx = (book) => Number.isInteger(registry?.[book]?.seriesOrder);
  const regionMap = (id) => {
    const t = rows.get(id);
    return t?.kind === "kind.scene" && (isRegionExtraction(t.scene) || isRegionInput(t.scene) || isRegionOutput(t.scene));
  };
  const exempt = (path, value) =>
    path === "meta.sameAs" || /^meta\.markets\.[^.]+\.sameAs$/.test(path) || ((path === "zone.scene" || /^link\.ends\[\d+\]\.scene$/.test(path)) && regionMap(value));
  for (const r of rows.values()) {
    const own = r.book ?? bookOf(r.id);
    if (!isAx(own)) continue;
    for (const k of ["country", "routes"]) {
      if (r[k] !== undefined) out.push(`${r.id}: ${k} is not an ACKS adventure row's; ${own} keeps to its own rows`);
      if (r.scene?.[k] !== undefined) out.push(`${r.id}: scene.${k} is not an ACKS adventure row's; ${own} keeps to its own rows`);
    }
    const walk = (v, key, path) => {
      if (key === "note") return;
      if (typeof v === "string") {
        const book = /^([a-z][a-z0-9]{1,3})\./.exec(v)?.[1];
        if (book && book !== own && isAx(book) && !exempt(path, v)) out.push(`${r.id}: ${path} names ${v}, a row of another ACKS adventure; ${own}'s rows refer to its own`);
      } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, key, `${path}[${i}]`));
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k, path ? `${path}.${k}` : k);
    };
    walk(r, "", "");
  }
  return out;
}

/**
 * A place's scenes among every row (`rows`: id -> row): the ones that are one
 * of several (`scene.part`) hang from the one that is the place's own map, so a
 * place that has parts has exactly one scene without `part`, and no two scenes
 * of a place share a number. A place with one scene and no parts is any
 * book's ordinary case and is not asked anything.
 * @returns {string[]}
 * @param {Map<string, Row>} rows
 */
export function scenePartProblems(rows) {
  const out = [];
  const byPlace = new Map(); // place id -> {own: id[], parts: Map(n -> id[])}
  for (const r of rows.values()) {
    if (r.kind !== "kind.scene" || typeof r.scene?.place !== "string") continue;
    const at = byPlace.get(r.scene.place) ?? { own: [], parts: new Map() };
    byPlace.set(r.scene.place, at);
    if (r.scene.part === undefined) at.own.push(r.id);
    else at.parts.set(r.scene.part, [...(at.parts.get(r.scene.part) ?? []), r.id]);
  }
  for (const [place, { own, parts }] of byPlace) {
    for (const [n, ids] of parts) if (ids.length > 1) out.push(`${ids.join(", ")}: scenes of ${place} share part ${n}`);
    if (parts.size && own.length !== 1) {
      out.push(`${place}: has parts and ${own.length ? `${own.length} scenes without one (${own.join(", ")})` : "no scene without one"}; exactly one scene of a place is its own map`);
    }
  }
  return out;
}

/** @type {(id: string, at: string, end: LinkEnd, rows: Map<string, Row>, out: string[]) => void} A link end's own keys, box, level and place; `at` names the end in a message. */
function linkEndShapeProblems(id, at, end, rows, out) {
  for (const k of Object.keys(end)) if (!END_KEYS.has(k)) out.push(`${id}: ${at} has an unknown key "${k}"`);
  const b = end.box;
  if (!b || ["x0", "x1", "y0", "y1"].some((k) => !isNum(b[k])) || b.x0 >= b.x1 || b.y0 >= b.y1) {
    out.push(`${id}: ${at}.box is {x0, x1, y0, y1} with x0 < x1 and y0 < y1`);
  }
  if (end.level !== undefined && !(Number.isInteger(end.level) && end.level >= 0)) out.push(`${id}: ${at}.level is a storey ordinal, 0 or more`);
  if (end.secret !== undefined && typeof end.secret !== "boolean") out.push(`${id}: ${at}.secret is true or false`);
  if (end.place !== undefined) {
    const place = rows.get(end.place);
    if (typeof end.place !== "string" || !ROW_ID.test(end.place)) out.push(`${id}: ${at}.place is a location row's id`);
    else if (place?.kind !== "kind.location") out.push(`${id}: ${at}.place names ${end.place}, which is no location row`);
  }
}

/** @type {(id: string, at: string, end: LinkEnd, rows: Map<string, Row>, out: string[]) => Row|undefined} The scene row a link end names, or undefined (the problem is pushed) when it names none. */
function linkEndScene(id, at, end, rows, out) {
  const scene = typeof end.scene === "string" ? rows.get(end.scene) : undefined;
  if (typeof end.scene !== "string" || !ROW_ID.test(end.scene)) out.push(`${id}: ${at}.scene is a scene row's id`);
  else if (scene?.kind !== "kind.scene") out.push(`${id}: ${at}.scene names ${end.scene}, which is no scene row`);
  else return scene;
  return undefined;
}

/** @type {(id: string, at: string, end: LinkEnd, scene: Row, out: string[]) => void} A link end's level, against the storeys of the scene it names. */
function linkEndLevelProblems(id, at, end, scene, out) {
  const storeys = Array.isArray(scene.scene?.levels) && scene.scene.levels.length ? scene.scene.levels.length + 1 : 0;
  if (end.level !== undefined && Number.isInteger(end.level) && end.level >= storeys) out.push(`${id}: ${at}.level ${end.level} is not a level of ${String(end.scene)}`);
}

/** @type {(id: string, at: string, end: LinkEnd, rows: Map<string, Row>, out: string[]) => void} A link end's level, and its box lying on the storey it is drawn on. */
function linkEndSceneProblems(id, at, end, rows, out) {
  const scene = linkEndScene(id, at, end, rows, out);
  if (!scene) return;
  linkEndLevelProblems(id, at, end, scene, out);
  const corner = storeyCorner(scene.scene, Number.isInteger(end.level) ? Number(end.level) : 0);
  const crop = scene.scene?.crop;
  const b = end.box;
  if (b && crop && isNum(corner?.x) && isNum(corner?.y) && (b.x0 < corner.x || b.y0 < corner.y || b.x1 > corner.x + crop.w || b.y1 > corner.y + crop.h)) {
    out.push(`${id}: ${at}.box does not lie on ${String(end.scene)}'s ${end.level ? `storey ${String(end.level)}` : "picture"}`);
  }
}

/** @type {(id: string, link: Bag, rows: Map<string, Row>, out: string[]) => void} A `level` link: its ends join different levels of one scene through one box. */
function levelLinkProblems(id, link, rows, out) {
  const scenes = new Set(link.ends.map((end) => end?.scene));
  const levels = link.ends.map((end) => end?.level);
  if (scenes.size !== 1) out.push(`${id}: a level link joins levels of one scene`);
  if (levels.some((l) => l === undefined) || new Set(levels).size !== levels.length) out.push(`${id}: every end of a level link names a different level`);
  const scene = rows.get(link.ends[0]?.scene)?.scene;
  const firstStorey = link.ends.map((end) => {
    const corner = storeyCorner(scene, end?.level);
    const b = end?.box;
    return corner && b ? [b.x0 - corner.x, b.y0 - corner.y, b.x1 - corner.x, b.y1 - corner.y] : null;
  });
  if (scenes.size === 1 && firstStorey.every(Boolean) && firstStorey.some((r) => r.some((v, k) => Math.abs(v - firstStorey[0][k]) > LEVEL_BOX_SLACK))) {
    out.push(`${id}: a level link's ends stand on one spot of every storey, so their boxes coincide once each is carried to the first storey`);
  }
}

/**
 * A scene link's block, against every row (`rows`: id -> row). Each end names
 * a scene row of any book, a box in that scene's page points lying on the
 * storey it is drawn on, optionally a level (a storey ordinal of a scene that
 * has `levels`: 0 is the crop's storey, n the n-th corner) and optionally the
 * place it stands for, a location row. A `level` link joins two or more levels
 * of one scene through one box, so its ends' boxes coincide once each is
 * carried to the first storey. A `stair` link is held to `stairProblems`. The block names everything by id or number,
 * so no printed word can ride in it.
 * @returns {string[]}
 * @param {Entry} e
 * @param {Map<string, Row>} rows
 */
export function sceneLinkProblems(e, rows) {
  const out = [];
  const id = e.id ?? "?";
  const link = e.link;
  if (!link || typeof link !== "object") return [`${id}: a scene link needs a "link" block`];
  for (const k of Object.keys(link)) if (!LINK_KEYS.has(k)) out.push(`${id}: link has an unknown key "${k}"`);
  if (!LINK_MODES.includes(link.mode)) out.push(`${id}: link.mode ${JSON.stringify(link.mode)} is not a way a link moves a token (${LINK_MODES.join("|")})`);
  for (const k of ["both", "confirm"]) if (link[k] !== undefined && typeof link[k] !== "boolean") out.push(`${id}: link.${k} is true or false`);
  if (!Array.isArray(link.ends) || link.ends.length < 2) return [...out, `${id}: link.ends lists two or more ends`];
  link.ends.forEach((end, i) => {
    const at = `link.ends[${i}]`;
    if (!end || typeof end !== "object") {
      out.push(`${id}: ${at} is {scene, box, level?}`);
      return;
    }
    for (const rule of [linkEndShapeProblems, linkEndSceneProblems]) rule(id, at, /** @type {LinkEnd} */ ({ ...end, box: linkEndBox(end) }), rows, out);
  });
  if (link.mode === "level") levelLinkProblems(id, link, rows, out);
  return [...out, ...stairProblems(link, (scene) => rows.get(String(scene))?.scene).map((problem) => `${id}: ${problem}`)];
}

/** The sides of a box on a page. */
const SIDES = Object.freeze(["x0", "x1", "y0", "y1"]);

/**
 * What is wrong with the row regions a setting table's assists state: one box, or with `dated` a list of them.
 * @param {unknown} assists
 * @returns {string[]}
 */
export function settingRowsProblems(assists) {
  const { rows, dated } = /** @type {{rows?: unknown, dated?: {x?: unknown, gap?: unknown}}} */ (assists);
  if (dated && (!Array.isArray(rows) || !rows.length || typeof dated.x !== "number" || typeof dated.gap !== "number")) return ["a dated settingTable needs assists.dated {x, gap} and a list of rows regions"];
  const regions = /** @type {(Record<string, unknown>|undefined)[]} */ (dated ? rows : [rows]);
  return regions.some((r) => !r || SIDES.some((k) => typeof r[k] !== "number")) ? ["settingTable needs assists.rows {x0, x1, y0, y1}"] : [];
}
