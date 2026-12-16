// @ts-check
/**
 * The codecs of the `harvest` document's six engine tables as RollTables of the
 * rules compendium (`table-codecs.mjs`), registered when this file is imported,
 * before `init`. Pure: no Foundry import. A page read (`harvestParts` and the
 * rest of the raw tables) is not an engine table and stays in the setting.
 *
 * Shapes, all built from `table-shapes.mjs`:
 * - `parts` and `prerequisites`: a row per printed label, not rolled. The
 *   engine key is the page's own folded label, so it sits in the `nameKey`
 *   column and the row's part is its `hash36`; the label is the result's words
 *   and `ruinedBy` or `requires` a string column;
 * - `identify`, `appraise`, `harvesting` and `storage`: one row of typed
 *   figures (`recordCodec`), the table JSON the record itself. A name list is a
 *   `json` column, a count an `integer`, a die a `string`; a field the page
 *   did not yield is absent.
 *
 * `fromDocs` returns the JSON `lib/harvest.mjs` names. A row whose `nameKey`
 * column is gone is left out, never guessed.
 */
import { hash36 } from "../importer/printed-name.mjs";
import { HARVEST_DOC } from "./harvest.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { registerCodec } from "./table-codecs.mjs";
import { assertUniqueParts, col, dieOf, mainOf, readCols, recordCodec, resultData, stampedIn, tableData, tableName } from "./table-shapes.mjs";

/** @typedef {import("./table-codecs.mjs").TableCodec} TableCodec */

/**
 * A table of rows keyed by a printed label, each `{label, [field]}`: the label its words, `field` its string column.
 * @param {string} tableId
 * @param {string} field
 * @returns {TableCodec}
 */
function labelledRows(tableId, field) {
  return {
    columns: [col("nameKey", "string"), col(field, "string")],
    rolled: false,
    /** @param {unknown} table */
    toDocs(table) {
      const results = Object.entries(isRecord(table) ? table : {}).map(([nameKey, row], i) => {
        const cells = isRecord(row) ? row : {};
        const label = cells["label"];
        return resultData({ part: hash36(nameKey), text: typeof label === "string" ? label : "", range: [i + 1, i + 1], row: { nameKey, [field]: cells[field] } });
      });
      assertUniqueParts(`${HARVEST_DOC}.${tableId}`, results);
      return [{ subKey: null, data: tableData({ name: tableName(tableId), formula: dieOf(results.length), results }) }];
    },
    fromDocs(docs, read) {
      const main = mainOf(docs);
      /** @type {Record<string, unknown>} */
      const out = {};
      for (const { result } of stampedIn(main)) {
        const nameKey = read.cell(main, result, "nameKey");
        if (typeof nameKey === "string") out[nameKey] = { label: read.text(result), ...readCols(main, result, read, [field]) };
      }
      return out;
    },
  };
}

/**
 * @param {string} tableId
 * @param {TableCodec} codec
 */
const reg = (tableId, codec) => {
  registerCodec(`${HARVEST_DOC}.${tableId}`, codec);
};

reg("parts", labelledRows("parts", "ruinedBy"));
reg("prerequisites", labelledRows("prerequisites", "requires"));
reg("identify", recordCodec("identify", { columns: [col("proficiencies", "json"), col("turns", "integer"), col("unusualDie", "string"), col("unusualOn", "integer")] }));
reg("appraise", recordCodec("appraise", { columns: [col("proficiencies", "json")] }));
reg("harvesting", recordCodec("harvesting", { columns: [col("freeParts", "json"), col("freeTurns", "integer"), col("perValue", "integer"), col("minTurns", "integer")] }));
reg(
  "storage",
  recordCodec("storage", {
    columns: ["lossPct", "lossFeet", "lossTurns", "jarCost", "jarStoneGp", "greatSouledTimes"].map((key) => col(key, "integer")),
  }),
);
