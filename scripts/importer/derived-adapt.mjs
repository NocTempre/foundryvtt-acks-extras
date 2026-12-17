// @ts-check
/**
 * The codec of a derived table: it reads and writes the table's JSON through
 * the rows a catalog codec stores. A write strips the structure the extraction
 * merges in, unwraps the path the rows sit under and spreads each record, and each
 * pair, into its flat columns; a read nests the columns back, rebuilds each pair as
 * an array, restores the values a row spec states and merges the structure in again.
 */
import { isRecord } from "../lib/sheet-rows.mjs";
import { rowsOf } from "./derived-spec.mjs";

/** @typedef {import("../lib/rules/catalog.mjs").TableRow} TableRow */
/** @typedef {import("../lib/table-codecs.mjs").TableCodec} TableCodec */
/** @typedef {import("./derived-spec.mjs").Row} Row */
/** @typedef {import("./derived-columns.mjs").Scalar} Scalar */

/**
 * How a table's JSON differs from the rows its codec stores.
 * @typedef {object} Adapt
 * @property {string[]} path the keys the rows sit under in the table JSON
 * @property {Row | null} merge the structure the extraction merges in, rebuilt on read
 * @property {Record<string, Record<string, string[]>>} nest flat column → the path inside the record it came from, by record key
 * @property {Record<string, Row>} statics the values a row spec states that no column holds, by row key
 * @property {string[][]} pairs the paths inside a row whose value is a pair, `[low, high]`, held as a `{min, max}` record between the table and its flat columns
 * @property {string | null} nameKey the column that holds a row key the page's own words fold to
 * @property {string | null} keyField the field a list row's key sits in, where the rows are a list
 * @property {Scalar | null} headerCell the type of every cell, where the columns are the page's header words
 */

/** @typedef {{row: TableRow, adapt: Adapt}} DerivedRow */

/**
 * `target` with `source` merged in, deeply, as `extractTable` merges an emit's structure.
 * @param {Row} target
 * @param {Row} source
 * @returns {Row}
 */
function mergeDeep(target, source) {
  const out = { ...target };
  for (const [key, value] of Object.entries(source)) {
    const held = out[key];
    out[key] = isRecord(value) ? mergeDeep(isRecord(held) ? held : {}, value) : structuredClone(value);
  }
  return out;
}

/**
 * `table` less the structure `merge` supplies, as a copy.
 * @param {unknown} table
 * @param {Row} merge
 * @returns {unknown}
 */
function strip(table, merge) {
  if (!isRecord(table)) return table;
  /** @type {Map<string, unknown>} */
  const kept = new Map();
  for (const [key, value] of Object.entries(table)) {
    const supplied = merge[key];
    if (!(key in merge)) kept.set(key, value);
    else if (isRecord(supplied) && isRecord(value)) kept.set(key, strip(value, supplied));
  }
  return Object.fromEntries(kept);
}

/**
 * The value at `path` inside a record.
 * @param {unknown} record
 * @param {string[]} path
 * @returns {unknown}
 */
const valueAt = (record, path) => path.reduce((at, step) => (isRecord(at) ? at[step] : undefined), record);

/**
 * `record` with `value` set at `path`, the records on the way made where missing.
 * @param {Row} record
 * @param {string[]} path
 * @param {unknown} value
 * @returns {Row}
 */
function withPath(record, path, value) {
  const [head, ...rest] = path;
  if (head === undefined) return record;
  const held = record[head];
  return { ...record, [head]: rest.length > 0 ? withPath(isRecord(held) ? held : {}, rest, value) : value };
}

/**
 * `row` with each pair at `paths` held as a `{min, max}` record.
 * @param {Row} row
 * @param {string[][]} paths
 * @returns {Row}
 */
function pairsAsRecords(row, paths) {
  return paths.reduce((out, path) => {
    const found = valueAt(out, path);
    if (!Array.isArray(found)) return out;
    /** @type {unknown[]} */
    const pair = found;
    const [min = null, max = null] = pair;
    return withPath(out, path, { min, max });
  }, row);
}

/**
 * `row` with each `{min, max}` record at `paths` rebuilt as the pair `[min, max]`.
 * @param {Row} row
 * @param {string[][]} paths
 * @returns {Row}
 */
function recordsAsPairs(row, paths) {
  return paths.reduce((out, path) => {
    const record = valueAt(out, path);
    return isRecord(record) ? withPath(out, path, [record["min"] ?? null, record["max"] ?? null]) : out;
  }, row);
}

/**
 * One row with each record the nest names spread into its flat columns, and a stated value dropped.
 * @param {Row} given
 * @param {Adapt} adapt
 * @param {string} key the row's key
 * @returns {Row}
 */
function flatRow(given, adapt, key) {
  const row = pairsAsRecords(given, adapt.pairs);
  const heads = new Set(Object.keys(adapt.nest));
  const out = new Map(Object.entries(row).filter(([name]) => !heads.has(name)));
  for (const [head, fields] of Object.entries(adapt.nest)) {
    const record = row[head];
    if (!isRecord(record)) continue;
    for (const [flat, path] of Object.entries(fields)) {
      const value = valueAt(record, path);
      if (value !== undefined) out.set(flat, value);
    }
  }
  for (const stated of Object.keys(adapt.statics[key] ?? {})) out.delete(stated);
  return Object.fromEntries(out);
}

/**
 * One stored row with its flat columns put back into the records they came from and its stated values restored.
 * @param {Row} row
 * @param {Adapt} adapt
 * @param {string} key the row's key
 * @returns {Row}
 */
function nestedRow(row, adapt, key) {
  const flats = new Set(Object.values(adapt.nest).flatMap((fields) => Object.keys(fields)));
  const out = new Map(Object.entries(row).filter(([name]) => !flats.has(name)));
  for (const [head, fields] of Object.entries(adapt.nest)) {
    const held = out.get(head);
    const filled = Object.entries(fields).filter(([flat]) => row[flat] !== undefined && row[flat] !== null);
    if (filled.length > 0) out.set(head, filled.reduce((record, [flat, path]) => withPath(record, path, row[flat]), isRecord(held) ? held : {}));
  }
  for (const [name, value] of Object.entries(structuredClone(adapt.statics[key] ?? {}))) out.set(name, value);
  return recordsAsPairs(Object.fromEntries(out), adapt.pairs);
}

/**
 * The text of a row's key where it sits in a field of the row.
 * @param {Row} row
 * @param {string | null} field
 * @returns {string}
 */
const keyIn = (row, field) => String(row[field ?? ""]);

/**
 * The table's JSON as the rows its codec stores.
 * @param {unknown} table
 * @param {TableRow} shape
 * @param {Adapt} adapt
 * @returns {Row}
 */
function storedOf(table, shape, adapt) {
  const found = (adapt.merge ? strip(table, adapt.merge) : table);
  const at = adapt.path.reduce((inner, step) => (isRecord(inner) ? inner[step] : undefined), found);
  if (!isRecord(at)) return {};
  const { nameKey } = adapt;
  if (shape.shape === "record") return flatRow(at, adapt, "");
  if (nameKey) return { rows: Object.entries(at).map(([key, value]) => flatRow({ [nameKey]: key, ...(isRecord(value) ? value : {}) }, adapt, key)) };
  if (adapt.keyField !== null || shape.shape === "rows") return { rows: rowsOf(at, "rows").map((value) => flatRow(value, adapt, keyIn(value, adapt.keyField))) };
  if (shape.shape === "scalar") return at;
  return Object.fromEntries(Object.entries(at).map(([key, value]) => [key, isRecord(value) && value["__missing"] ? value : flatRow(isRecord(value) ? value : {}, adapt, key)]));
}

/**
 * The rows a codec read back as the table JSON they came from.
 * @param {Row} stored
 * @param {TableRow} shape
 * @param {Adapt} adapt
 * @returns {unknown}
 */
function restoredOf(stored, shape, adapt) {
  const { nameKey } = adapt;
  if (shape.shape === "record") return nestedRow(stored, adapt, "");
  if (nameKey) {
    return Object.fromEntries(rowsOf(stored, "rows").map((value) => {
      const { [nameKey]: key, ...rest } = value;
      return [String(key), nestedRow(rest, adapt, String(key))];
    }));
  }
  if (adapt.keyField !== null || shape.shape === "rows") return { rows: rowsOf(stored, "rows").map((value) => nestedRow(value, adapt, keyIn(value, adapt.keyField))) };
  if (shape.shape === "scalar") return stored;
  return Object.fromEntries(Object.entries(stored).map(([key, value]) => [key, isRecord(value) && !value["__missing"] ? nestedRow(value, adapt, key) : value]));
}

/**
 * A codec that reads and writes the table's JSON through the rows a derived codec stores.
 * @param {TableCodec} base the codec of the derived row
 * @param {DerivedRow} derived
 * @returns {TableCodec}
 */
export function adaptCodec(base, { row: shape, adapt }) {
  return {
    ...base,
    toDocs: (table, ctx) => base.toDocs(storedOf(table, shape, adapt), ctx),
    fromDocs(docs, read) {
      const stored = base.fromDocs(docs, read);
      const at = isRecord(stored) ? restoredOf(stored, shape, adapt) : stored;
      const wrapped = [...adapt.path].reverse().reduce((inner, key) => ({ [key]: inner }), at);
      return adapt.merge ? mergeDeep(isRecord(wrapped) ? wrapped : {}, adapt.merge) : wrapped;
    },
  };
}
