// @ts-check
/**
 * The catalog row of every table an extraction reads and no codec was written
 * for, derived from the extraction itself (`derived-columns.mjs` reads its
 * columns): a table is stored as one typed result per row and never as one JSON
 * value per row. A list is one list column, a pair two integer columns. A table
 * whose structure no row holds stays uncoded and is named in `UNCODED`.
 * `registerDerivedCodecs` registers the codec of each,
 * after every codec written by hand, so a table with one is never derived.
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
import { PATTERN_TYPES } from "./cell-types.mjs";
import { adaptCodec } from "./derived-adapt.mjs";
import { Collected, declared, gridColumns, keyTypeOf, pairColumns, specOf, specsOf, valueColumns } from "./derived-columns.mjs";
import { Uncoded } from "./derived-uncoded.mjs";
import { keyOf, needText, rowOf, rowsOf, textOf, wordsOf } from "./derived-spec.mjs";

/** @typedef {import("../lib/rules/catalog.mjs").TableRow} TableRow */
/** @typedef {import("../lib/table-codecs.mjs").TableCodec} TableCodec */
/** @typedef {import("./derived-adapt.mjs").Adapt} Adapt */
/** @typedef {import("./derived-adapt.mjs").DerivedRow} DerivedRow */
/** @typedef {import("./derived-columns.mjs").Scalar} Scalar */
/** @typedef {import("./derived-spec.mjs").Row} Row */

/**
 * The tables left uncoded, as `<docId>.<tableId>`, with why: `list` a header grid's cells would be lists, `stated` the structure a row's spec states cannot be rebuilt from the row's key.
 * @type {Map<string, "list" | "stated">}
 */
export const UNCODED = new Map();

/**
 * What an extraction's emit says of where its rows sit and what the extraction merges in.
 * @param {Row | undefined} emit
 * @param {string} where
 * @returns {Adapt}
 */
function adaptOf(emit, where) {
  const wrap = emit ? textOf(emit, "wrap", where) : undefined;
  const named = wrap ? [wrap] : [];
  const path = emit?.["path"] ? wordsOf(emit, "path") : named;
  return { path, merge: emit ? (rowOf(emit, "merge") ?? null) : null, nest: {}, statics: {}, pairs: [], nameKey: null, keyField: null, headerCell: null };
}

/**
 * A derived row with what its columns collected.
 * @param {TableRow} row
 * @param {Adapt} adapt
 * @param {Collected} [into]
 * @returns {DerivedRow}
 */
const derivedOf = (row, adapt, into) => ({ row, adapt: into ? { ...adapt, nest: into.nest, statics: into.statics, pairs: into.pairs } : adapt });

/**
 * The rows of a table whose columns are the page's own header words.
 * @param {Row} extraction
 * @param {Adapt} adapt
 * @param {string} where
 * @returns {DerivedRow}
 */
function headerRow(extraction, adapt, where) {
  const columns = rowOf(extraction, "headerColumns") ?? {};
  const cell = declared(PATTERN_TYPES, textOf(columns, "cellPattern", where) ?? "raw", where);
  if (typeof cell !== "string" || cell === "pair") throw new Uncoded("list", where);
  return derivedOf({ shape: "lines", columns: [] }, { ...adapt, headerCell: cell });
}

/**
 * Takes the columns of the grid an extraction lies `over` into `into`, where the two state the same structure.
 * @param {Collected} into
 * @param {Row} extraction
 * @param {Row | undefined} emit
 * @param {string} where
 */
function overColumns(into, extraction, emit, where) {
  const over = rowOf(extraction, "over");
  if (!over || textOf(over, "shape", where) !== "gridRows" || !over["rows"]) return;
  const other = new Collected();
  gridColumns(other, over, `${where} (over)`);
  const overEmit = rowOf(over, "emit");
  const stated = JSON.stringify([other.statics, overEmit?.["merge"], overEmit?.["path"]]);
  if (stated !== JSON.stringify([into.statics, emit?.["merge"], emit?.["path"]])) throw new Uncoded("stated", where);
  into.join(other);
}

/**
 * The key field a container emit lists its rows by, as a keyed row of `into`'s columns.
 * @param {Collected} into
 * @param {Row} emit
 * @param {Row[]} rows
 * @param {string} where
 * @returns {TableRow}
 */
function keyedRow(into, emit, rows, where) {
  const keyField = needText(emit, "keyField", where);
  return { shape: "gridRows", keyField, columns: specsOf(into, [[keyField, keyTypeOf(rows)]]), ...into.listItems() };
}

/**
 * The row of a grid extraction.
 * @param {Row} extraction
 * @param {Row | undefined} emit
 * @param {Adapt} adapt
 * @param {string} where
 * @returns {DerivedRow}
 */
function gridRow(extraction, emit, adapt, where) {
  const into = new Collected();
  gridColumns(into, extraction, where);
  overColumns(into, extraction, emit, where);
  const byLabel = Boolean(extraction["keyByLabel"]);
  if (byLabel && Object.keys(into.statics).length > 0) throw new Uncoded("stated", where);
  const container = emit ? textOf(emit, "container", where) : undefined;
  if (emit && container) {
    if (container !== "rows") throw new Error(`derived catalog: ${where} lists its rows under "${container}"`);
    const row = keyedRow(into, emit, rowsOf(extraction, "rows"), where);
    return derivedOf(row, { ...adapt, keyField: needText(emit, "keyField", where) }, into);
  }
  if (byLabel) return derivedOf({ shape: "gridRows", keyField: "nameKey", columns: specsOf(into, [["nameKey", "string"]]), ...into.listItems() }, { ...adapt, keyField: "nameKey", nameKey: "nameKey" }, into);
  return derivedOf({ shape: "lines", columns: specsOf(into), ...into.listItems() }, adapt, into);
}

/**
 * The row of a prose extraction: one record, or one record per block.
 * @param {Row} extraction
 * @param {Row | undefined} emit
 * @param {Adapt} adapt
 * @param {string} where
 * @returns {DerivedRow}
 */
function proseRow(extraction, emit, adapt, where) {
  const into = new Collected();
  const blocks = rowsOf(extraction, "valueBlocks");
  if (blocks.length === 0) {
    valueColumns(into, rowsOf(extraction, "values"), where);
    return derivedOf({ shape: "record", columns: specsOf(into), ...into.listItems() }, adapt, into);
  }
  for (const block of blocks) valueColumns(into, rowsOf(block, "values"), where);
  const first = emit?.["path"] ? wordsOf(emit, "path")[0] : undefined;
  return derivedOf({ shape: "records", columns: specsOf(into), ...into.listItems() }, { ...adapt, path: first === undefined ? [] : [first], merge: null }, into);
}

/**
 * The row of a pairs extraction: a figure, a record, or a keyed list.
 * @param {Row} extraction
 * @param {Row | undefined} emit
 * @param {Adapt} adapt
 * @param {string} where
 * @returns {DerivedRow}
 */
function pairsRow(extraction, emit, adapt, where) {
  const into = new Collected();
  const bare = pairColumns(into, extraction, where);
  if (emit && textOf(emit, "container", where)) {
    return derivedOf(keyedRow(into, emit, rowsOf(extraction, "rows"), where), { ...adapt, keyField: needText(emit, "keyField", where) }, into);
  }
  if (!bare) return derivedOf({ shape: "records", columns: specsOf(into), ...into.listItems() }, adapt, into);
  const [type = "integer"] = into.columns.values();
  if (type === "boolean") throw new Error(`derived catalog: ${where} is one true or false figure, which has no stored form`);
  return derivedOf({ shape: "scalar", type: typeof type === "string" ? type : "list", ...into.listItems() }, adapt, into);
}

/**
 * The row of an indented tree: its depth, its parent and one text column per level.
 * @param {Row} extraction
 * @param {Adapt} adapt
 * @param {string} where
 * @returns {DerivedRow}
 */
function treeRow(extraction, adapt, where) {
  const columns = rowsOf(extraction, "columns").map((column) => keyOf(column, where));
  /** @type {TableRow} */
  const row = { shape: "rows", columns: [specOf("depth", "integer"), specOf("parent", "integer"), ...columns.map((key) => specOf(key, "string"))], optional: columns };
  return derivedOf(row, { ...adapt, path: [] });
}

/**
 * The catalog row an extraction's table is stored as, and what turns the table's JSON into its rows and back; `uncoded` where it has no stored form.
 * Throws where a pattern or a take declares no type, or a column is read as two types that do not unite.
 * @param {Row} extraction one table extraction
 * @param {string} [where] what a thrown message names
 * @returns {DerivedRow | {uncoded: "list" | "stated"}}
 */
export function catalogRowOf(extraction, where = "an extraction") {
  const shape = textOf(extraction, "shape", where);
  const emit = rowOf(extraction, "emit");
  const adapt = adaptOf(emit, where);
  try {
    switch (shape) {
      case "gridRows": return extraction["headerColumns"] ? headerRow(extraction, adapt, where) : gridRow(extraction, emit, adapt, where);
      case "proseValues": return proseRow(extraction, emit, adapt, where);
      case "pairs": return pairsRow(extraction, emit, adapt, where);
      case "indentTree": return treeRow(extraction, adapt, where);
      default: throw new Error(`derived catalog: ${where} has the shape "${String(shape)}", which has no stored form`);
    }
  } catch (error) {
    if (error instanceof Uncoded) return { uncoded: error.reason };
    throw error;
  }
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
    columnsFor: (table) => [...new Set(Object.values(table).flatMap((row) => (isRecord(row) ? Object.keys(row) : [])))].map((key) => ({ key, label: key, type, blank: true })),
    toDocs(table) {
      const entries = Object.entries(table).map(([key, row]) => ({ key, row: isRecord(row) ? row : {} }));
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
