// @ts-check
/**
 * The codecs of the `monsters` document's three size tables as RollTables of
 * the rules compendium (`table-codecs.mjs`), registered when this file is
 * imported, before `init`. Pure: no Foundry import. The document's other tables
 * have no codec yet and stay in the setting.
 *
 * Each is keyed rows, a row per line of the table (`monsters/sizes.mjs`): the
 * frontage's `squares`, the bands' `weight` and `height`, the square's
 * `squares`. A frontage or band row has a column per size category, the page's
 * own cell text; the square's holds `feet`. A row the page held no line for
 * (`__missing`) is a row with the `missing` column set and nothing else, so the
 * gap stays visible. A cell the page did not yield is blank and reads absent.
 *
 * Where these are read and what a pending table does to a token's size is
 * `docs/battlemap/DECISIONS.md`, "A token is sized from tables in hand and
 * resized once after the load".
 */
import { SIZES } from "../monsters/config.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { registerCodec } from "./table-codecs.mjs";
import { col, recordsCodec } from "./table-shapes.mjs";

/** The document the size tables belong to. */
const DOC = "monsters";

/** @typedef {import("./table-codecs.mjs").Column} Column */

/**
 * A row per line, a column per size category (or the given figures), a missing line marked.
 * @param {string} tableId
 * @param {Column[]} columns
 */
function rowsCodec(tableId, columns) {
  const keys = columns.map((c) => c.key);
  return recordsCodec(tableId, {
    columns: [...columns, col("missing", "boolean")],
    encode: (record) => {
      const held = isRecord(record) ? record : {};
      return held["__missing"] ? { missing: true } : Object.fromEntries(keys.map((k) => [k, held[k]]));
    },
    decode: ({ missing, ...cells }) => (missing ? { __missing: true } : cells),
  });
}

/** @returns {Column[]} */
const sizeColumns = () => Object.keys(SIZES).map((key) => col(key, "string"));

registerCodec(`${DOC}.sizeFrontage`, rowsCodec("sizeFrontage", sizeColumns()));
registerCodec(`${DOC}.sizeBands`, rowsCodec("sizeBands", sizeColumns()));
registerCodec(`${DOC}.sizeSquare`, rowsCodec("sizeSquare", [col("feet", "number")]));
