// @ts-check
/**
 * The codecs of the `experience` document's six engine tables as RollTables of
 * the rules compendium (`table-codecs.mjs`), registered when this file is
 * imported, before `init`. Pure: no Foundry import. The raw page reads the
 * tables are assembled from (`keyAttributeRaw` and the prose reads) are not
 * engine tables, have no codec and stay in the setting.
 *
 * - `keyAttributeXp`: one rolled band list, a result per band of the key
 *   attribute's score, its `bonus` a percentage column; an open end is `null`;
 * - `reserveRate`, `funeralRate`, `bankFee`, `implicitSlots`: one figure each
 *   (`figureCodec`), stored as the one row's `value` column. A figure may be 0,
 *   so a reader takes it from the document's table (`getDoc`), never through
 *   `optTable`, which answers null for a falsy table;
 * - `zeroLevelXp`: one row of typed figures (`assumed`, `base`,
 *   `perProficiency`); a figure the page did not yield is absent.
 *
 * Where the threshold derived from `zeroLevelXp` is stored, and why, is
 * `docs/classes/DECISIONS.md`, "The 0th-level threshold is stored on the
 * character and written from a table in hand".
 */
import { EXPERIENCE_DOC_ID } from "../importer/experience-binding.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { registerCodec } from "./table-codecs.mjs";
import { bandListCodec, col, recordCodec } from "./table-shapes.mjs";

/** The tables of the document that have a codec, for a caller that loads them all. */
export const EXPERIENCE_TABLE_IDS = Object.freeze(["keyAttributeXp", "reserveRate", "funeralRate", "bankFee", "zeroLevelXp", "implicitSlots"]);

/** @typedef {import("./table-codecs.mjs").TableCodec} TableCodec */

/**
 * A table that is one figure (a number, 0 included): one row, the figure in the
 * column `value`. A cell the Judge blanked reads `null`, and the table with it.
 * @param {string} tableId
 * @param {"integer"|"number"} type
 * @returns {TableCodec}
 */
function figureCodec(tableId, type) {
  const row = recordCodec(tableId, { columns: [col("value", type)] });
  return {
    ...row,
    /** @param {unknown} figure */
    toDocs: (figure, ctx) => row.toDocs({ value: figure }, ctx),
    fromDocs: (docs, read) => {
      const cells = row.fromDocs(docs, read);
      return isRecord(cells) ? cells["value"] ?? null : null;
    },
  };
}

/**
 * @param {string} tableId
 * @param {TableCodec} codec
 */
const reg = (tableId, codec) => {
  registerCodec(`${EXPERIENCE_DOC_ID}.${tableId}`, codec);
};

reg("keyAttributeXp", bandListCodec("keyAttributeXp", { band: { cols: ["bonus"], nullOpen: true }, columns: [col("bonus", "number")] }));
for (const tableId of ["reserveRate", "funeralRate", "bankFee"]) reg(tableId, figureCodec(tableId, "number"));
reg("implicitSlots", figureCodec("implicitSlots", "integer"));
reg("zeroLevelXp", recordCodec("zeroLevelXp", { columns: ["assumed", "base", "perProficiency"].map((key) => col(key, "number")) }));
