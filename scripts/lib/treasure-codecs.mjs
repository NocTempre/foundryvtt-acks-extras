// @ts-check
/**
 * The codecs of the `treasure` document's engine tables as RollTables of the
 * rules compendium (`table-codecs.mjs`), registered when this file is imported,
 * before `init`. Pure: no Foundry import. A page read (`*Raw`) is not an engine
 * table and stays in the setting.
 *
 * Shapes, all built from `table-shapes.mjs`:
 * - the treasure types, the coin units, the value bands, `special` and `specialPer` are
 *   catalog rows (`rules/catalog/treasure.mjs`);
 * - `gemDice` and `jewelryDice`: the dice legend, `{legend}`, one row per kind
 *   in the page's order (the order is the table's), `list` a choice over the
 *   special lists a row can name. A row's `avg` is null where the page
 *   printed none and its `list` is absent where no caption settled it.
 *
 * `fromDocs` returns the JSON `treasure/hoard-map.mjs` reads. Where this is
 * stored and why is `docs/lib/DECISIONS.md`, "Encounter, rarity and people
 * tables are RollTables" and, for what T3 added, "Table shapes for tails,
 * one-row records and per-part provenance".
 */
import { LEGEND_LISTS, TREASURE_DOC_ID } from "../importer/treasure-binding.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { registerCodec } from "./table-codecs.mjs";
import { col, rowListCodec } from "./table-shapes.mjs";

/** @typedef {import("./table-codecs.mjs").TableCodec} TableCodec */

/** The special lists a legend row can name: `LEGEND_LISTS` of both legends. */
const LEGEND_CHOICES = Object.freeze(Object.values(LEGEND_LISTS).flat());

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

reg("gemDice", legendCodec("gemDice"));
reg("jewelryDice", legendCodec("jewelryDice"));
