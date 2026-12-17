// @ts-check
/**
 * The catalog row of every table an extraction reads and no codec was written
 * for, derived from the extraction itself: each cell's pattern, each value's
 * take, each row's `set` and label pattern name the type of the column they
 * fill (`PATTERN_TYPES`, `TAKE_TYPES`), so a table is stored as one typed
 * result per row and never as one JSON value per row. A record a cell reads
 * becomes columns joined by `_`; a value no column holds (a list) leaves its
 * table uncoded (`LIST_TABLES`). `registerDerivedCodecs` registers the codec of
 * each, after every codec written by hand, so a table with one is never derived.
 */
import "../lib/wound-codecs.mjs";
import "../lib/encounter-codecs.mjs";
import "../lib/people-codecs.mjs";
import "../lib/treasure-codecs.mjs";
import "../lib/harvest-codecs.mjs";
import "../lib/calendar-codecs.mjs";
import "../lib/equipment-codecs.mjs";
import "../lib/henchmen-codecs.mjs";
import "../lib/magic-item-codecs.mjs";
import { codecOfRow } from "../lib/rules/catalog.mjs";
import { codecFor, columnsOf, registerDerivedCodec } from "../lib/table-codecs.mjs";
import { dieOf, keyedResults, mainOf, readCols, stampedIn, tableData, tableName } from "../lib/table-shapes.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { PATTERN_TYPES, TAKE_TYPES, cellPatternOf } from "./table-extract.mjs";

/** @typedef {import("./table-extract.mjs").ValueType} ValueType */
/** @typedef {import("../lib/rules/catalog.mjs").TableRow} TableRow */
/** @typedef {import("../lib/rules/catalog.mjs").ColumnSpec} ColumnSpec */
/** @typedef {import("../lib/table-codecs.mjs").TableCodec} TableCodec */
/** @typedef {import("../lib/table-codecs.mjs").Column} Column */
/** @typedef {"string" | "integer" | "number" | "boolean"} Scalar */
/** @typedef {Record<string, unknown>} Row */

/**
 * How a table's JSON differs from the rows its codec stores.
 * @typedef {object} Adapt
 * @property {string[]} path the keys the rows sit under in the table JSON
 * @property {Row | null} merge the structure the extraction merges in, rebuilt on read
 * @property {Record<string, Record<string, string[]>>} nest flat column → the path inside the record it came from, by record key
 * @property {Record<string, Row>} statics the values a row spec states that no column holds, by row key
 * @property {string | null} nameKey the column that holds a row key the page's own words fold to
 * @property {string | null} keyField the field a list row's key sits in, where the rows are a list
 * @property {Scalar | null} headerCell the type of every cell, where the columns are the page's header words
 */

/** @typedef {{row: TableRow, adapt: Adapt}} DerivedRow */

/** @typedef {{uncoded: "list" | "stated"}} Uncoded */

/** The tables left uncoded, as `<docId>.<tableId>`, with why: `list` a column would hold a list, `stated` the structure a row's spec states cannot be rebuilt from the row's key. */
export const UNCODED = /** @type {Map<string, "list" | "stated">} */ (new Map());

/** Thrown inside a derivation where a table has no stored form: where a value is a list. */
class ListColumn extends Error {}

/** Thrown inside a derivation where the structure a table's spec states cannot be rebuilt on read. */
class StatedStructure extends Error {}

/**
 * The type two reads of one column unite to.
 * @param {string} key
 * @param {Scalar | undefined} a
 * @param {Scalar} b
 * @returns {Scalar}
 */
function unite(key, a, b) {
  if (a === undefined || a === b) return b;
  if ((a === "integer" && b === "number") || (a === "number" && b === "integer")) return "number";
  throw new Error(`derived catalog: column "${key}" is read as ${a} and as ${b}`);
}

/** What one table's columns are collected into. */
class Collected {
  /** @type {Map<string, Scalar>} */
  columns = new Map();
  /** @type {Record<string, Record<string, string[]>>} */
  nest = {};
  /** @type {Record<string, Row>} */
  statics = {};

  /**
   * Adds the columns a value of `type` fills at `path`: a record's fields join with `_`.
   * @param {string[]} path
   * @param {ValueType} type
   */
  add(path, type) {
    if (type === "list") throw new ListColumn(path.join("_"));
    if (typeof type === "object") {
      for (const [field, inner] of Object.entries(type)) this.add([...path, field], inner);
      return;
    }
    const key = path.join("_");
    this.columns.set(key, unite(key, this.columns.get(key), type));
    const [head = "", ...rest] = path;
    if (rest.length) (this.nest[head] ??= {})[key] = rest;
  }
}

/**
 * The type a literal a row spec sets is, or undefined where it is structure no column holds.
 * @param {unknown} value
 * @returns {Scalar | undefined}
 */
function literalType(value) {
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "string") return "string";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  return undefined;
}

/**
 * The declared type of a pattern or take.
 * @param {Record<string, ValueType>} map
 * @param {string} name
 * @param {string} where
 * @returns {ValueType}
 */
function declared(map, name, where) {
  const type = map[name];
  if (type === undefined) throw new Error(`derived catalog: ${where} reads "${name}", which declares no type`);
  return type;
}

/**
 * Collects the columns one grid extraction's rows fill.
 * @param {Collected} into
 * @param {Row} extraction
 * @param {string} where
 */
function gridColumns(into, extraction, where) {
  if (!extraction["cellColumns"] && !extraction["headerColumns"]) throw new ListColumn("byMarketClass");
  for (const spec of /** @type {Row[]} */ (extraction["rows"] ?? [])) {
    for (const column of /** @type {Row[]} */ (extraction["cellColumns"] ?? [])) {
      const type = declared(PATTERN_TYPES, cellPatternOf(spec, column, extraction), where);
      const key = String(column["key"]);
      if (column["row"]) into.add([key], type);
      else if (extraction["cellsKey"]) into.add([String(extraction["cellsKey"]), key], type);
    }
    if (spec["labelPattern"]) {
      const fields = declared(PATTERN_TYPES, String(spec["labelPattern"]), where);
      if (!isRecord(fields)) throw new Error(`derived catalog: ${where} reads a label as a scalar`);
      for (const [field, type] of Object.entries(fields)) into.add([field], type);
    }
    for (const [key, value] of Object.entries(/** @type {Row} */ (spec["set"] ?? {}))) {
      const type = literalType(value);
      if (type) into.add([key], type);
      else (into.statics[String(spec["key"])] ??= {})[key] = value;
    }
  }
  if (extraction["markKey"]) into.add([String(extraction["markKey"])], "boolean");
  if (extraction["keyByLabel"]) into.add(["label"], "string");
}

/**
 * Collects the columns one prose extraction's values fill.
 * @param {Collected} into
 * @param {Row[]} values
 * @param {string} where
 */
function valueColumns(into, values, where) {
  for (const value of values) {
    into.add([String(value["key"])], declared(TAKE_TYPES, String(value["take"] ?? "int"), where));
    if (value["label"]) into.add([`${String(value["key"])}Label`], "string");
  }
}

/**
 * Collects the columns one pairs extraction fills, and says whether each value is a bare figure.
 * @param {Collected} into
 * @param {Row} extraction
 * @param {string} where
 * @returns {boolean} true where a row is one figure
 */
function pairColumns(into, extraction, where) {
  const type = declared(PATTERN_TYPES, String(extraction["cellPattern"] ?? "int"), where);
  const labelled = /** @type {Row[]} */ (extraction["rows"] ?? []).some((spec) => spec["labelPattern"]);
  for (const spec of /** @type {Row[]} */ (extraction["rows"] ?? [])) {
    if (!spec["labelPattern"]) continue;
    const fields = declared(PATTERN_TYPES, String(spec["labelPattern"]), where);
    if (isRecord(fields)) for (const [field, inner] of Object.entries(fields)) into.add([field], inner);
  }
  if (labelled) into.add([String(extraction["valueKey"] ?? "value")], type);
  else if (isRecord(type)) for (const [field, inner] of Object.entries(type)) into.add([field], inner);
  else if (type === "list") throw new ListColumn("value");
  return !labelled && !isRecord(type);
}

/**
 * The key type of the rows a container table lists.
 * @param {Row[]} rows
 * @returns {"string" | "integer"}
 */
const keyTypeOf = (rows) => (rows.length > 0 && rows.every((spec) => Number.isInteger(spec["key"])) ? "integer" : "string");

/**
 * The columns of `into` as the catalog names them.
 * @param {Collected} into
 * @param {[string, Scalar][]} [lead] columns that come first
 * @returns {ColumnSpec[]}
 */
const specsOf = (into, lead = []) => [...lead, ...[...into.columns].filter(([key]) => !lead.some(([k]) => k === key))].map(([key, type]) => specOf(key, type));

/**
 * One column as the catalog writes it, `key:type`.
 * @param {string} key
 * @param {Scalar} type
 * @returns {ColumnSpec}
 */
const specOf = (key, type) => `${key}:${type}`;

/**
 * The catalog row an extraction's table is stored as, and what turns the table's JSON into its rows and back; `uncoded` where it has no stored form.
 * Throws where a pattern or a take declares no type, or a column is read as two types that do not unite.
 * @param {Row} extraction one table extraction
 * @param {string} [where] what a thrown message names
 * @returns {DerivedRow | Uncoded}
 */
export function catalogRowOf(extraction, where = "an extraction") {
  const into = new Collected();
  const shape = String(extraction["shape"]);
  /** @type {Adapt} */
  const adapt = { path: [], merge: null, nest: {}, statics: {}, nameKey: null, keyField: null, headerCell: null };
  const emit = /** @type {Row | undefined} */ (extraction["emit"]);
  if (emit?.["path"]) adapt.path = /** @type {string[]} */ (emit["path"]);
  else if (emit?.["wrap"]) adapt.path = [String(emit["wrap"])];
  if (emit?.["merge"]) adapt.merge = /** @type {Row} */ (emit["merge"]);
  /** @type {TableRow} */
  let row;
  try {
    const rows = /** @type {Row[]} */ (extraction["rows"] ?? []);
    if (shape === "gridRows" && extraction["headerColumns"]) {
      const cell = declared(PATTERN_TYPES, String(/** @type {Row} */ (extraction["headerColumns"])["cellPattern"] ?? "raw"), where);
      if (typeof cell !== "string" || cell === "list") throw new ListColumn(where);
      adapt.headerCell = cell;
      row = { shape: "lines", columns: [] };
    } else if (shape === "gridRows") {
      gridColumns(into, extraction, where);
      const over = /** @type {Row | undefined} */ (extraction["over"]);
      if (over?.["shape"] === "gridRows" && over["rows"]) {
        const other = new Collected();
        gridColumns(other, over, `${where} (over)`);
        const overEmit = /** @type {Row | undefined} */ (over["emit"]);
        if (JSON.stringify([other.statics, overEmit?.["merge"], overEmit?.["path"]]) !== JSON.stringify([into.statics, emit?.["merge"], emit?.["path"]])) throw new StatedStructure(where);
        for (const [key, type] of other.columns) into.columns.set(key, unite(key, into.columns.get(key), type));
        Object.assign(into.nest, other.nest);
      }
      if (extraction["keyByLabel"] && Object.keys(into.statics).length) throw new StatedStructure(where);
      if (emit?.["container"]) {
        if (emit["container"] !== "rows") throw new Error(`derived catalog: ${where} lists its rows under "${String(emit["container"])}"`);
        const keyField = String(emit["keyField"]);
        adapt.keyField = keyField;
        row = { shape: "gridRows", keyField, columns: specsOf(into, [[keyField, keyTypeOf(rows)]]) };
      } else if (extraction["keyByLabel"]) {
        adapt.keyField = "nameKey";
        adapt.nameKey = "nameKey";
        row = { shape: "gridRows", keyField: "nameKey", columns: specsOf(into, [["nameKey", "string"]]) };
      } else row = { shape: "lines", columns: specsOf(into) };
    } else if (shape === "proseValues") {
      const blocks = /** @type {Row[]} */ (extraction["valueBlocks"] ?? []);
      if (blocks.length) {
        for (const block of blocks) valueColumns(into, /** @type {Row[]} */ (block["values"]), where);
        row = { shape: "records", columns: specsOf(into) };
        adapt.path = emit?.["path"] ? [String(/** @type {string[]} */ (emit["path"])[0])] : [];
        adapt.merge = null;
      } else {
        valueColumns(into, /** @type {Row[]} */ (extraction["values"] ?? []), where);
        row = { shape: "record", columns: specsOf(into) };
      }
    } else if (shape === "pairs") {
      const bare = pairColumns(into, extraction, where);
      if (emit?.["container"]) {
        const keyField = String(emit["keyField"]);
        adapt.keyField = keyField;
        row = { shape: "gridRows", keyField, columns: specsOf(into, [[keyField, keyTypeOf(rows)]]) };
      } else if (bare) row = { shape: "scalar", type: /** @type {"string" | "integer" | "number"} */ ([...into.columns.values()][0] ?? "integer") };
      else row = { shape: "records", columns: specsOf(into) };
    } else if (shape === "indentTree") {
      const columns = /** @type {Row[]} */ (extraction["columns"] ?? []).map((column) => String(column["key"]));
      row = { shape: "rows", columns: [specOf("depth", "integer"), specOf("parent", "integer"), ...columns.map((key) => specOf(key, "string"))], optional: columns };
      adapt.path = [];
    } else throw new Error(`derived catalog: ${where} has the shape "${shape}", which has no stored form`);
  } catch (error) {
    if (error instanceof ListColumn) return { uncoded: "list" };
    if (error instanceof StatedStructure) return { uncoded: "stated" };
    throw error;
  }
  adapt.nest = into.nest;
  adapt.statics = into.statics;
  return { row, adapt };
}

/**
 * Whether a value is a plain object.
 * @param {unknown} value
 * @returns {value is Row}
 */
const isObject = (value) => isRecord(value) && !Array.isArray(value);

/**
 * `target` with `source` merged in, deeply, as `extractTable` merges an emit's structure.
 * @param {Row} target
 * @param {Row} source
 * @returns {Row}
 */
function mergeDeep(target, source) {
  for (const [key, value] of Object.entries(source)) {
    const held = target[key];
    target[key] = isObject(value) ? mergeDeep(isObject(held) ? held : {}, value) : structuredClone(value);
  }
  return target;
}

/**
 * `table` less the structure `merge` supplies, as a copy.
 * @param {unknown} table
 * @param {Row} merge
 * @returns {unknown}
 */
function strip(table, merge) {
  if (!isObject(table)) return table;
  /** @type {Row} */
  const out = {};
  for (const [key, value] of Object.entries(table)) {
    if (!(key in merge)) out[key] = value;
    else if (isObject(merge[key]) && isObject(value)) out[key] = strip(value, /** @type {Row} */ (merge[key]));
  }
  return out;
}

/**
 * One row with each record the nest names spread into its flat columns.
 * @param {Row} row
 * @param {Adapt} adapt
 * @param {string} key the row's key
 * @returns {Row}
 */
function flatRow(row, adapt, key) {
  const out = { ...row };
  for (const [head, fields] of Object.entries(adapt.nest)) {
    const record = out[head];
    delete out[head];
    if (!isObject(record)) continue;
    for (const [flat, path] of Object.entries(fields)) {
      const value = path.reduce((at, key) => (isObject(at) ? at[key] : undefined), /** @type {unknown} */ (record));
      if (value !== undefined) out[flat] = value;
    }
  }
  for (const stated of Object.keys(adapt.statics[key] ?? {})) delete out[stated];
  return out;
}

/**
 * One stored row with its flat columns put back into the records they came from and its stated values restored.
 * @param {Row} row
 * @param {Adapt} adapt
 * @param {string} key the row's key
 * @returns {Row}
 */
function nestedRow(row, adapt, key) {
  const out = { ...row };
  for (const [head, fields] of Object.entries(adapt.nest)) {
    for (const [flat, path] of Object.entries(fields)) {
      if (out[flat] === undefined || out[flat] === null) {
        delete out[flat];
        continue;
      }
      const value = out[flat];
      delete out[flat];
      const record = isObject(out[head]) ? out[head] : (out[head] = {});
      const last = path.slice(0, -1).reduce((at, step) => (isObject(at[step]) ? at[step] : (at[step] = {})), /** @type {Row} */ (record));
      last[path.at(-1) ?? ""] = value;
    }
  }
  return Object.assign(out, structuredClone(adapt.statics[key] ?? {}));
}

/**
 * A codec that reads and writes the table's JSON through the rows a derived codec stores.
 * @param {TableCodec} base the codec of the derived row
 * @param {DerivedRow} derived
 * @returns {TableCodec}
 */
export function adaptCodec(base, { row: shape, adapt }) {
  const listed = adapt.keyField !== null || shape.shape === "rows";
  /**
   * @param {unknown} table
   * @returns {unknown}
   */
  const toStored = (table) => {
    let at = adapt.merge ? strip(table, adapt.merge) : table;
    for (const key of adapt.path) at = isObject(at) ? at[key] : undefined;
    if (!isObject(at)) return {};
    if (shape.shape === "record") return flatRow(at, adapt, "");
    if (adapt.nameKey) return { rows: Object.entries(at).map(([key, value]) => flatRow({ [adapt.nameKey ?? ""]: key, ...(isObject(value) ? value : {}) }, adapt, key)) };
    if (listed) return { rows: (Array.isArray(at["rows"]) ? at["rows"] : []).map((value) => flatRow(isObject(value) ? value : {}, adapt, String(isObject(value) ? value[adapt.keyField ?? ""] : ""))) };
    if (shape.shape === "scalar") return at;
    return Object.fromEntries(Object.entries(at).map(([key, value]) => [key, isObject(value) && value["__missing"] ? value : flatRow(isObject(value) ? value : {}, adapt, key)]));
  };
  /**
   * @param {unknown} stored
   * @returns {unknown}
   */
  const toTable = (stored) => {
    /** @type {unknown} */
    let at = stored;
    if (isObject(stored)) {
      if (shape.shape === "record") at = nestedRow(stored, adapt, "");
      else if (adapt.nameKey) {
        at = Object.fromEntries((Array.isArray(stored["rows"]) ? stored["rows"] : []).map((value) => {
          const { [adapt.nameKey ?? ""]: key, ...rest } = /** @type {Row} */ (value);
          return [String(key), nestedRow(rest, adapt, String(key))];
        }));
      } else if (listed) at = { rows: (Array.isArray(stored["rows"]) ? stored["rows"] : []).map((value) => nestedRow(isObject(value) ? value : {}, adapt, String(isObject(value) ? value[adapt.keyField ?? ""] : ""))) };
      else if (shape.shape !== "scalar") at = Object.fromEntries(Object.entries(stored).map(([key, value]) => [key, isObject(value) && !value["__missing"] ? nestedRow(value, adapt, key) : value]));
    }
    for (const key of [...adapt.path].reverse()) at = { [key]: at };
    return adapt.merge ? mergeDeep(isObject(at) ? at : {}, adapt.merge) : at;
  };
  return {
    ...base,
    toDocs: (table, ctx) => base.toDocs(isObject(toStored(table)) ? /** @type {Row} */ (toStored(table)) : {}, ctx),
    fromDocs: (docs, read) => toTable(base.fromDocs(docs, read)),
  };
}

/**
 * The codec of a keyed table whose columns are the page's own header words: the columns are written with the table, and a read takes its keys from the document's columns.
 * @param {string} tableId
 * @param {Scalar} type the type of every cell
 * @returns {TableCodec}
 */
function headerLinesCodec(tableId, type) {
  const name = tableName(tableId);
  return {
    columns: [],
    rolled: false,
    columnsFor: (table) => [...new Set(Object.values(table).flatMap((row) => (isObject(row) ? Object.keys(row) : [])))].map((key) => ({ key, label: key, type, blank: true })),
    toDocs(table) {
      const entries = Object.entries(table).map(([key, row]) => ({ key, row: isObject(row) ? row : {} }));
      return [{ subKey: null, data: tableData({ name, formula: dieOf(entries.length), results: keyedResults(entries), rolled: false }) }];
    },
    fromDocs(docs, read) {
      const main = mainOf(docs);
      const keys = columnsOf(main).map((column) => column.key);
      return Object.fromEntries(stampedIn(main).map(({ part, result }) => [part, readCols(main, result, read, keys)]));
    },
  };
}

/**
 * Registers the codec of every extraction whose table has none, derived from its extraction. A table with no stored form stays uncoded and is named in `UNCODED`.
 * @param {Record<string, {tables: Record<string, Row>}>} extractions by document id
 * @returns {void}
 */
export function registerDerivedCodecs(extractions) {
  for (const [docId, { tables }] of Object.entries(extractions)) {
    for (const [tableId, extraction] of Object.entries(tables)) {
      const key = `${docId}.${tableId}`;
      if (codecFor(key)) continue;
      const derived = catalogRowOf(extraction, key);
      if ("uncoded" in derived) {
        UNCODED.set(key, derived.uncoded);
        continue;
      }
      registerDerivedCodec(key, derived.adapt.headerCell ? headerLinesCodec(tableId, derived.adapt.headerCell) : adaptCodec(codecOfRow(tableId, derived.row), derived), docId);
    }
  }
}
