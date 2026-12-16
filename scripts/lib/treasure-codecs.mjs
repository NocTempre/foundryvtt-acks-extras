// @ts-check
/**
 * The codecs of the `treasure` document's engine tables as RollTables of the
 * rules compendium (`table-codecs.mjs`), registered when this file is imported,
 * before `init`. Pure: no Foundry import. A page read (`*Raw`) is not an engine
 * table and stays in the setting.
 *
 * Shapes, all built from `table-shapes.mjs`:
 * - the treasure types (`typeClassic`, `typeHeroic`, `typeGritty`) and the coin
 *   units (`typeUnits`): keyed rows that are not rolled, `part` the type's
 *   letter or the style, each cell a string column. A type grid's blank cell is
 *   null in the data (`assembleTypes`); a unit line keeps only the cells it
 *   printed. A type row's `terms` column (json) holds, by cell column, the
 *   clauses the cell prints, `{chance, count, noun, nounFirst?}` each, read at
 *   import (`transforms/hoard-cells.mjs`); the deal reads them and never the
 *   cell's text, so a Judge's edit of a chance, a count or a noun is made in
 *   `terms` and a clause whose page prints no count is filled in there;
 * - `gemValue` and `jewelryValue`: one rolled band list, `{bands}`, the
 *   band's `type` its words and `value` a string column;
 * - `gemDice` and `jewelryDice`: the dice legend, `{legend}`, one row per kind
 *   in the page's order (the order is the table's), `list` a choice over the
 *   special lists a row can name. A row's `avg` is null where the page
 *   printed none and its `list` is absent where no caption settled it;
 * - `special`: an index that is not rolled and one rolled band table per list
 *   on a die of its own, the band's `result` its words and `keep` a boolean
 *   column stored only where true;
 * - `specialPer`: keyed rows, the list's key and its lot unit.
 *
 * `fromDocs` returns the JSON `treasure/hoard-map.mjs` reads. Where this is
 * stored and why is `docs/lib/DECISIONS.md`, "Encounter, rarity and people
 * tables are RollTables" and, for what T3 added, "Table shapes for tails,
 * one-row records and per-part provenance".
 */
import { LEGEND_LISTS, TREASURE_DOC_ID } from "../importer/treasure-binding.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { registerCodec } from "./table-codecs.mjs";
import { bandListCodec, col, gridCodec, rowListCodec, recordsCodec, scalarCodec } from "./table-shapes.mjs";

/** @typedef {import("./table-codecs.mjs").TableCodec} TableCodec */
/** @typedef {import("./table-shapes.mjs").Band} Band */
/** @typedef {import("./table-shapes.mjs").BandSpec} BandSpec */

/** The coin columns of a treasure type and of its unit line. */
const COIN_KEYS = Object.freeze(["cp", "sp", "ep", "gp", "pp"]);

/** The special lists a legend row can name: `LEGEND_LISTS` of both legends. */
const LEGEND_CHOICES = Object.freeze(Object.values(LEGEND_LISTS).flat());

const TYPE_COLUMNS = Object.freeze([...["category", "avgValue", ...COIN_KEYS, "gems", "jewelry", "magic"].map((key) => col(key, "string")), col("terms", "json")]);

/**
 * The words of a band: its field `key` where that holds a string.
 * @param {string} key
 * @returns {(band: Band) => string}
 */
const wordsOf = (key) => (band) => {
  const words = band?.[key];
  return typeof words === "string" ? words : "";
};

/** @type {BandSpec} */
const VALUE_BAND = { text: wordsOf("type"), textKey: "type", cols: ["value"] };

/** @type {BandSpec} */
const SPECIAL_BAND = { text: wordsOf("result"), textKey: "result", cols: ["keep"] };

/**
 * A dice legend: its rows keep their order, and a row's blank `avg` reads null where its `list` reads absent.
 * @param {string} tableId
 * @returns {TableCodec}
 */
function legendCodec(tableId) {
  const base = rowListCodec(tableId, { columns: [col("dice", "string"), col("avg", "string"), col("kind", "string"), col("list", "choice", [...LEGEND_CHOICES])], key: "legend" });
  return {
    ...base,
    fromDocs: (docs, read) => {
      const table = base.fromDocs(docs, read);
      const rows = isRecord(table) && Array.isArray(table["legend"]) ? /** @type {unknown[]} */ (table["legend"]) : [];
      return { legend: rows.map((row) => ({ avg: null, ...(isRecord(row) ? row : {}) })) };
    },
  };
}

/**
 * @param {string} tableId
 * @param {TableCodec} codec
 */
const reg = (tableId, codec) => {
  registerCodec(`${TREASURE_DOC_ID}.${tableId}`, codec);
};

// `terms` came after the other columns: a world imported before reads it blank, and the deal says so once (`dealMessages`).
for (const tableId of ["typeClassic", "typeHeroic", "typeGritty"]) reg(tableId, { ...recordsCodec(tableId, { columns: [...TYPE_COLUMNS], nullBlank: true }), later: ["terms"] });
reg("typeUnits", recordsCodec("typeUnits", { columns: COIN_KEYS.map((key) => col(key, "string")) }));
for (const tableId of ["gemValue", "jewelryValue"]) reg(tableId, bandListCodec(tableId, { band: VALUE_BAND, columns: [col("value", "string")], wrap: "bands" }));
for (const tableId of ["gemDice", "jewelryDice"]) reg(tableId, legendCodec(tableId));
reg("special", gridCodec("special", { band: SPECIAL_BAND, columns: [col("keep", "boolean")], ownDie: true }));
reg("specialPer", scalarCodec("specialPer", "string"));
