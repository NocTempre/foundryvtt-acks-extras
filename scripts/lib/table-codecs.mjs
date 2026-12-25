// @ts-check
/**
 * Rules tables as Foundry documents: the codec registry and everything about a
 * table's typed columns that needs no Foundry. Pure: no Foundry import, so the
 * unit suites and the importer's tooling load it directly.
 *
 * An imported table is a RollTable in the world's rules compendium. Its text sits in each result's
 * `description`, its typed values at `flags["acks-extras"].row.<key>`, and the
 * table's own flags hold its column set (`columns`), the `rolled` switch and the
 * `validate` switch. A codec, registered under `<docId>.<tableId>`, supplies
 * the columns an import writes and converts between the table JSON the readers
 * parse and those documents (`toDocs`, `fromDocs`). A reader reads each value
 * by key through the document's OWN columns, so a value whose column the Judge
 * removed or retyped reads as blank (`null`), never throws and never yields a
 * wrong figure.
 *
 * Every row carries a digest (`sum`) of what the import wrote, taken over its
 * words, its range and the CODEC's columns only; a column the Judge adds, and
 * its values, never make a row read as edited. The table's stamp carries the
 * digest of its column set. `planRows` and `planColumns` decide what a
 * re-import writes and holds against those digests, and `decodeTable` reads
 * the same digests as the Judge's changes (`edited`).
 *
 * Contract and ruling: docs/lib/API.md ("`tables`", table codecs) and
 * docs/lib/DECISIONS.md.
 */
import { MODULE_ID } from "./constants.mjs";
import { htmlText } from "./secrets.mjs";
import { sourceStamp } from "./source-stamp.mjs";
import { rulesPack } from "./library.mjs";
import { blockSum, decides, heldEdit } from "../importer/held-edits.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { replaced, unset } from "./util.mjs";

/**
 * A table column as a codec writes it and a Judge may edit it.
 * @typedef {object} Column
 * @property {string} key
 * @property {string} [label]
 * @property {string} type one of `COLUMN_TYPES`
 * @property {string[]} [choices]
 * @property {boolean} [blank] false where an empty value does not fit
 * @property {Column[]} [items] of a `list` column: what each item holds. One item column with a blank key makes a list of plain values; two or more make each item a record of them.
 */

/**
 * A RollTable result as the codecs read and write it.
 * @typedef {object} ResultData
 * @property {string} [_id]
 * @property {(number | null)[]} [range]
 * @property {string} [description]
 * @property {string | null} [documentUuid]
 * @property {Record<string, unknown>} [flags]
 */

/** @typedef {import("./tables.mjs").TableDoc} TableDoc */

/** @typedef {Parameters<typeof decides>[0]} Decision */

/** @typedef {{key: string, uuid: string, name: string, path: string, current: unknown, page: unknown, cite: string, unstamped?: true}} HeldEdit */

/**
 * The types a table column may hold.
 * @type {readonly string[]}
 */
export const COLUMN_TYPES = Object.freeze(["string", "integer", "number", "boolean", "choice", "json", "list"]);

/**
 * The magnitude core gives an open band's end in a result's `range`: a band
 * with no lower edge starts at -1000, one with no upper edge ends at 1000.
 */
export const OPEN_END = 1000;

/**
 * A band's edges as a result's `range`. A null (or missing) edge is open and
 * becomes `∓OPEN_END`.
 * @param {number|null} [min]
 * @param {number|null} [max]
 * @returns {[number, number]}
 */
export const rangeFor = (min, max) => [typeof min === "number" && Number.isFinite(min) ? min : -OPEN_END, typeof max === "number" && Number.isFinite(max) ? max : OPEN_END];

/**
 * A band edge as a finite number, or null where it is missing, not a number or open.
 * @param {unknown} edge
 * @param {(n: number) => boolean} closed whether a finite edge is a real one
 * @returns {number | null}
 */
const closedEdge = (edge, closed) => (typeof edge === "number" && Number.isFinite(edge) && closed(edge) ? edge : null);

/**
 * A result's `range` as band edges, an open end read back as null.
 * @param {(number | null | undefined)[] | {range?: (number | null)[]} | null | undefined} result a result, or its range
 * @returns {{min: number|null, max: number|null}}
 */
export function rangeOf(result) {
  const range = Array.isArray(result) ? result : result?.range;
  const [lo, hi] = Array.isArray(range) ? range : [];
  return { min: closedEdge(lo, (n) => n > -OPEN_END), max: closedEdge(hi, (n) => n < OPEN_END) };
}

/* ------------------------- columns ------------------------- */

/**
 * The parts of the Foundry namespace this file reads, each possibly absent: the namespace is missing in a unit suite and the importer's tooling, and partial in a suite's fake.
 * @typedef {{data?: {operators?: {DataFieldOperator?: typeof foundry.data.operators.DataFieldOperator}, fields?: typeof foundry.data.fields}}} FoundryParts
 */

/**
 * The Foundry namespace, or undefined where none is loaded.
 * @returns {FoundryParts | undefined}
 */
function foundryNamespace() {
  return typeof foundry === "undefined" ? undefined : foundry;
}

/**
 * Whether a value is a data-field operator (a deletion), live or in its serialized form: never a value to check.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isOperator(value) {
  if (value === null || typeof value !== "object") return false;
  const Operator = foundryNamespace()?.data?.operators?.DataFieldOperator;
  if (Operator && value instanceof Operator) return true;
  return "__$OPERATOR$__" in value;
}

/**
 * Whether a value is absent: undefined, null or an empty string.
 * @param {unknown} value
 * @returns {boolean}
 */
const isBlank = (value) => value === undefined || value === null || value === "";

/** How deep `isJsonData` looks before it calls a value too nested to be data. */
const MAX_JSON_DEPTH = 12;

/**
 * Whether `value` is plain JSON data: finite numbers, strings, booleans, null, arrays and plain objects.
 * @param {unknown} value
 * @param {number} [depth]
 * @returns {boolean}
 */
function isJsonData(value, depth = 0) {
  if (depth > MAX_JSON_DEPTH) return false;
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((v) => isJsonData(v, depth + 1));
  if (!isRecord(value) || isOperator(value)) return false;
  const proto = Reflect.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  return Object.values(value).every((v) => isJsonData(v, depth + 1));
}

/**
 * The Foundry data field a column's type is validated by, where `foundry.data.fields` is loaded; null for `json` and offline.
 * @param {Pick<Column, "type" | "choices">} column
 * @returns {{validate: (value: unknown) => unknown} | null}
 */
function fieldFor(column) {
  const F = foundryNamespace()?.data?.fields;
  if (!F) return null;
  switch (column.type) {
    case "string": return new F.StringField({ blank: true });
    case "integer": return new F.NumberField({ integer: true, nullable: false });
    case "number": return new F.NumberField({ nullable: false });
    case "boolean": return new F.BooleanField();
    case "choice": return new F.StringField({ blank: true, choices: [...(column.choices ?? [])] });
    default: return null;
  }
}

/**
 * Whether `value` fits `column` (`{key, label, type, choices?, blank?, items?}`). The
 * ONE verdict: the write-side check and every read go through it. A missing,
 * null or empty value, and an empty list, fit where the column's `blank` is not false. A `list` fits where
 * each item fits the column's item columns (`fitsList`). A deletion
 * operator is never a value and never fits. The type test is pure; where
 * `foundry.data.fields` is loaded, the matching field's own validator must
 * agree as well (`StringField`, `NumberField`, `BooleanField`), and offline
 * the pure test stands alone. `json` is the pure test alone, and it holds
 * structure: a bare string is text that did not parse, and does not fit.
 * @param {Pick<Column, "type" | "choices" | "blank" | "items"> | null | undefined} column
 * @param {unknown} value
 * @returns {boolean}
 */
export function fits(column, value) {
  if (isOperator(value)) return false;
  if (isBlank(value) || (column?.type === "list" && Array.isArray(value) && value.length === 0)) return column?.blank !== false;
  if (!column) return false;
  if (column.type === "list") return fitsList(column, value);
  if (column.type === "json") return typeof value !== "string" && isJsonData(value);
  if (!fitsType(column, value)) return false;
  try {
    return !fieldFor(column)?.validate(value);
  } catch {
    return true;
  }
}

/**
 * Whether a non-blank value is a list whose every item fits the column's item columns: a plain value for the one item column with a blank key, else a record that holds no key the item columns lack. A column with no item columns holds no list.
 * @param {Pick<Column, "items">} column
 * @param {unknown} value
 * @returns {boolean}
 */
function fitsList(column, value) {
  const items = column.items ?? [];
  const [only] = items;
  if (!Array.isArray(value) || !only) return false;
  if (items.length === 1 && only.key === "") return value.every((item) => fits(only, item));
  const keys = new Set(items.map((c) => c.key));
  return value.every((item) => isRecord(item) && !isOperator(item) && Object.keys(item).every((key) => keys.has(key)) && items.every((c) => fits(c, item[c.key])));
}

/**
 * The places of the items of a list value that do not fit the column's item columns; none where the value is not a list.
 * @param {Pick<Column, "items">} column
 * @param {unknown} value
 * @returns {number[]}
 */
export function unfitItems(column, value) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, at) => (fitsList(column, [item]) ? [] : [at]));
}

/**
 * The pure type test of one non-blank value against a non-`json`, non-`list` column.
 * @param {Pick<Column, "type" | "choices">} column
 * @param {unknown} value
 * @returns {boolean}
 */
function fitsType(column, value) {
  switch (column.type) {
    case "string": return typeof value === "string";
    case "integer": return typeof value === "number" && Number.isInteger(value);
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "boolean": return typeof value === "boolean";
    case "choice": return typeof value === "string" && Array.isArray(column.choices) && column.choices.includes(value);
    default: return false;
  }
}

/**
 * JSON with object keys in sorted order and `undefined` dropped, so equal data digests equally.
 * @param {unknown} value
 * @returns {string}
 */
function canon(value) {
  if (Array.isArray(value)) return `[${value.map(canon).join(",")}]`;
  if (isRecord(value)) {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canon(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** @typedef {{key: string, label: string, type: string, choices: string[] | null, blank: boolean, items?: ColumnShape[]}} ColumnShape */

/**
 * A column as its digest sees it: the five fields, defaults made explicit, and a `list` column's item columns.
 * @param {Column} c
 * @returns {ColumnShape}
 */
const columnShape = (c) => ({ key: c.key, label: c.label ?? "", type: c.type, choices: Array.isArray(c.choices) ? [...c.choices] : null, blank: c.blank !== false, ...(c.type === "list" ? { items: (c.items ?? []).map(columnShape) } : {}) });

/**
 * Whether two columns are the same column: key, label, type, choices and blank.
 * @param {Column} a
 * @param {Column} b
 * @returns {boolean}
 */
export const sameColumn = (a, b) => canon(columnShape(a)) === canon(columnShape(b));

/**
 * Orders two column shapes by key.
 * @param {{key: string}} a
 * @param {{key: string}} b
 * @returns {number}
 */
function byKeyOrder(a, b) {
  if (a.key < b.key) return -1;
  return a.key > b.key ? 1 : 0;
}

/**
 * The digest of a column set: what the table's stamp holds as `sum`, so a
 * re-import can tell a set the Judge changed from the set the import wrote.
 * Independent of the order the columns stand in.
 * @param {Column[] | null | undefined} columns
 * @returns {string}
 */
export function columnsDigest(columns) {
  const shapes = (columns ?? []).map(columnShape).sort(byKeyOrder);
  return blockSum(canon(shapes));
}

/**
 * Whether a list column's item columns can be stored: at least one, none a list, and either one with a blank key or several each named, with no problem a column set has.
 * @param {unknown} items
 * @returns {boolean}
 */
function itemsStorable(items) {
  /** @type {unknown[]} */
  const list = Array.isArray(items) ? items : [];
  const [only] = list;
  if (list.length === 0 || list.some((item) => !isRecord(item) || item["type"] === "list")) return false;
  return columnProblems(list.length === 1 && isRecord(only) && only["key"] === "" ? [{ ...only, key: "item" }] : list).length === 0;
}

/**
 * The problems a column set has, as short codes: `key` (missing, or holding a
 * dot, which would nest when an update expands it), `dupe`, `type`, `choices`, `items` (a list's item columns cannot be stored).
 * @param {unknown[] | null | undefined} columns
 * @returns {string[]}
 */
export function columnProblems(columns) {
  /** @type {string[]} */
  const out = [];
  /** @type {Set<string>} */
  const seen = new Set();
  for (const entry of columns ?? []) {
    /** @type {Record<string, unknown>} */
    const c = isRecord(entry) ? entry : {};
    const { key, type, choices, items } = c;
    if (typeof key !== "string" || !key || key.includes(".")) out.push("key");
    else if (seen.has(key)) out.push("dupe");
    else seen.add(key);
    if (typeof type !== "string" || !COLUMN_TYPES.includes(type)) out.push("type");
    if (type === "choice" && !(Array.isArray(choices) && choices.length && choices.every((x) => typeof x === "string"))) out.push("choices");
    if (type === "list" && !itemsStorable(items)) out.push("items");
  }
  return out;
}

/* ------------------------- rows ------------------------- */

/**
 * Text as the HTML a result's `description` holds: escaped, in one paragraph.
 * A codec's `toDocs` writes every text through it, so `htmlText` reads back the
 * same words.
 * @param {string | number | null | undefined} text
 * @returns {string}
 */
export const htmlOf = (text) => `<p>${String(text ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</p>`;

/**
 * The module's own flag object of a document or its data, or `{}`.
 * @param {{flags?: unknown} | null | undefined} doc
 * @returns {Record<string, unknown>}
 */
const ownFlags = (doc) => {
  const flags = doc?.flags;
  const own = isRecord(flags) ? flags[MODULE_ID] : undefined;
  return isRecord(own) ? own : {};
};

/**
 * The typed values a result holds, `flags["acks-extras"].row`, or `{}`.
 * @param {ResultData | null | undefined} result
 * @returns {Record<string, unknown>}
 */
export const rowOf = (result) => {
  const { row } = ownFlags(result);
  return isRecord(row) ? row : {};
};

/**
 * A table's own column set, `flags["acks-extras"].columns`, or `[]`.
 * @param {{flags?: unknown} | null | undefined} table
 * @returns {Column[]}
 */
export const columnsOf = (table) => {
  const { columns } = ownFlags(table);
  return Array.isArray(columns) ? /** @type {Column[]} */ (columns) : [];
};

/**
 * The row's stamp, `flags["acks-extras"].cookbook`, or `{}`.
 * @param {ResultData | null | undefined} result
 * @returns {RowStamp}
 */
const rowStamp = (result) => {
  const { cookbook } = ownFlags(result);
  return isRecord(cookbook) ? cookbook : {};
};

/** @typedef {{part?: unknown, sum?: unknown, book?: unknown, cite?: unknown}} RowStamp */

/**
 * Whether two row stamps name the same book and page; a row carries them only where they differ from its table's.
 * @param {RowStamp} a
 * @param {RowStamp} b
 * @returns {boolean}
 */
const sameRowSource = (a, b) => (a.book ?? undefined) === (b.book ?? undefined) && (a.cite ?? undefined) === (b.cite ?? undefined);

/**
 * A row's stamped `part` as the key rows are matched by.
 * @param {ResultData} result
 * @returns {string}
 */
const partOf = (result) => String(rowStamp(result).part);

/**
 * The stored rows that carry a stamped `part`, by that part.
 * @template {ResultData} T
 * @param {T[] | null | undefined} stored
 * @returns {Map<string, T>}
 */
function partIndex(stored) {
  /** @type {Map<string, T>} */
  const byPart = new Map();
  for (const r of stored ?? []) {
    if (rowStamp(r).part !== undefined) byPart.set(partOf(r), r);
  }
  return byPart;
}

/**
 * Whether any row the import writes holds a stamp whose `book` or `cite` differs
 * from the stored row of the same part: a provenance move, which a digest of
 * the row's words and figures does not see. A part the table does not hold yet
 * is not a move.
 * @param {ResultData[] | null | undefined} stored the table's results
 * @param {ResultData[] | null | undefined} desired the results `toDocsOf` wrote
 * @returns {boolean}
 */
export function rowSourcesMoved(stored, desired) {
  const byPart = partIndex(stored);
  return (desired ?? []).some((d) => {
    const e = byPart.get(partOf(d));
    return e !== undefined && !sameRowSource(rowStamp(e), rowStamp(d));
  });
}

/**
 * A stored value with absence read as null.
 * @param {unknown} v
 * @returns {unknown}
 */
const normalValue = (v) => (isBlank(v) ? null : v);

/**
 * The digest of one row: its words (`htmlText`, so storage's `&amp;` and the
 * editor's `<p>` never read as an edit), its range, the document it links
 * (`documentUuid`, a missing link and null alike) and the values of the given
 * columns, a missing value and null alike. Columns the Judge added are not in
 * `columns` and are not read.
 * @param {ResultData | null | undefined} result
 * @param {Column[] | null | undefined} columns the codec's columns
 * @returns {string}
 */
export function rowDigest(result, columns) {
  const row = rowOf(result);
  const [lo, hi] = Array.isArray(result?.range) ? result.range : [null, null];
  return blockSum(canon({ text: htmlText(result?.description), range: [lo ?? null, hi ?? null], link: result?.documentUuid ?? null, values: (columns ?? []).map((c) => [c.key, normalValue(row[c.key])]) }));
}

/**
 * The lower edge a result sorts by, 0 where it has none.
 * @param {ResultData | null | undefined} result
 * @returns {number}
 */
const sortEdge = (result) => result?.range?.[0] ?? 0;

/**
 * Rows of a table (`{range, description, flags}`) that do not fit its column
 * set, as `{ordinal, key, count}` (the row's 1-based place in range order, the
 * column, and how many values: a list's items that do not fit, else one). A key with no column is not checked.
 * @param {Column[] | null | undefined} columns
 * @param {ResultData[] | null | undefined} results
 * @returns {{ordinal: number, key: string, count: number}[]}
 */
export function unfitRows(columns, results) {
  /** @type {Map<string, Column>} */
  const byKey = new Map();
  for (const c of columns ?? []) byKey.set(c.key, c);
  const ordered = [...(results ?? [])].map((r, i) => ({ r, i })).sort((a, b) => sortEdge(a.r) - sortEdge(b.r) || a.i - b.i);
  /** @type {{ordinal: number, key: string, count: number}[]} */
  const out = [];
  ordered.forEach(({ r }, n) => {
    for (const [key, value] of Object.entries(rowOf(r))) {
      const column = byKey.get(key);
      if (column && !isOperator(value) && !fits(column, value)) out.push({ ordinal: n + 1, key, count: Math.max(1, unfitItems(column, value).length) });
    }
  });
  return out;
}

/* ------------------------- registry ------------------------- */

/**
 * A codec: the table's `columns` as an import writes them, whether it is
 * `rolled`, `toDocs(table, ctx)` (the table JSON to RollTable data: an array of
 * `{subKey, data}`, sub-tables first where a parent's results link to them;
 * each result carries `flags["acks-extras"].cookbook = {part}`, `ctx.idFor(subKey)`
 * answers a sub-table's id and `ctx.uuidFor(subKey)` the uuid a result links it by) and `fromDocs(docs, read)` (`docs` an array of
 * `{subKey, doc}`, `read` a reader from `makeReader`; returns the table JSON).
 * `later` lists the keys of columns a table written before them lacks: a
 * document without one reads it blank, `decodeTable` leaves it out of
 * `unread` because the table's reader tells its user itself, and `planRows`
 * takes a row summed without them for the import's own. `MISSING_KEY` is
 * treated as `later` for every codec: a table without that column holds no
 * missing row.
 * @typedef {object} TableCodec
 * @property {Column[]} columns
 * @property {(table: object) => Column[]} [columnsFor] the columns of a table whose page names them, where `columns` cannot
 * @property {boolean} [rolled] true where the codec names none
 * @property {boolean} [statesDie] true where the table holds its own die, which its rows do not give
 * @property {(table: object, ctx: CodecContext) => CodecDoc[] | undefined} toDocs
 * @property {(docs: {subKey: string | null, doc: {name?: string, flags?: unknown}}[], read: Reader) => unknown} fromDocs
 * @property {string[]} [later]
 * @property {(sub: string | null) => Growth | null} [grows] what `grow` adds to the document `sub` names (null the main), or null
 * @property {(table: unknown, key: string, sub: string | null) => unknown} [grow] the table with one more blank entry; null where it takes none under `key`
 */

/** @typedef {{keyed: boolean, keys?: string[]}} Growth an entry under a key (`keys` the ones known), or one more of a list */

/**
 * What `toDocs` is given besides the table: the id and uuid of a sub-table, and whatever the codec reads.
 * @typedef {{idFor?: (subKey: string) => string, uuidFor?: (subKey: string) => string, leadFor?: (tableId: string, subKey: string) => string} & Record<string, unknown>} CodecContext
 */

/**
 * The RollTable data of one codec table, or of one of its sub-tables.
 * @typedef {{subKey?: string | null, data: {flags?: Record<string, unknown>, results?: ResultData[]} & Record<string, unknown>}} CodecDoc
 */

/**
 * The reader `fromDocs` is given, as `makeReader` builds it.
 * @typedef {object} Reader
 * @property {(doc: {name?: string, flags?: unknown} | null | undefined, result: ResultData | null | undefined, key: string) => unknown} cell
 * @property {(result: ResultData | null | undefined) => string} text
 * @property {(result: ResultData | null | undefined) => {min: number | null, max: number | null}} range
 * @property {Map<string, {name: string, key: string}>} unread
 */

/** The key of the column that marks a result as the place of a row the import could not read (`table-shapes.mjs` `MISSING_COLUMN`). */
export const MISSING_KEY = "missing";

/**
 * codec key (`<docId>.<tableId>`) → codec.
 * @type {Map<string, TableCodec>}
 */
const codecs = new Map();

/**
 * Register the codec of one table. The key is `<docId>.<tableId>`; re-registering
 * replaces. Register at module import, before `init`: the table source answers which
 * tables exist from these keys. A document id with a dot in it is named in `docId`.
 * @param {string} key
 * @param {TableCodec | null | undefined} codec
 * @param {string} [docId] the document the key belongs to; the text before the key's first dot by default
 */
export function registerCodec(key, codec, docId = key.slice(0, Math.max(key.indexOf("."), 0))) {
  if (!docId || !key.startsWith(`${docId}.`) || key.length === docId.length + 1 || /\s/u.test(key)) throw new Error(`registerCodec: "${key}" is not <docId>.<tableId>`);
  const problems = columnProblems(codec?.columns);
  if (problems.length) throw new Error(`registerCodec: "${key}" columns are not valid (${[...new Set(problems)].join(", ")})`);
  if (typeof codec?.toDocs !== "function" || typeof codec.fromDocs !== "function") throw new Error(`registerCodec: "${key}" needs toDocs and fromDocs`);
  codecs.set(key, { rolled: true, ...codec });
  docOfKey.set(key, docId);
  derived.delete(key);
  byDoc.clear();
}

/**
 * The codec keys registered from an extraction rather than written by hand.
 * @type {Set<string>}
 */
const derived = new Set();

/**
 * Registers the codec of a table no codec was written for, derived from its extraction. A later `registerCodec` of the key replaces it and clears the mark.
 * @param {string} key
 * @param {TableCodec} codec
 * @param {string} docId
 */
export function registerDerivedCodec(key, codec, docId) {
  registerCodec(key, codec, docId);
  derived.add(key);
}

/**
 * Whether the codec of `key` was derived from its extraction.
 * @param {string} key
 * @returns {boolean}
 */
export const isDerivedCodec = (key) => derived.has(key);

/**
 * `<docId>.<tableId>` of every raw table: a page read only an importer reads, held for the session and never stored.
 * @type {Set<string>}
 */
const rawKeys = new Set();

/**
 * Adds to the raw tables.
 * @param {Iterable<string>} keys each `<docId>.<tableId>`
 */
export function declareRawTables(keys) {
  for (const key of keys) rawKeys.add(key);
}

/**
 * Whether a table is a raw table.
 * @param {string} docId
 * @param {string} tableId
 * @returns {boolean}
 */
export const isRawTable = (docId, tableId) => rawKeys.has(`${docId}.${tableId}`);

/**
 * One raw table a finished table is assembled from, and the book it owes it: the overlaying book where one reads it.
 * @typedef {{docId: string, tableId: string, book: string}} TableSource
 */

/**
 * `<docId>.<tableId>` of a finished table → its sources.
 * @type {Map<string, TableSource[]>}
 */
const tableSources = new Map();

/**
 * Adds to the sources the finished table `docId.tableId` is assembled from, each once.
 * @param {string} docId
 * @param {string} tableId
 * @param {Iterable<TableSource>} sources
 */
export function declareSources(docId, tableId, sources) {
  const key = `${docId}.${tableId}`;
  const held = tableSources.get(key) ?? [];
  for (const source of sources) {
    if (held.every((h) => h.docId !== source.docId || h.tableId !== source.tableId || h.book !== source.book)) held.push(source);
  }
  if (held.length) tableSources.set(key, held);
}

/**
 * The declared sources of a finished table; empty where none is declared.
 * @param {string} docId
 * @param {string} tableId
 * @returns {readonly TableSource[]}
 */
export const sourcesOf = (docId, tableId) => tableSources.get(`${docId}.${tableId}`) ?? [];

/**
 * The names of the tables a write left standing, until `takeStanding` reads them.
 * @type {Set<string>}
 */
const standing = new Set();

/**
 * Records that a write left the stored table `name` as it was.
 * @param {string} name
 */
export function noteStanding(name) {
  standing.add(name);
}

/**
 * The names recorded since the last call, each once; the record is emptied.
 * @returns {string[]}
 */
export function takeStanding() {
  const names = [...standing];
  standing.clear();
  return names;
}

/**
 * The keys of the tables a write failed on, until `takeUnwritten` reads them.
 * @type {Set<string>}
 */
const unwritten = new Set();

/**
 * Records that writing the table `key` failed.
 * @param {string} key
 */
export function noteUnwritten(key) {
  unwritten.add(key);
}

/**
 * The keys recorded since the last call; the record is emptied.
 * @returns {string[]}
 */
export function takeUnwritten() {
  const keys = [...unwritten];
  unwritten.clear();
  return keys;
}

/**
 * codec key → the document id it belongs to.
 * @type {Map<string, string>}
 */
const docOfKey = new Map();

/**
 * The document id of a registered codec key (`<docId>.<tableId>`).
 * @param {string} key
 * @returns {string}
 */
export const codecDocId = (key) => docOfKey.get(key) ?? key.slice(0, Math.max(key.indexOf("."), 0));

/**
 * The table id of a registered codec key.
 * @param {string} key
 * @returns {string}
 */
export const codecTableId = (key) => key.slice(codecDocId(key).length + 1);

/**
 * docId → its codec keys, built on first ask and dropped when a codec registers.
 * @type {Map<string, readonly string[]>}
 */
const byDoc = new Map();

/**
 * The codec keys of one document id, `<docId>.<tableId>`: a reader asks per read, so the list is kept rather than rebuilt from every key.
 * @param {string} docId
 * @returns {readonly string[]}
 */
export function codecKeysOf(docId) {
  const kept = byDoc.get(docId);
  if (kept) return kept;
  const keys = Object.freeze([...codecs.keys()].filter((key) => codecDocId(key) === docId));
  byDoc.set(docId, keys);
  return keys;
}

/**
 * The codec registered under `<docId>.<tableId>`, or null.
 * @param {string} key
 * @returns {TableCodec | null}
 */
export const codecFor = (key) => codecs.get(key) ?? null;

/**
 * Every registered codec key.
 * @returns {string[]}
 */
export const codecIds = () => [...codecs.keys()];

/** Forgets every codec (tests). */
export const resetCodecs = () => {
  codecs.clear();
  docOfKey.clear();
  byDoc.clear();
};

/**
 * The codec key an id belongs to, `table.<docId>.<tableId>[.<subKey>]` or the
 * same without `table.`: the longest registered key the id begins with, whole
 * dotted segments only. Null where no codec claims it.
 * @param {string | null | undefined} id
 * @returns {{key: string, docId: string, tableId: string, subKey: string|null}|null}
 */
export function parseTableId(id) {
  const rest = (id ?? "").replace(/^table\./u, "");
  /** @type {string | null} */
  let best = null;
  for (const key of codecs.keys()) {
    if ((rest === key || rest.startsWith(`${key}.`)) && (!best || key.length > best.length)) best = key;
  }
  if (!best) return null;
  return { key: best, docId: codecDocId(best), tableId: codecTableId(best), subKey: rest.length > best.length ? rest.slice(best.length + 1) : null };
}

/**
 * `table.<docId>.<tableId>[.<subKey>]`, the id a table document's stamp carries.
 * @param {string} docId
 * @param {string} tableId
 * @param {string | null} [subKey]
 * @returns {string}
 */
export const tableStampId = (docId, tableId, subKey = null) => `table.${docId}.${tableId}${subKey ? `.${subKey}` : ""}`;

/**
 * The document id a codec table is stored under in the rules compendium: 16
 * characters of `[A-Za-z0-9]` derived from its stamp id
 * (`table.<docId>.<tableId>[.<subKey>]`), so a table's place is known before any
 * document is read and a removal followed by an import writes the same id. Two
 * salted passes of `blockSum`; pure, and stable across sessions.
 * @param {string} stampId a table's stamp id, as `tableStampId` builds it
 * @returns {string}
 */
export const tableDocId = (stampId) => `${blockSum(`a|${stampId}`)}${blockSum(`b|${stampId}`)}`;

/**
 * Whether the rules compendium holds one table, by its stamped id in the pack's
 * startup index: the test the table source's `present` makes. A
 * writer of a figure derived from the table asks this beside `held` before it
 * writes or strips.
 * @param {string} docId
 * @param {string} tableId
 * @returns {boolean}
 */
export function packHoldsTable(docId, tableId) {
  const index = rulesPack()?.index;
  return canHas(index) && index.has(tableDocId(tableStampId(docId, tableId)));
}

/**
 * Whether a pack's index answers `has` (core's does; the library's typedef lists only `size` and `values`).
 * @param {unknown} index
 * @returns {index is {has: (id: string) => boolean}}
 */
function canHas(index) {
  return isRecord(index) && typeof index["has"] === "function";
}

/**
 * The stamped id of a table document or its data, when it is a codec table's, else null.
 * @param {{flags?: unknown} | null | undefined} table
 * @returns {string | null}
 */
export const stampedTableId = (table) => {
  const { cookbook } = ownFlags(table);
  const id = isRecord(cookbook) ? cookbook["id"] : undefined;
  return typeof id === "string" && id.startsWith("table.") ? id : null;
};

/* ------------------------- writing: table JSON to documents ------------------------- */

/**
 * The RollTable data a codec writes for one table: `codec.toDocs`, then every
 * document given the table's switches and columns (`rolled`, `validate: true`,
 * the codec's `columns`) and every result its stamp, `{part, sum}` and the
 * `book` and `cite` the codec set on it, the part its ordinal where the codec
 * named none. A document keeps its own
 * `flags["acks-extras"].rolled` where `toDocs` set one (a grid's index is not
 * rolled while its column tables are); the codec's `rolled` stands for the rest.
 * Sub-tables come first.
 * @param {TableCodec} codec
 * @param {object} table the table JSON
 * @param {CodecContext} [ctx] `{idFor(subKey) → string, uuidFor(subKey) → string}` and whatever the codec reads
 * @returns {{subKey: string|null, data: CodecDoc["data"]}[]}
 */
export function toDocsOf(codec, table, ctx = {}) {
  const out = codec.toDocs(table, ctx) ?? [];
  const columns = columnsOfCodec(codec, table);
  return out.map((doc) => stampDoc(codec, columns, doc));
}

/**
 * The columns a codec writes `table` with: what its page names where the codec says so, else its own.
 * @param {TableCodec} codec
 * @param {object} table
 * @returns {Column[]}
 */
export const columnsOfCodec = (codec, table) => codec.columnsFor?.(table) ?? codec.columns;

/**
 * One document of `toDocsOf`: the table's switches and columns on its flags, every result stamped.
 * @param {TableCodec} codec
 * @param {Column[]} columns the columns this table is written with
 * @param {CodecDoc} doc
 * @returns {{subKey: string|null, data: CodecDoc["data"]}}
 */
function stampDoc(codec, columns, { subKey = null, data }) {
  const own = ownFlags(data);
  const { rolled } = own;
  return {
    subKey,
    data: {
      ...data,
      flags: { ...data.flags, [MODULE_ID]: { ...own, columns: structuredClone(columns), rolled: rolled ?? codec.rolled !== false, validate: true } },
      results: (data.results ?? []).map((r, i) => stampResult(columns, r, i)),
    },
  };
}

/**
 * One result with its stamp `{part, sum, book, cite}`, the part its ordinal where the codec named none.
 * @param {Column[]} columns
 * @param {ResultData} r
 * @param {number} i the result's place in its table
 * @returns {ResultData}
 */
function stampResult(columns, r, i) {
  const { part, book, cite } = rowStamp(r);
  const sum = rowDigest(r, columns);
  return { ...r, flags: { ...r.flags, [MODULE_ID]: { ...ownFlags(r), cookbook: sourceStamp({ part: part ?? String(i + 1), sum, book, cite }) } } };
}

/* ------------------------- reading: documents to table JSON ------------------------- */

/**
 * Whether a table's columns are still the set its import wrote, by the digest on its stamp.
 * @param {{flags?: unknown} | null | undefined} doc
 * @returns {boolean}
 */
function columnsAsImported(doc) {
  const stamp = ownFlags(doc)["cookbook"];
  return isRecord(stamp) && columnsDigest(columnsOf(doc)) === stamp["sum"];
}

/**
 * A reader for `fromDocs`. `cell(doc, result, key)` reads one typed value
 * through the document's OWN columns: null where the column is gone, or the
 * value does not fit it. A null read for those two reasons is recorded in
 * `unread` (`Map` of `"<name>|<key>"` to `{name, key}`), so the caller can
 * say so once; a column an import from before it never wrote is not. `text(result)` is the result's words, `range(result)` its band.
 * @returns {Reader}
 */
export function makeReader() {
  /** @type {Map<string, {name: string, key: string}>} */
  const unread = new Map();
  /** @type {Map<unknown, boolean>} */
  const asImported = new Map();
  const untouched = (/** @type {{flags?: unknown} | null | undefined} */ doc) => {
    if (!asImported.has(doc)) asImported.set(doc, columnsAsImported(doc));
    return asImported.get(doc);
  };
  return {
    unread,
    text: (result) => htmlText(result?.description),
    range: (result) => rangeOf(result),
    cell(doc, result, key) {
      const column = columnsOf(doc).find((c) => c.key === key);
      const value = rowOf(result)[key];
      const note = () => unread.set(`${doc?.name ?? ""}|${key}`, { name: doc?.name ?? "", key });
      if (!column) {
        if (!untouched(doc)) note();
        return null;
      }
      if (isBlank(value)) return null;
      if (!fits(column, value)) {
        note();
        return null;
      }
      return value;
    },
  };
}

/**
 * What the Judge changed in a decoded table: the column set, the parts of the rows (a sub-table counts by its sub-key), and whether a row was added with no part.
 * @typedef {{columns: boolean, parts: string[], added: boolean}} Edited
 */

/**
 * One codec table decoded from its documents.
 * @param {string} key the codec key
 * @param {{subKey: string|null, doc: {name?: string, flags?: unknown, results?: ResultData[]}}[]} docs
 * @returns {{table: unknown, unread: {name: string, key: string}[], edited: Edited | null}|null} null where no codec is registered; `edited` is null where nothing was changed
 */
export function decodeTable(key, docs) {
  const codec = codecFor(key);
  if (!codec) return null;
  const reader = makeReader();
  const table = codec.fromDocs(docs, reader);
  const later = new Set([MISSING_KEY, ...(codec.later ?? [])]);
  return { table, unread: [...reader.unread.values()].filter((u) => !later.has(u.key)), edited: editedOf(codec, table, docs) };
}

/**
 * The Judge's changes in a decoded table, by the digests the import stamped: a row counts as `rowEdited` reads it, with the table's own stored columns as the set the import wrote before this codec's, and a column set counts where it is neither the codec's nor the stamp's `sum`.
 * @param {TableCodec} codec
 * @param {unknown} table what `fromDocs` read
 * @param {{subKey: string|null, doc: {flags?: unknown, results?: ResultData[]}}[]} docs
 * @returns {Edited | null}
 */
function editedOf(codec, table, docs) {
  const columns = columnsOfCodec(codec, /** @type {object} */ (table));
  const want = columnsDigest(columns);
  const later = [MISSING_KEY, ...(codec.later ?? [])];
  /** @type {Edited} */
  const out = { columns: false, parts: [], added: false };
  for (const { subKey, doc } of docs) {
    const own = columnsOf(doc);
    if (columnsDigest(own) !== want && !columnsAsImported(doc)) out.columns = true;
    const rows = (doc.results ?? []).filter((result) => rowEdited(result, columns, later, own));
    if (subKey !== null) {
      if (rows.length) out.parts.push(subKey);
      continue;
    }
    for (const result of rows) {
      if (rowStamp(result).part === undefined) out.added = true;
      else out.parts.push(partOf(result));
    }
  }
  return out.columns || out.added || out.parts.length ? out : null;
}

/**
 * A registry document's WORLD layer from its two sources: this
 * session's page reads of it (its raw tables) and the tables decoded from
 * documents. A decoded table wins a tie; `cites`,
 * `subCites` (`{tableId: {subKey: cite}}`) and `source` are filled from the
 * documents' stamps so `citeOf` still answers, and `edited` names the tables
 * the Judge changed (`decodeTable`).
 * @param {string} docId
 * @param {TableDoc | null} stored the page reads' document
 * @param {{tables: Record<string, unknown>, cites?: Record<string, string>, subCites?: Record<string, Record<string, string>>, edited?: Record<string, Edited>, book?: string|null}|null} decoded
 * @returns {TableDoc | null} null where neither source has the document
 */
export function worldLayer(docId, stored, decoded) {
  if (!stored && !decoded) return null;
  if (!decoded) return stored;
  const source = stored?.source ?? (decoded.book ? { book: decoded.book } : undefined);
  return {
    ...stored,
    id: docId,
    ...(source ? { source } : {}),
    cites: { ...stored?.cites, ...decoded.cites },
    subCites: { ...stored?.subCites, ...decoded.subCites },
    edited: { ...stored?.edited, ...decoded.edited },
    tables: { ...stored?.tables, ...decoded.tables },
  };
}

/* ------------------------- re-import: what is written, what is held ------------------------- */

/**
 * Whether a stored row is the Judge's: no stamp, or a digest that differs from
 * the one the import wrote. A row written before the `later` columns was summed
 * without them, so it is still the import's while it holds nothing in them and
 * its sum is its digest over the other columns. A row whose sum is its digest
 * over `was`, the column set the import wrote before this one replaced it,
 * is the import's too: a column the codec dropped or replaced no longer
 * enters the digest.
 * @param {ResultData} stored
 * @param {Column[]} columns
 * @param {string[]} [later]
 * @param {Column[] | null} [was]
 * @returns {boolean}
 */
const rowEdited = (stored, columns, later = [], was = null) => {
  const sum = rowStamp(stored).sum;
  if (!sum) return true;
  if (rowDigest(stored, columns) === sum) return false;
  if (was && rowDigest(stored, was) === sum) return false;
  const row = rowOf(stored);
  const added = later.filter((key) => columns.some((c) => c.key === key));
  if (!added.length || added.some((key) => !isBlank(row[key]))) return true;
  return rowDigest(stored, columns.filter((c) => !added.includes(c.key))) !== sum;
};

/**
 * A row's words and typed values for a held-edit report: the table's own data, never a book's.
 * @param {ResultData | null | undefined} result
 * @param {Column[]} columns
 * @returns {{text: string, range: (number | null)[] | null, values: Record<string, unknown>}}
 */
const rowFacts = (result, columns) => ({ text: htmlText(result?.description), range: result?.range ?? null, values: Object.fromEntries(columns.map((c) => [c.key, normalValue(rowOf(result)[c.key])])) });

/**
 * `desired` with the values of the `keys` taken from the stored row, and its `sum` taken over that.
 * @param {ResultData} desired
 * @param {ResultData} stored
 * @param {string[]} keys
 * @param {Column[]} columns
 * @returns {ResultData}
 */
function carryValues(desired, stored, keys, columns) {
  const row = { ...rowOf(desired) };
  const held = rowOf(stored);
  for (const key of keys) {
    if (key in held) row[key] = held[key];
    else delete row[key];
  }
  const own = { ...ownFlags(desired), row };
  const flags = { ...desired.flags, [MODULE_ID]: own };
  const carried = { ...desired, flags };
  const { part, book, cite } = rowStamp(desired);
  return { ...carried, flags: { ...flags, [MODULE_ID]: { ...own, cookbook: sourceStamp({ part, sum: rowDigest(carried, columns), book, cite }) } } };
}

/**
 * What a re-import does with a table's rows. A row is matched by its stamped
 * `part`. An unstamped row (no `part`) is the Judge's and is never touched. A
 * row whose incoming digest equals the stored one writes nothing and holds
 * nothing. An unedited row (its digest equals its `sum`, or it was written
 * before the codec's `later` columns, as `rowEdited` reads) is rewritten; an
 * edited one is held, and a `take` decision rewrites it. A stamped row the import no
 * longer writes is removed when unedited, held when edited. A row the import
 * writes that the table lacks is created, and one that no longer links a
 * document is removed and created, since an update would keep its link. A row whose digest is equal but whose
 * stamp names another `book` or `cite` is rewritten: nothing of the Judge's is
 * in it.
 *
 * @param {object} args
 * @param {StoredResult[] | null | undefined} args.stored the table's results (`{_id, range, description, flags}`)
 * @param {ResultData[] | null | undefined} args.desired the results `toDocsOf` wrote, stamped
 * @param {Column[]} args.columns the codec's columns
 * @param {Column[] | null} [args.own] the table's own columns: a codec key whose own column is gone or no longer
 *   equals the codec's is neither compared nor written, and keeps the value the row holds
 * @param {string[]} [args.later] the codec's `later` keys; `MISSING_KEY` is one for every codec
 * @param {Column[] | null} [args.was] the column set the table held before this import replaced it, where it did
 * @param {string} args.uuid the table's uuid, for the held edits' keys
 * @param {string} [args.name] the table's name
 * @param {string} [args.cite]
 * @param {Decision} [args.decision] as `decides` takes it
 * @returns {RowPlan}
 */
export function planRows({ stored, desired, columns, own = null, later = [], was = null, uuid, name = "", cite = "", decision = null }) {
  const ctx = { columns, added: [MISSING_KEY, ...later], was, uuid, name, cite, decision };
  const byPart = partIndex(stored);
  /** @type {RowPlan} */
  const plan = { create: [], update: [], remove: [], held: [] };
  /** @type {Set<string>} */
  const seen = new Set();
  const carried = own ? columns.filter((c) => own.every((o) => !sameColumn(o, c))).map((c) => c.key) : [];
  for (const incomingRow of desired ?? []) {
    const part = partOf(incomingRow);
    seen.add(part);
    const e = byPart.get(part);
    if (e) planIncoming(plan, ctx, { incomingRow, e, part, carried });
    else plan.create.push(incomingRow);
  }
  for (const [part, e] of byPart) {
    if (!seen.has(part)) planLeftover(plan, ctx, part, e);
  }
  return plan;
}

/**
 * A hand write's plan: rows matched by stamped `part`; a new one carries `{part}`
 * and no `sum`, a held one keeps its stamp, a stamped row the data lacks is
 * removed and an unstamped one kept. `dropped`: codec keys an update loses; `held` is always empty.
 * @param {object} args
 * @param {StoredResult[] | null | undefined} args.stored
 * @param {ResultData[] | null | undefined} args.desired the results `toDocsOf` wrote
 * @param {Column[]} args.columns the codec's columns
 * @returns {RowPlan}
 */
export function planHandRows({ stored, desired, columns }) {
  const byPart = partIndex(stored);
  /** @type {RowPlan & {dropped: Record<string, string[]>}} */
  const plan = { create: [], update: [], remove: [], held: [], dropped: {} };
  const seen = new Set();
  for (const incoming of desired ?? []) {
    const part = partOf(incoming);
    seen.add(part);
    const e = byPart.get(part);
    if (!e) {
      plan.create.push(withCookbook(incoming, sourceStamp({ part })));
      continue;
    }
    const moved = Boolean(e.documentUuid) && !incoming.documentUuid;
    if (!moved && rowDigest(e, columns) === rowDigest(incoming, columns)) continue;
    if (moved) {
      plan.remove.push(e._id);
      plan.create.push(withCookbook(incoming, sourceStamp({ part })));
      continue;
    }
    const held = rowOf(e);
    const row = rowOf(incoming);
    const gone = columns.map((c) => c.key).filter((key) => key in held && !(key in row));
    if (gone.length) plan.dropped[e._id] = gone;
    plan.update.push({ ...withCookbook(incoming, rowStamp(e)), _id: e._id });
  }
  for (const [part, e] of byPart) if (!seen.has(part)) plan.remove.push(e._id);
  return plan;
}

/**
 * `result` with its stamp replaced.
 * @param {ResultData} result
 * @param {object} cookbook
 * @returns {ResultData}
 */
const withCookbook = (result, cookbook) => ({ ...result, flags: { ...result.flags, [MODULE_ID]: { ...ownFlags(result), cookbook } } });

/**
 * The results of a table a hand write creates: each stamp keeps its `part` alone, with no `sum`.
 * @param {ResultData[]} results
 * @returns {ResultData[]}
 */
export const handStamped = (results) => results.map((result) => withCookbook(result, sourceStamp({ part: rowStamp(result).part })));

/**
 * A row update that names its stamp whole (a merge would leave a `book` or `cite` it no longer carries) and deletes the keys of `strays` from its values.
 * @param {ResultData} result
 * @param {string[]} strays the value keys the row loses
 * @returns {ResultData}
 */
export function stampedUpdate(result, strays) {
  const own = ownFlags(result);
  const row = strays.length ? { row: { ...rowOf(result), ...Object.fromEntries(strays.map((stray) => [stray, unset()])) } } : {};
  return { ...result, flags: { ...result.flags, [MODULE_ID]: { ...own, ...row, cookbook: replaced(own["cookbook"]) } } };
}

/**
 * What one table's rows are decided against: the codec's columns, the `later` keys, the held edits' address and the Judge's decision.
 * @typedef {{columns: Column[], added: string[], was: Column[] | null, uuid: string, name: string, cite: string, decision: Decision}} RowContext
 */

/** @typedef {ResultData & {_id: string}} StoredResult */

/** @typedef {{create: ResultData[], update: ResultData[], remove: string[], held: HeldEdit[], dropped?: Record<string, string[]>}} RowPlan */

/**
 * Plans a row the import writes that the table already holds, stored as `e`.
 * @param {RowPlan} plan
 * @param {RowContext} ctx
 * @param {{incomingRow: ResultData, e: StoredResult, part: string, carried: string[]}} row
 */
function planIncoming(plan, ctx, { incomingRow, e, part, carried }) {
  const { columns, added, was, uuid, name, cite, decision } = ctx;
  const d = carried.length ? carryValues(incomingRow, e, carried, columns) : incomingRow;
  if (rowDigest(e, columns) === rowStamp(d).sum) {
    if (!sameRowSource(rowStamp(e), rowStamp(d))) plan.update.push({ ...d, _id: e._id });
    return;
  }
  if (rowEdited(e, columns, added, was)) {
    const edit = heldEdit({ uuid, name, path: `results.${part}`, current: rowFacts(e, columns), page: rowFacts(d, columns), cite, unstamped: !rowStamp(e).sum });
    if (decides(decision, edit.key) !== "take") {
      plan.held.push(edit);
      return;
    }
  }
  // An update merges: a row that stops linking a document is replaced, or it keeps the link.
  if (e.documentUuid && !d.documentUuid) {
    plan.remove.push(e._id);
    plan.create.push(d);
  } else {
    plan.update.push({ ...d, _id: e._id });
  }
}

/**
 * Plans a stamped stored row `e` the import no longer writes: removed when unedited, held when edited.
 * @param {RowPlan} plan
 * @param {RowContext} ctx
 * @param {string} part
 * @param {StoredResult} e
 */
function planLeftover(plan, ctx, part, e) {
  const { columns, added, was, uuid, name, cite, decision } = ctx;
  if (!rowEdited(e, columns, added, was)) {
    plan.remove.push(e._id);
    return;
  }
  const edit = heldEdit({ uuid, name, path: `results.${part}`, current: rowFacts(e, columns), page: null, cite, unstamped: !rowStamp(e).sum });
  if (decides(decision, edit.key) === "take") plan.remove.push(e._id);
  else plan.held.push(edit);
}

/**
 * What a re-import does with a table's column set. The stamp's `sum` is the
 * digest of the set the import wrote. A stored set equal to the codec's needs
 * nothing; one equal to that digest (the Judge never changed it) is replaced;
 * a Judge's set is held, and `take` restores the codec's.
 *
 * @param {object} args
 * @param {Column[]} args.stored the table's own columns
 * @param {string|undefined} args.sum the table stamp's `sum`
 * @param {Column[]} args.columns the codec's columns
 * @param {string} args.uuid
 * @param {string} [args.name]
 * @param {string} [args.cite]
 * @param {Decision} [args.decision]
 * @returns {{write: boolean, held: HeldEdit|null}}
 */
export function planColumns({ stored, sum, columns, uuid, name = "", cite = "", decision = null }) {
  const want = columnsDigest(columns);
  const have = columnsDigest(stored);
  if (have === want) return { write: false, held: null };
  if (sum && have === sum) return { write: true, held: null };
  const edit = heldEdit({ uuid, name, path: "columns", current: stored, page: columns, cite, unstamped: !sum });
  return decides(decision, edit.key) === "take" ? { write: true, held: null } : { write: false, held: edit };
}

/**
 * What a re-import does with a table's die and words, which its stamp keeps no
 * record of: one that differs from the import's is held, and `take` writes the
 * import's. A die nobody changed (`dieFollows`) is rewritten without a question.
 * @param {object} args
 * @param {{formula?: string, description?: string}} args.stored
 * @param {{formula?: string, description?: string}} args.data the document the import builds
 * @param {() => boolean} args.dieFollows
 * @param {string} args.uuid
 * @param {string} args.name
 * @param {string} args.cite
 * @param {Decision} args.decision
 * @returns {{patch: {formula?: string | undefined, description?: string | undefined}, held: HeldEdit[]}}
 */
export function planHead({ stored, data, dieFollows, uuid, name, cite, decision }) {
  /** @type {{patch: {formula?: string | undefined, description?: string | undefined}, held: HeldEdit[]}} */
  const plan = { patch: {}, held: [] };
  /** @type {(path: "formula" | "description", follows: () => boolean) => void} */
  const settle = (path, follows) => {
    const edit = heldEdit({ uuid, name, path, current: stored[path], page: data[path], cite, unstamped: true });
    if (decides(decision, edit.key) === "take" || follows()) plan.patch[path] = data[path];
    else plan.held.push(edit);
  };
  if (stored.formula !== data.formula) settle("formula", dieFollows);
  if (htmlText(stored.description) !== htmlText(data.description)) settle("description", () => false);
  return plan;
}
