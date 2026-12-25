// @ts-check
/**
 * The codecs of the henchmen documents' two tables the catalog cannot state
 * (`rules/catalog/wages.mjs` and `followers.mjs` hold the rest), registered when
 * this file is imported, before `init`. Pure: no Foundry import.
 *
 * - `conscriptShares` (`wages`): a row per line with a share column per race the
 *   row prints;
 * - `troopTypeTables` (`followers`): `{tables: {<group>: bands}, labels: {<group>: heading}}`,
 *   an index that is not rolled and one rolled table per group on its own die,
 *   the heading as the table's description. A group with no heading has no label.
 *
 * `fromDocs` returns what the binding assembled, so no reader changed its
 * parse. Where these tables are loaded, and what a pending one does, is
 * `docs/henchmen/DECISIONS.md`, "The henchmen tables are rules tables".
 */
import { isRecord } from "./sheet-rows.mjs";
import { registerCodec } from "./table-codecs.mjs";
import { KEYED, LISTED, bandResults, col, dieOf, indexTable, nullRowsCodec, readBands, readIndex, subName, tableData, tableName, topOf, uuidOf, withBand, withKey, withMember } from "./table-shapes.mjs";

/** @typedef {import("./table-codecs.mjs").TableCodec} TableCodec */
/** @typedef {import("./table-codecs.mjs").CodecContext} CodecContext */
/** @typedef {import("./table-shapes.mjs").Band} Band */

/**
 * `troopTypeTables`: an index that is not rolled and one rolled table per group.
 * @returns {TableCodec}
 */
function troopTypeTablesCodec() {
  const name = tableName("troopTypeTables");
  const band = { cols: ["type"], nullOpen: true };
  return {
    columns: [col("type", "string")],
    rolled: true,
    /**
     * @param {unknown} table
     * @param {CodecContext} [ctx]
     */
    toDocs(table, ctx = {}) {
      const tables = isRecord(table) && isRecord(table["tables"]) ? table["tables"] : {};
      const labels = isRecord(table) && isRecord(table["labels"]) ? table["labels"] : {};
      const groups = Object.keys(tables);
      const subs = groups.map((key) => {
        const bands = /** @type {Band[]} */ (tables[key]);
        const heading = labels[key];
        return { subKey: key, data: tableData({ name: subName(name, key), formula: dieOf(topOf(bands)), description: typeof heading === "string" ? heading : "", results: bandResults(bands, band) }) };
      });
      return [...subs, indexTable({ name, entries: groups.map((key) => ({ key })), uuidFor: (key) => uuidOf(ctx, key) })];
    },
    fromDocs(docs, read) {
      /** @type {Record<string, unknown>} */
      const tables = {};
      /** @type {Record<string, string>} */
      const labels = {};
      for (const { part, sub } of readIndex(docs)) {
        tables[part] = readBands(sub, read, band);
        const description = sub && "description" in sub && typeof sub.description === "string" ? sub.description : "";
        const label = read.text({ description });
        if (label) labels[part] = label;
      }
      return { tables, labels };
    },
    grows: (sub) => (sub === null ? KEYED : LISTED),
    grow(table, key, sub) {
      const held = isRecord(table) ? table : {};
      const tables = isRecord(held["tables"]) ? held["tables"] : {};
      const grown = sub === null ? withKey(tables, key, []) : withMember(tables, sub, withBand(tables[sub]));
      return grown && { labels: {}, ...held, tables: grown };
    },
  };
}

/** The races a conscript row prints a share for. */
const CONSCRIPT_RACES = ["human", "dwarf", "elf", "kobold", "goblin", "orc", "hobgoblin", "gnoll", "lizardman", "bugbear", "ogre"];

registerCodec("wages.conscriptShares", nullRowsCodec("conscriptShares", [col("type", "string"), ...CONSCRIPT_RACES.map((race) => col(race, "number"))]));
registerCodec("followers.troopTypeTables", troopTypeTablesCodec());
