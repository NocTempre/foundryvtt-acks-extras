// @ts-check
/**
 * The codecs of the `harvest` document's two label-keyed tables as RollTables of the
 * rules compendium (`table-codecs.mjs`), registered when this file is imported,
 * before `init`. Pure: no Foundry import. A page read (`harvestParts` and the
 * rest of the raw tables) is not an engine table and stays in the setting.
 *
 * Shapes, all built from `table-shapes.mjs`:
 * - `parts` and `prerequisites`: a row per printed label, not rolled. The
 *   engine key is the page's own folded label, so it sits in the `nameKey`
 *   column and the row's part is its `hash36`; the label is the result's words
 *   and `ruinedBy` or `requires` a string column;
 * - `identify`, `appraise`, `harvesting` and `storage` are catalog rows (`rules/catalog/harvest.mjs`).
 *
 * `fromDocs` returns the JSON `lib/harvest.mjs` names. A row whose `nameKey`
 * column is gone is left out, never guessed.
 */
import { hash36 } from "../importer/printed-name.mjs";
import { HARVEST_DOC } from "./harvest.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { registerCodec } from "./table-codecs.mjs";
import { KEYED, assertUniqueParts, col, dieOf, mainOf, readCols, resultData, stampedIn, tableData, tableName, withKey } from "./table-shapes.mjs";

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
    grows: () => KEYED,
    grow: (table, key) => withKey(table, key, {}),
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
