// @ts-check
/**
 * What one table's columns are collected into, and the readers that fill it
 * from a grid, a prose or a pairs extraction: each cell's pattern, each value's
 * take and each row's `set` and label pattern name the type of the column they
 * fill (`PATTERN_TYPES`, `TAKE_TYPES`); a record a cell reads becomes columns
 * joined by `_`, nested back on read by `nest`. A list becomes one list column
 * whose item columns come from its item type; a pair (`[low, high]`) becomes two
 * integer columns and is rebuilt as an array on read, by `pairs`.
 */
import { isRecord } from "../lib/sheet-rows.mjs";
import { PATTERN_TYPES, TAKE_TYPES, cellPatternOf } from "./cell-types.mjs";
import { keyOf, rowOf, rowsOf, textOf } from "./derived-spec.mjs";

/** @typedef {import("./cell-types.mjs").ValueType} ValueType */
/** @typedef {import("./cell-types.mjs").ListType} ListType */
/** @typedef {import("../lib/rules/catalog.mjs").ColumnSpec} ColumnSpec */
/** @typedef {import("./derived-spec.mjs").Row} Row */
/** @typedef {"string" | "integer" | "number" | "boolean"} Scalar */

/** @typedef {{key: string, type: Scalar}} ItemColumn one column of what a list's items hold; a blank key is the one column of a list of plain values */

/** @typedef {Scalar | ItemColumn[]} Kind what a column holds: a scalar, or a list of the item columns */

/**
 * The item columns a list of `item` holds: one blank-keyed column for a plain value, one column per field for a record.
 * @param {ListType[0]} item
 * @returns {ItemColumn[]}
 */
function itemsOf(item) {
  if (typeof item === "string") return [{ key: "", type: item }];
  return Object.entries(item).map(([key, type]) => ({ key, type }));
}

/**
 * The item type of a list of cells read by one pattern: a plain value, or a record of plain values.
 * @param {ValueType} type
 * @param {string} where
 * @returns {ListType[0]}
 */
function cellItemOf(type, where) {
  if (typeof type === "string" && type !== "pair") return type;
  if (typeof type === "object" && !Array.isArray(type)) {
    const fields = Object.entries(type).flatMap(([key, field]) => (typeof field === "string" && field !== "pair" ? [/** @type {const} */ ([key, field])] : []));
    if (fields.length === Object.keys(type).length) return Object.fromEntries(fields);
  }
  throw new Error(`derived catalog: ${where} reads cells by position that are not plain values or records of plain values`);
}

/**
 * The type two reads of one column unite to.
 * @param {string} key
 * @param {Kind | undefined} a
 * @param {Kind} b
 * @returns {Kind}
 */
function unite(key, a, b) {
  if (a === undefined) return b;
  if (typeof a !== "string" || typeof b !== "string") {
    if (JSON.stringify(a) === JSON.stringify(b)) return b;
    throw new Error(`derived catalog: column "${key}" is read as two different lists`);
  }
  if (a === b) return b;
  if ((a === "integer" && b === "number") || (a === "number" && b === "integer")) return "number";
  throw new Error(`derived catalog: column "${key}" is read as ${a} and as ${b}`);
}

/** The columns of one table, with the nesting its rows need to come back as the table's JSON. */
export class Collected {
  /** @type {Map<string, Kind>} */
  columns = new Map();

  /** @type {string[][]} the paths inside a row whose value is a pair, `[low, high]` in the table and two columns in the row */
  pairs = [];

  /** @type {Record<string, Record<string, string[]>>} flat column → the path inside the record it came from, by record key */
  nest = {};

  /**
   * Adds the columns a value of `type` fills at `path`: a record's fields join with `_`.
   * @param {string[]} path
   * @param {ValueType} type
   */
  add(path, type) {
    if (type === "pair") {
      this.add([...path, "min"], "integer");
      this.add([...path, "max"], "integer");
      this.pairs.push(path);
      return;
    }
    if (typeof type === "object" && !Array.isArray(type)) {
      for (const [field, inner] of Object.entries(type)) this.add([...path, field], inner);
      return;
    }
    const key = path.join("_");
    this.columns.set(key, unite(key, this.columns.get(key), Array.isArray(type) ? itemsOf(type[0]) : type));
    const [head = "", ...rest] = path;
    if (rest.length > 0) this.nest[head] = { ...this.nest[head], [key]: rest };
  }

  /**
   * The item columns of each list column, as the catalog names them.
   * @returns {{items?: Record<string, ColumnSpec[]>}} nothing where no column is a list
   */
  listItems() {
    /** @type {Record<string, ColumnSpec[]>} */
    const items = {};
    for (const [key, kind] of this.columns) if (typeof kind !== "string") items[key] = kind.map((item) => specOf(item.key, item.type));
    return Object.keys(items).length > 0 ? { items } : {};
  }
}

/**
 * The type a literal a row spec sets is; throws where it is structure no column holds.
 * @param {unknown} value
 * @param {string} where
 * @returns {Scalar}
 */
function literalType(value, where) {
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "string") return "string";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  throw new Error(`derived catalog: ${where} sets structure no column holds`);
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
 * The fields a label pattern reads into, which must be a record.
 * @param {string} name
 * @param {string} where
 * @returns {Record<string, ValueType>}
 */
function labelFields(name, where) {
  const fields = declared(PATTERN_TYPES, name, where);
  if (!isRecord(fields)) throw new Error(`derived catalog: ${where} reads a label as a scalar`);
  return fields;
}

/**
 * Collects the columns of a grid whose cells are read by position: one list column of the cells, and the leading and trailing columns beside it.
 * @param {Collected} into
 * @param {Row} spec
 * @param {Row} extraction
 * @param {string} where
 */
function positionalColumns(into, spec, extraction, where) {
  const cell = declared(PATTERN_TYPES, textOf(spec, "cellPattern", where) ?? textOf(extraction, "cellPattern", where) ?? "dashNull", where);
  into.add([textOf(extraction, "cellsKey", where) ?? "byMarketClass"], [cellItemOf(cell, where)]);
  for (const lead of rowsOf(extraction, "leading")) into.add([keyOf(lead, where)], declared(PATTERN_TYPES, textOf(lead, "pattern", where) ?? "raw", where));
  for (const trail of rowsOf(extraction, "trailing")) {
    const type = declared(PATTERN_TYPES, textOf(trail, "pattern", where) ?? "raw", where);
    if (trail["expand"] && isRecord(type)) for (const [field, inner] of Object.entries(type)) into.add([field], inner);
    else into.add([keyOf(trail, where)], type);
  }
}

/**
 * The key and pattern of each figure a cell column fills: a column with `split` fills its parts and nothing under its own key.
 * @param {Row} spec
 * @param {Row} column
 * @param {Row} extraction
 * @param {string} where
 * @returns {{key: string, pattern: string}[]}
 */
function cellsOf(spec, column, extraction, where) {
  const split = rowOf(column, "split");
  if (!split) return [{ key: keyOf(column, where), pattern: cellPatternOf(spec, column, extraction) }];
  return rowsOf(split, "parts").map((part) => ({ key: keyOf(part, where), pattern: textOf(part, "pattern", where) ?? "raw" }));
}

/**
 * Collects the columns one grid row spec fills: its cells, its label and what it sets.
 * @param {Collected} into
 * @param {Row} spec
 * @param {Row} extraction
 * @param {string} where
 */
function specColumns(into, spec, extraction, where) {
  const cellsKey = textOf(extraction, "cellsKey", where);
  if (!extraction["cellColumns"]) positionalColumns(into, spec, extraction, where);
  for (const column of rowsOf(extraction, "cellColumns")) {
    for (const { key, pattern } of cellsOf(spec, column, extraction, where)) {
      const type = declared(PATTERN_TYPES, pattern, where);
      if (column["row"]) into.add([key], type);
      else if (cellsKey) into.add([cellsKey, key], type);
    }
    const figure = textOf(column, "figure", where);
    if (figure) into.add([figure], "number");
    const times = textOf(column, "times", where);
    if (times) into.add([times], "boolean");
  }
  const label = textOf(spec, "labelPattern", where);
  if (label) for (const [field, type] of Object.entries(labelFields(label, where))) into.add([field], type);
  const numbers = textOf(spec, "numbersKey", where);
  if (numbers) into.add([numbers], "string");
  for (const [key, value] of Object.entries(rowOf(spec, "set") ?? {})) into.add([key], literalType(value, where));
}

/**
 * Collects the columns one grid extraction's rows fill.
 * @param {Collected} into
 * @param {Row} extraction
 * @param {string} where
 */
export function gridColumns(into, extraction, where) {
  for (const spec of rowsOf(extraction, "rows")) specColumns(into, spec, extraction, where);
  const mark = textOf(extraction, "markKey", where);
  if (mark) into.add([mark], "boolean");
}

/**
 * Collects the columns one prose extraction's values fill.
 * @param {Collected} into
 * @param {Row[]} values
 * @param {string} where
 */
export function valueColumns(into, values, where) {
  for (const value of values) {
    const key = keyOf(value, where);
    into.add([key], declared(TAKE_TYPES, textOf(value, "take", where) ?? "int", where));
    if (value["label"]) into.add([`${key}Label`], "string");
  }
}

/**
 * Collects the columns one pairs extraction fills, and says whether each value is a bare figure.
 * @param {Collected} into
 * @param {Row} extraction
 * @param {string} where
 * @returns {boolean} true where a row is one figure
 */
export function pairColumns(into, extraction, where) {
  const type = declared(PATTERN_TYPES, textOf(extraction, "cellPattern", where) ?? "int", where);
  const labelled = rowsOf(extraction, "rows").some((spec) => spec["labelPattern"]);
  for (const spec of rowsOf(extraction, "rows")) {
    const label = textOf(spec, "labelPattern", where);
    const fields = label ? declared(PATTERN_TYPES, label, where) : undefined;
    if (isRecord(fields)) for (const [field, inner] of Object.entries(fields)) into.add([field], inner);
  }
  if (labelled) into.add([textOf(extraction, "valueKey", where) ?? "value"], type);
  else if (isRecord(type)) for (const [field, inner] of Object.entries(type)) into.add([field], inner);
  else if (Array.isArray(type) || (typeof type === "string" && type !== "pair")) into.add(["value"], type);
  return !labelled && !isRecord(type);
}

/**
 * The key type of the rows a container table lists.
 * @param {Row[]} rows
 * @returns {"string" | "integer"}
 */
export const keyTypeOf = (rows) => (rows.length > 0 && rows.every((spec) => Number.isInteger(spec["key"])) ? "integer" : "string");

/**
 * One column as the catalog writes it, `key:type`.
 * @param {string} key
 * @param {Scalar | "list"} type
 * @returns {ColumnSpec}
 */
export const specOf = (key, type) => `${key}:${type}`;

/**
 * The columns of `into` as the catalog names them.
 * @param {Collected} into
 * @param {[string, Scalar][]} [lead] columns that come first
 * @returns {ColumnSpec[]}
 */
export const specsOf = (into, lead = []) => [...lead, ...[...into.columns].filter(([key]) => lead.every(([k]) => k !== key))].map(([key, kind]) => specOf(key, typeof kind === "string" ? kind : "list"));
