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
 * re-import writes and holds against those digests.
 *
 * Contract and ruling: docs/lib/API.md ("`tables`", table codecs) and
 * docs/lib/DECISIONS.md.
 */
import { MODULE_ID } from "./constants.mjs";
import { htmlText } from "./secrets.mjs";
import { sourceStamp } from "./source-stamp.mjs";
import { rulesPack } from "./library.mjs";
import { blockSum, decides, heldEdit } from "../importer/held-edits.mjs";

/** The types a table column may hold. */
export const COLUMN_TYPES = Object.freeze(["string", "integer", "number", "boolean", "choice", "json"]);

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
export const rangeFor = (min, max) => [Number.isFinite(min) ? min : -OPEN_END, Number.isFinite(max) ? max : OPEN_END];

/**
 * A result's `range` as band edges, an open end read back as null.
 * @param {number[]|{range?: number[]}} result a result, or its range
 * @returns {{min: number|null, max: number|null}}
 */
export function rangeOf(result) {
  const range = Array.isArray(result) ? result : result?.range;
  const [lo, hi] = Array.isArray(range) ? range : [];
  return { min: Number.isFinite(lo) && lo > -OPEN_END ? lo : null, max: Number.isFinite(hi) && hi < OPEN_END ? hi : null };
}

/* ------------------------- columns ------------------------- */

/** Whether a value is a data-field operator (a deletion), live or in its serialized form: never a value to check. */
export function isOperator(value) {
  if (value == null || typeof value !== "object") return false;
  const Operator = globalThis.foundry?.data?.operators?.DataFieldOperator;
  if (Operator && value instanceof Operator) return true;
  return "__$OPERATOR$__" in value;
}

const isBlank = (value) => value === undefined || value === null || value === "";

/** Whether `value` is plain JSON data: finite numbers, strings, booleans, null, arrays and plain objects. */
function isJsonData(value, depth = 0) {
  if (depth > 12) return false;
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((v) => isJsonData(v, depth + 1));
  if (typeof value !== "object" || isOperator(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  return Object.values(value).every((v) => isJsonData(v, depth + 1));
}

/** The Foundry data field a column's type is validated by, where `foundry.data.fields` is loaded; null for `json` and offline. */
function fieldFor(column) {
  const F = globalThis.foundry?.data?.fields;
  if (!F) return null;
  switch (column.type) {
    case "string": return new F.StringField({ blank: true });
    case "integer": return new F.NumberField({ integer: true, nullable: false });
    case "number": return new F.NumberField({ nullable: false });
    case "boolean": return new F.BooleanField();
    case "choice": return new F.StringField({ blank: true, choices: [...column.choices] });
    default: return null;
  }
}

/**
 * Whether `value` fits `column` (`{key, label, type, choices?, blank?}`). The
 * ONE verdict: the write-side check and every read go through it. A missing,
 * null or empty value fits where the column's `blank` is not false. A deletion
 * operator is never a value and never fits. The type test is pure; where
 * `foundry.data.fields` is loaded, the matching field's own validator must
 * agree as well (`StringField`, `NumberField`, `BooleanField`), and offline
 * the pure test stands alone. `json` is the pure test alone, and it holds
 * structure: a bare string is text that did not parse, and does not fit.
 * @param {{type: string, choices?: string[], blank?: boolean}} column
 * @param {unknown} value
 * @returns {boolean}
 */
export function fits(column, value) {
  if (isOperator(value)) return false;
  if (isBlank(value)) return column?.blank !== false;
  let pure;
  switch (column?.type) {
    case "string": pure = typeof value === "string"; break;
    case "integer": pure = typeof value === "number" && Number.isInteger(value); break;
    case "number": pure = typeof value === "number" && Number.isFinite(value); break;
    case "boolean": pure = typeof value === "boolean"; break;
    case "choice": pure = typeof value === "string" && Array.isArray(column.choices) && column.choices.includes(value); break;
    case "json": return typeof value !== "string" && isJsonData(value);
    default: return false;
  }
  if (!pure) return false;
  try {
    return !fieldFor(column)?.validate(value);
  } catch {
    return true;
  }
}

/** JSON with object keys in sorted order and `undefined` dropped, so equal data digests equally. */
function canon(value) {
  if (Array.isArray(value)) return `[${value.map(canon).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canon(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** A column as its digest sees it: the five fields, defaults made explicit. */
const columnShape = (c) => ({ key: c.key, label: c.label ?? "", type: c.type, choices: Array.isArray(c.choices) ? [...c.choices] : null, blank: c.blank !== false });

/** Whether two columns are the same column: key, label, type, choices and blank. */
export const sameColumn = (a, b) => canon(columnShape(a)) === canon(columnShape(b));

/**
 * The digest of a column set: what the table's stamp holds as `sum`, so a
 * re-import can tell a set the Judge changed from the set the import wrote.
 * Independent of the order the columns stand in.
 * @param {object[]} columns
 * @returns {string}
 */
export function columnsDigest(columns) {
  const shapes = (columns ?? []).map(columnShape).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return blockSum(canon(shapes));
}

/**
 * The problems a column set has, as short codes: `key` (missing, or holding a
 * dot, which would nest when an update expands it), `dupe`, `type`, `choices`.
 * @param {object[]} columns
 * @returns {string[]}
 */
export function columnProblems(columns) {
  const out = [];
  const seen = new Set();
  for (const c of columns ?? []) {
    if (typeof c?.key !== "string" || !c.key || c.key.includes(".")) out.push("key");
    else if (seen.has(c.key)) out.push("dupe");
    else seen.add(c.key);
    if (!COLUMN_TYPES.includes(c?.type)) out.push("type");
    if (c?.type === "choice" && !(Array.isArray(c.choices) && c.choices.length && c.choices.every((x) => typeof x === "string"))) out.push("choices");
  }
  return out;
}

/* ------------------------- rows ------------------------- */

/**
 * Text as the HTML a result's `description` holds: escaped, in one paragraph.
 * A codec's `toDocs` writes every text through it, so `htmlText` reads back the
 * same words.
 * @param {string} text
 * @returns {string}
 */
export const htmlOf = (text) => `<p>${String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`;

/** The typed values a result holds, `flags["acks-extras"].row`, or `{}`. */
export const rowOf = (result) => {
  const row = result?.flags?.[MODULE_ID]?.row;
  return row && typeof row === "object" ? row : {};
};

/** A table's own column set, `flags["acks-extras"].columns`, or `[]`. */
export const columnsOf = (table) => {
  const columns = table?.flags?.[MODULE_ID]?.columns;
  return Array.isArray(columns) ? columns : [];
};

/** The row's stamp, `flags["acks-extras"].cookbook`, or `{}`. */
const rowStamp = (result) => result?.flags?.[MODULE_ID]?.cookbook ?? {};

/** Whether two row stamps name the same book and page; a row carries them only where they differ from its table's. */
const sameRowSource = (a, b) => (a.book ?? undefined) === (b.book ?? undefined) && (a.cite ?? undefined) === (b.cite ?? undefined);

/**
 * Whether any row the import writes holds a stamp whose `book` or `cite` differs
 * from the stored row of the same part: a provenance move, which a digest of
 * the row's words and figures does not see. A part the table does not hold yet
 * is not a move.
 * @param {object[]} stored the table's results
 * @param {object[]} desired the results `toDocsOf` wrote
 * @returns {boolean}
 */
export function rowSourcesMoved(stored, desired) {
  const byPart = new Map((stored ?? []).filter((r) => rowStamp(r).part !== undefined).map((r) => [String(rowStamp(r).part), r]));
  return (desired ?? []).some((d) => byPart.has(String(rowStamp(d).part)) && !sameRowSource(rowStamp(byPart.get(String(rowStamp(d).part))), rowStamp(d)));
}

const normalValue = (v) => (isBlank(v) ? null : v);

/**
 * The digest of one row: its words (`htmlText`, so storage's `&amp;` and the
 * editor's `<p>` never read as an edit), its range, the document it links
 * (`documentUuid`, a missing link and null alike) and the values of the given
 * columns, a missing value and null alike. Columns the Judge added are not in
 * `columns` and are not read.
 * @param {{range?: number[], description?: string, flags?: object}} result
 * @param {object[]} columns the codec's columns
 * @returns {string}
 */
export function rowDigest(result, columns) {
  const row = rowOf(result);
  const [lo, hi] = Array.isArray(result?.range) ? result.range : [null, null];
  return blockSum(canon({ text: htmlText(result?.description), range: [lo ?? null, hi ?? null], link: result?.documentUuid ?? null, values: (columns ?? []).map((c) => [c.key, normalValue(row[c.key])]) }));
}

/**
 * Rows of a table (`{range, description, flags}`) that do not fit its column
 * set, as `{ordinal, key}` (the row's 1-based place in range order, the
 * column). A key with no column is not checked.
 * @param {object[]} columns
 * @param {object[]} results
 * @returns {{ordinal: number, key: string}[]}
 */
export function unfitRows(columns, results) {
  const byKey = new Map((columns ?? []).map((c) => [c.key, c]));
  const ordered = [...(results ?? [])].map((r, i) => ({ r, i })).sort((a, b) => (a.r?.range?.[0] ?? 0) - (b.r?.range?.[0] ?? 0) || a.i - b.i);
  const out = [];
  ordered.forEach(({ r }, n) => {
    for (const [key, value] of Object.entries(rowOf(r))) {
      const column = byKey.get(key);
      if (column && !isOperator(value) && !fits(column, value)) out.push({ ordinal: n + 1, key });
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
 * @typedef {{columns: object[], rolled: boolean, toDocs: Function, fromDocs: Function, later?: string[]}} TableCodec
 */

/** The key of the column that marks a result as the place of a row the import could not read (`table-shapes.mjs` `MISSING_COLUMN`). */
export const MISSING_KEY = "missing";

/** codec key (`<docId>.<tableId>`) → codec. */
const codecs = new Map();

/**
 * Register the codec of one table. The key is `<docId>.<tableId>`; re-registering
 * replaces. Register at module import, before `init`: the table source answers which
 * tables exist from these keys.
 * @param {string} key
 * @param {TableCodec} codec
 */
export function registerCodec(key, codec) {
  if (!/^[^.]+\.[^\s]+$/.test(String(key ?? ""))) throw new Error(`registerCodec: "${key}" is not <docId>.<tableId>`);
  const problems = columnProblems(codec?.columns);
  if (problems.length) throw new Error(`registerCodec: "${key}" columns are not valid (${[...new Set(problems)].join(", ")})`);
  if (typeof codec?.toDocs !== "function" || typeof codec?.fromDocs !== "function") throw new Error(`registerCodec: "${key}" needs toDocs and fromDocs`);
  codecs.set(key, { rolled: true, ...codec });
  byDoc.clear();
}

/** docId → its codec keys, built on first ask and dropped when a codec registers. */
const byDoc = new Map();

/** The codec keys of one document id, `<docId>.<tableId>`: a reader asks per read, so the list is kept rather than rebuilt from every key. */
export function codecKeysOf(docId) {
  let keys = byDoc.get(docId);
  if (!keys) byDoc.set(docId, (keys = Object.freeze([...codecs.keys()].filter((key) => key.startsWith(`${docId}.`)))));
  return keys;
}

/** The codec registered under `<docId>.<tableId>`, or null. */
export const codecFor = (key) => codecs.get(key) ?? null;

/** Every registered codec key. */
export const codecIds = () => [...codecs.keys()];

/** Forgets every codec (tests). */
export const resetCodecs = () => {
  codecs.clear();
  byDoc.clear();
};

/**
 * The codec key an id belongs to, `table.<docId>.<tableId>[.<subKey>]` or the
 * same without `table.`: the longest registered key the id begins with, whole
 * dotted segments only. Null where no codec claims it.
 * @param {string} id
 * @returns {{key: string, docId: string, tableId: string, subKey: string|null}|null}
 */
export function parseTableId(id) {
  const rest = String(id ?? "").replace(/^table\./, "");
  let best = null;
  for (const key of codecs.keys()) {
    if ((rest === key || rest.startsWith(`${key}.`)) && (!best || key.length > best.length)) best = key;
  }
  if (!best) return null;
  const dot = best.indexOf(".");
  return { key: best, docId: best.slice(0, dot), tableId: best.slice(dot + 1), subKey: rest.length > best.length ? rest.slice(best.length + 1) : null };
}

/** `table.<docId>.<tableId>[.<subKey>]`, the id a table document's stamp carries. */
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
 * startup index: the test the table source's `present` makes. A table an older
 * import left in the `importedTables` setting does not count, so a writer of a
 * figure derived from the table asks this beside `held` before it writes or
 * strips.
 * @param {string} docId
 * @param {string} tableId
 * @returns {boolean}
 */
export const packHoldsTable = (docId, tableId) => !!rulesPack()?.index?.has(tableDocId(tableStampId(docId, tableId)));

/** The stamped id of a table document or its data, when it is a codec table's, else null. */
export const stampedTableId = (table) => {
  const id = table?.flags?.[MODULE_ID]?.cookbook?.id;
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
 * @param {object} [ctx] `{idFor(subKey) → string, uuidFor(subKey) → string}` and whatever the codec reads
 * @returns {{subKey: string|null, data: object}[]}
 */
export function toDocsOf(codec, table, ctx = {}) {
  const out = codec.toDocs(table, ctx) ?? [];
  return out.map(({ subKey = null, data }) => ({
    subKey,
    data: {
      ...data,
      flags: { ...data.flags, [MODULE_ID]: { ...data.flags?.[MODULE_ID], columns: structuredClone(codec.columns), rolled: data.flags?.[MODULE_ID]?.rolled ?? codec.rolled !== false, validate: true } },
      results: (data.results ?? []).map((r, i) => {
        const part = r.flags?.[MODULE_ID]?.cookbook?.part ?? String(i + 1);
        const sum = rowDigest(r, codec.columns);
        const { book, cite } = r.flags?.[MODULE_ID]?.cookbook ?? {};
        return { ...r, flags: { ...r.flags, [MODULE_ID]: { ...r.flags?.[MODULE_ID], cookbook: sourceStamp({ part, sum, book, cite }) } } };
      }),
    },
  }));
}

/* ------------------------- reading: documents to table JSON ------------------------- */

/**
 * A reader for `fromDocs`. `cell(doc, result, key)` reads one typed value
 * through the document's OWN columns: null where the column is gone, or the
 * value does not fit it. A null read for those two reasons is recorded in
 * `unread` (`Map` of `"<name>|<key>"` to `{name, key}`), so the caller can
 * say so once. `text(result)` is the result's words, `range(result)` its band.
 * @returns {{cell: Function, text: Function, range: Function, unread: Map<string, {name: string, key: string}>}}
 */
export function makeReader() {
  const unread = new Map();
  return {
    unread,
    text: (result) => htmlText(result?.description),
    range: (result) => rangeOf(result),
    cell(doc, result, key) {
      const column = columnsOf(doc).find((c) => c.key === key);
      const value = rowOf(result)[key];
      const note = () => unread.set(`${doc?.name ?? ""}|${key}`, { name: doc?.name ?? "", key });
      if (!column) {
        note();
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
 * One codec table decoded from its documents.
 * @param {string} key the codec key
 * @param {{subKey: string|null, doc: object}[]} docs
 * @returns {{table: object, unread: {name: string, key: string}[]}|null} null where no codec is registered
 */
export function decodeTable(key, docs) {
  const codec = codecFor(key);
  if (!codec) return null;
  const reader = makeReader();
  const table = codec.fromDocs(docs, reader);
  const later = new Set([MISSING_KEY, ...(codec.later ?? [])]);
  return { table, unread: [...reader.unread.values()].filter((u) => !later.has(u.key)) };
}

/**
 * A registry document's WORLD layer from its two sources: what the
 * `importedTables` setting still holds for it (tables with no codec) and the
 * tables decoded from documents. A decoded table wins a tie; `cites`,
 * `subCites` (`{tableId: {subKey: cite}}`) and `source` are filled from the
 * documents' stamps so `citeOf` still answers.
 * @param {string} docId
 * @param {object|null} stored the setting's document
 * @param {{tables: object, cites?: object, subCites?: object, book?: string|null}|null} decoded
 * @returns {object|null} null where neither source has the document
 */
export function worldLayer(docId, stored, decoded) {
  if (!stored && !decoded) return null;
  if (!decoded) return stored;
  const source = stored?.source ?? (decoded.book ? { book: decoded.book } : undefined);
  return {
    ...(stored ?? {}),
    id: docId,
    ...(source ? { source } : {}),
    cites: { ...(stored?.cites ?? {}), ...(decoded.cites ?? {}) },
    subCites: { ...(stored?.subCites ?? {}), ...(decoded.subCites ?? {}) },
    tables: { ...(stored?.tables ?? {}), ...decoded.tables },
  };
}

/* ------------------------- re-import: what is written, what is held ------------------------- */

/**
 * Whether a stored row is the Judge's: no stamp, or a digest that differs from
 * the one the import wrote. A row written before the `later` columns was summed
 * without them, so it is still the import's while it holds nothing in them and
 * its sum is its digest over the other columns.
 */
const rowEdited = (stored, columns, later = []) => {
  const sum = rowStamp(stored).sum;
  if (!sum) return true;
  if (rowDigest(stored, columns) === sum) return false;
  const row = rowOf(stored);
  const added = later.filter((key) => columns.some((c) => c.key === key));
  if (!added.length || added.some((key) => !isBlank(row[key]))) return true;
  return rowDigest(stored, columns.filter((c) => !added.includes(c.key))) !== sum;
};

/** A row's words and typed values for a held-edit report: the table's own data, never a book's. */
const rowFacts = (result, columns) => ({ text: htmlText(result?.description), range: result?.range ?? null, values: Object.fromEntries(columns.map((c) => [c.key, normalValue(rowOf(result)[c.key])])) });

/** `desired` with the values of the `keys` taken from the stored row, and its `sum` taken over that. */
function carryValues(desired, stored, keys, columns) {
  const row = { ...rowOf(desired) };
  for (const key of keys) {
    if (key in rowOf(stored)) row[key] = rowOf(stored)[key];
    else delete row[key];
  }
  const flags = { ...desired.flags, [MODULE_ID]: { ...desired.flags?.[MODULE_ID], row } };
  const carried = { ...desired, flags };
  const { book, cite } = rowStamp(desired);
  return { ...carried, flags: { ...flags, [MODULE_ID]: { ...flags[MODULE_ID], cookbook: sourceStamp({ part: rowStamp(desired).part, sum: rowDigest(carried, columns), book, cite }) } } };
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
 * @param {object[]} args.stored the table's results (`{_id, range, description, flags}`)
 * @param {object[]} args.desired the results `toDocsOf` wrote, stamped
 * @param {object[]} args.columns the codec's columns
 * @param {object[]} [args.own] the table's own columns: a codec key whose own column is gone or no longer
 *   equals the codec's is neither compared nor written, and keeps the value the row holds
 * @param {string[]} [args.later] the codec's `later` keys; `MISSING_KEY` is one for every codec
 * @param {string} args.uuid the table's uuid, for the held edits' keys
 * @param {string} [args.name] the table's name
 * @param {string} [args.cite]
 * @param {unknown} [args.decision] as `decides` takes it
 * @returns {{create: object[], update: object[], remove: string[], held: object[]}}
 */
export function planRows({ stored, desired, columns, own = null, later = [], uuid, name = "", cite = "", decision = null }) {
  const added = [MISSING_KEY, ...later];
  const byPart = new Map();
  for (const r of stored ?? []) {
    const part = rowStamp(r).part;
    if (part !== undefined) byPart.set(String(part), r);
  }
  const plan = { create: [], update: [], remove: [], held: [] };
  const seen = new Set();
  const carried = own ? columns.filter((c) => !own.some((o) => sameColumn(o, c))).map((c) => c.key) : [];
  for (const incomingRow of desired ?? []) {
    const part = String(rowStamp(incomingRow).part);
    seen.add(part);
    const e = byPart.get(part);
    if (!e) {
      plan.create.push(incomingRow);
      continue;
    }
    const d = carried.length ? carryValues(incomingRow, e, carried, columns) : incomingRow;
    const incoming = rowStamp(d).sum;
    if (rowDigest(e, columns) === incoming) {
      if (!sameRowSource(rowStamp(e), rowStamp(d))) plan.update.push({ ...d, _id: e._id });
      continue;
    }
    if (rowEdited(e, columns, added)) {
      const edit = heldEdit({ uuid, name, path: `results.${part}`, current: rowFacts(e, columns), page: rowFacts(d, columns), cite, unstamped: !rowStamp(e).sum });
      if (decides(decision, edit.key) !== "take") {
        plan.held.push(edit);
        continue;
      }
    }
    // An update merges: a row that stops linking a document is replaced, or it keeps the link.
    if (e.documentUuid && !d.documentUuid) {
      plan.remove.push(e._id);
      plan.create.push(d);
    } else plan.update.push({ ...d, _id: e._id });
  }
  for (const [part, e] of byPart) {
    if (seen.has(part)) continue;
    if (!rowEdited(e, columns, added)) {
      plan.remove.push(e._id);
      continue;
    }
    const edit = heldEdit({ uuid, name, path: `results.${part}`, current: rowFacts(e, columns), page: null, cite, unstamped: !rowStamp(e).sum });
    if (decides(decision, edit.key) === "take") plan.remove.push(e._id);
    else plan.held.push(edit);
  }
  return plan;
}

/**
 * What a re-import does with a table's column set. The stamp's `sum` is the
 * digest of the set the import wrote. A stored set equal to the codec's needs
 * nothing; one equal to that digest (the Judge never changed it) is replaced;
 * a Judge's set is held, and `take` restores the codec's.
 *
 * @param {object} args
 * @param {object[]} args.stored the table's own columns
 * @param {string|undefined} args.sum the table stamp's `sum`
 * @param {object[]} args.columns the codec's columns
 * @param {string} args.uuid
 * @param {string} [args.name]
 * @param {string} [args.cite]
 * @param {unknown} [args.decision]
 * @returns {{write: boolean, held: object|null}}
 */
export function planColumns({ stored, sum, columns, uuid, name = "", cite = "", decision = null }) {
  const want = columnsDigest(columns);
  const have = columnsDigest(stored);
  if (have === want) return { write: false, held: null };
  if (sum && have === sum) return { write: true, held: null };
  const edit = heldEdit({ uuid, name, path: "columns", current: stored, page: columns, cite, unstamped: !sum });
  return decides(decision, edit.key) === "take" ? { write: true, held: null } : { write: false, held: edit };
}
