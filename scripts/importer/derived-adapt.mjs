// @ts-check
/**
 * The codec of a derived table: it reads and writes the table's JSON through
 * the rows a catalog codec stores. A write spreads each record, and each pair,
 * into its flat columns; a read nests the columns back and rebuilds each pair as
 * an array.
 */
import { isRecord } from "../lib/sheet-rows.mjs";
import { rowsOf } from "./derived-spec.mjs";

/** @typedef {import("../lib/rules/catalog.mjs").TableRow} TableRow */
/** @typedef {import("../lib/table-codecs.mjs").TableCodec} TableCodec */
/** @typedef {import("./derived-spec.mjs").Row} Row */

/**
 * How a table's JSON differs from the rows its codec stores.
 * @typedef {object} Adapt
 * @property {Record<string, Record<string, string[]>>} nest flat column → the path inside the record it came from, by record key
 * @property {string[][]} pairs the paths inside a row whose value is a pair, `[low, high]`, held as a `{min, max}` record between the table and its flat columns
 * @property {string | null} keyField the field a list row's key sits in, where the rows are a list
 */

/** @typedef {{row: TableRow, adapt: Adapt}} DerivedRow */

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
 * One row with each record the nest names spread into its flat columns.
 * @param {Row} given
 * @param {Adapt} adapt
 * @returns {Row}
 */
function flatRow(given, adapt) {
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
  return Object.fromEntries(out);
}

/**
 * One stored row with its flat columns put back into the records they came from.
 * @param {Row} row
 * @param {Adapt} adapt
 * @returns {Row}
 */
function nestedRow(row, adapt) {
  const flats = new Set(Object.values(adapt.nest).flatMap((fields) => Object.keys(fields)));
  const out = new Map(Object.entries(row).filter(([name]) => !flats.has(name)));
  for (const [head, fields] of Object.entries(adapt.nest)) {
    const held = out.get(head);
    const filled = Object.entries(fields).filter(([flat]) => row[flat] !== undefined && row[flat] !== null);
    if (filled.length > 0) out.set(head, filled.reduce((record, [flat, path]) => withPath(record, path, row[flat]), isRecord(held) ? held : {}));
  }
  return recordsAsPairs(Object.fromEntries(out), adapt.pairs);
}

/**
 * The shapes whose table the codec takes as it is: its members are figures or band lists, not records.
 * @type {ReadonlySet<TableRow["shape"]>}
 */
const WHOLE = new Set(["scalar", "bands", "grid"]);

/**
 * The table's JSON as the rows its codec stores.
 * @param {unknown} table
 * @param {TableRow} shape
 * @param {Adapt} adapt
 * @returns {Row}
 */
function storedOf(table, shape, adapt) {
  if (!isRecord(table)) return {};
  if (shape.shape === "record") return flatRow(table, adapt);
  if (adapt.keyField !== null || shape.shape === "rows") return { rows: rowsOf(table, "rows").map((value) => flatRow(value, adapt)) };
  if (WHOLE.has(shape.shape)) return table;
  return Object.fromEntries(Object.entries(table).map(([key, value]) => [key, isRecord(value) && value["__missing"] ? value : flatRow(isRecord(value) ? value : {}, adapt)]));
}

/**
 * The rows a codec read back as the table JSON they came from.
 * @param {Row} stored
 * @param {TableRow} shape
 * @param {Adapt} adapt
 * @returns {Row}
 */
function restoredOf(stored, shape, adapt) {
  if (shape.shape === "record") return nestedRow(stored, adapt);
  if (adapt.keyField !== null || shape.shape === "rows") return { rows: rowsOf(stored, "rows").map((value) => nestedRow(value, adapt)) };
  if (WHOLE.has(shape.shape)) return stored;
  return Object.fromEntries(Object.entries(stored).map(([key, value]) => [key, isRecord(value) && !value["__missing"] ? nestedRow(value, adapt) : value]));
}

/**
 * A codec that reads and writes the table's JSON through the rows a derived codec stores.
 * @param {TableCodec} base the codec of the derived row
 * @param {DerivedRow} derived
 * @returns {TableCodec}
 */
export function adaptCodec(base, { row: shape, adapt }) {
  /**
   * The table's JSON from the rows the base codec holds.
   * @param {unknown} stored
   * @returns {unknown}
   */
  const tableOf = (stored) => (isRecord(stored) ? restoredOf(stored, shape, adapt) : stored);
  const { grow } = base;
  return {
    ...base,
    toDocs: (table, ctx) => base.toDocs(storedOf(table, shape, adapt), ctx),
    fromDocs: (docs, read) => tableOf(base.fromDocs(docs, read)),
    ...(grow
      ? {
          grow(table, key, sub) {
            const grown = grow(storedOf(table, shape, adapt), key, sub);
            return grown === null ? null : tableOf(grown);
          },
        }
      : {}),
  };
}
