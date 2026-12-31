// @ts-check
/**
 * The catalog row of every table an extraction reads and no codec was written
 * for, derived from the extraction itself (`derived-columns.mjs` reads its
 * columns): a table is stored as one typed result per row and never as one JSON
 * value per row. A list is one list column, a pair two integer columns. An
 * extraction stating structure no row holds is refused.
 * `derivedTables` answers the row of each, which `derived-tables.mjs` writes
 * into `scripts/lib/rules/catalog/derived.mjs` for play to register: a browser
 * that never loads the importer reads these tables too.
 */
import { isDeepStrictEqual } from "node:util";
import { RAW_TABLES } from "../../scripts/importer/raw-tables.mjs";
import { TABLE_EXTRACTIONS } from "../../scripts/importer/table-extractions.mjs";
import { codecFor, isDerivedCodec } from "../../scripts/lib/table-codecs.mjs";
import { Collected, gridColumns, keyTypeOf, pairColumns, specOf, specsOf, valueColumns } from "../../scripts/lib/rules/derived-columns.mjs";
import { keyOf, needText, rowOf, rowsOf, textOf } from "../../scripts/lib/rules/derived-spec.mjs";

/** @typedef {import("../../scripts/lib/rules/catalog.mjs").TableRow} TableRow */
/** @typedef {import("../../scripts/lib/rules/derived-adapt.mjs").DerivedRow} DerivedRow */
/** @typedef {import("../../scripts/lib/rules/derived-spec.mjs").Row} Row */

/**
 * A derived row with what its columns collected.
 * @param {TableRow} row
 * @param {Collected} [into]
 * @param {string | null} [keyField] the field a list row's key sits in, where the rows are a list
 * @returns {DerivedRow}
 */
const derivedOf = (row, into, keyField = null) => ({ row, adapt: { nest: into?.nest ?? {}, pairs: into?.pairs ?? [], keyField } });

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
 * The row of a grid read as rolled lists (`emit.bands`): one list whose columns past the first stand beside its text, or one list per column.
 * @param {string[]} keys
 * @param {boolean} one
 * @param {boolean} dice whether the table holds what its one list is rolled with
 * @returns {DerivedRow}
 */
function bandRow(keys, one, dice) {
  const beside = keys.slice(1);
  const words = { text: "text", textKey: "text" };
  if (!one) return derivedOf({ shape: "grid", band: words, ownDie: true });
  return derivedOf({ shape: "bands", wrap: "rows", ...(dice ? { dice } : {}), band: { ...words, cols: beside }, columns: beside.map((key) => specOf(key, "string")) });
}

/**
 * The row of a grid extraction.
 * @param {Row} extraction
 * @param {Row | undefined} emit
 * @param {string} where
 * @returns {DerivedRow}
 */
function gridRow(extraction, emit, where) {
  const bands = emit ? textOf(emit, "bands", where) : undefined;
  if (bands) return bandRow(rowsOf(extraction, "cellColumns").map((column) => keyOf(column, where)), bands === "rows", emit?.["dice"] !== undefined);
  const into = new Collected();
  gridColumns(into, extraction, where);
  const container = emit ? textOf(emit, "container", where) : undefined;
  if (emit && container) {
    if (container !== "rows") throw new Error(`derived catalog: ${where} lists its rows under "${container}"`);
    return derivedOf(keyedRow(into, emit, rowsOf(extraction, "rows"), where), into, needText(emit, "keyField", where));
  }
  return derivedOf({ shape: "lines", columns: specsOf(into), ...into.listItems() }, into);
}

/**
 * The row of a prose extraction: one record, or one record per block.
 * @param {Row} extraction
 * @param {string} where
 * @returns {DerivedRow}
 */
function proseRow(extraction, where) {
  const into = new Collected();
  const blocks = rowsOf(extraction, "valueBlocks");
  if (blocks.length === 0) valueColumns(into, rowsOf(extraction, "values"), where);
  for (const block of blocks) valueColumns(into, rowsOf(block, "values"), where);
  return derivedOf({ shape: blocks.length === 0 ? "record" : "records", columns: specsOf(into), ...into.listItems() }, into);
}

/**
 * The row of a pairs extraction: a figure, a record, or a keyed list.
 * @param {Row} extraction
 * @param {Row | undefined} emit
 * @param {string} where
 * @returns {DerivedRow}
 */
function pairsRow(extraction, emit, where) {
  const into = new Collected();
  const bare = pairColumns(into, extraction, where);
  if (emit && textOf(emit, "container", where)) {
    return derivedOf(keyedRow(into, emit, rowsOf(extraction, "rows"), where), into, needText(emit, "keyField", where));
  }
  if (!bare) return derivedOf({ shape: "records", columns: specsOf(into), ...into.listItems() }, into);
  const [type = "integer"] = into.columns.values();
  if (type === "boolean") throw new Error(`derived catalog: ${where} is one true or false figure, which has no stored form`);
  return derivedOf({ shape: "scalar", type: typeof type === "string" ? type : "list", ...into.listItems() }, into);
}

/**
 * The row of an indented tree: its depth, its parent and a text column for each cell it reads, an aside's too.
 * @param {Row} extraction
 * @param {string} where
 * @returns {DerivedRow}
 */
function treeRow(extraction, where) {
  const columns = rowsOf(extraction, "columns").flatMap((column) => [keyOf(column, where), textOf(column, "aside", where) ?? ""]).filter(Boolean);
  /** @type {TableRow} */
  const row = { shape: "rows", columns: [specOf("depth", "integer"), specOf("parent", "integer"), ...columns.map((key) => specOf(key, "string"))], optional: columns };
  return derivedOf(row);
}

/**
 * The row of running text: one text column, a paragraph a row.
 * @param {Row | undefined} emit
 * @param {string} where
 * @returns {DerivedRow}
 */
const paragraphRow = (emit, where) => derivedOf({ shape: "records", columns: [specOf(needText(emit ?? {}, "field", where), "string")] });

/**
 * The catalog row an extraction's table is stored as, and what turns the table's JSON into its rows and back.
 * Throws where the extraction states what no row holds, a pattern or a take declares no type, or a column is read as two types that do not unite.
 * @param {Row} extraction one table extraction
 * @param {string} [where] what a thrown message names
 * @returns {DerivedRow}
 */
export function catalogRowOf(extraction, where = "an extraction") {
  const shape = textOf(extraction, "shape", where);
  const emit = rowOf(extraction, "emit");
  const unheld = ["over", "headerColumns", "keyByLabel", "cellKeys"].find((name) => extraction[name]) ?? ["wrap", "path", "merge"].find((name) => emit?.[name]);
  if (unheld) throw new Error(`derived catalog: ${where} states "${unheld}", which no derived row holds`);
  switch (shape) {
    case "gridRows": return gridRow(extraction, emit, where);
    case "proseValues": return proseRow(extraction, where);
    case "pairs": return pairsRow(extraction, emit, where);
    case "indentTree": return treeRow(extraction, where);
    case "paragraphs": return paragraphRow(emit, where);
    default: throw new Error(`derived catalog: ${where} has the shape "${String(shape)}", which has no stored form`);
  }
}

/** What a row states of `adapt` where its table's JSON is its rows. */
const PLAIN = Object.freeze({ nest: [], pairs: [], keyField: null });

/**
 * The derived row of every extracted table that is stored and has no codec written by hand, by document id then table id. A row whose table is stored as it stands names no `adapt`.
 * @returns {Record<string, Record<string, {row: TableRow, adapt?: import("../../scripts/lib/rules/catalog.mjs").ListedAdapt}>>}
 */
export function derivedTables() {
  /** @type {ReturnType<typeof derivedTables>} */
  const out = {};
  for (const [docId, { tables }] of Object.entries(TABLE_EXTRACTIONS)) {
    for (const [tableId, extraction] of Object.entries(tables)) {
      const key = `${docId}.${tableId}`;
      if ((codecFor(key) && !isDerivedCodec(key)) || RAW_TABLES.has(key)) continue;
      const { row, adapt: { nest, ...held } } = catalogRowOf(/** @type {Row} */ (extraction), key);
      const adapt = { nest: Object.entries(nest).flatMap(([head, fields]) => Object.entries(fields).map(([flat, path]) => [head, flat, ...path])), ...held };
      out[docId] = { ...out[docId], [tableId]: isDeepStrictEqual(adapt, PLAIN) ? { row } : { row, adapt } };
    }
  }
  return out;
}
