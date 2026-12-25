// @ts-check
/** The Statblock tab's Treasure row: what the sheet holds for it, and the line that says what a press does. */
import { letterOf } from "../treasure/search-logic.mjs";

/** @typedef {{details?: {treasure?: {type?: string, table?: unknown}}}} TreasureHolder a monster's system data, as far as this reads it */
/** @typedef {{type?: string, linked?: boolean, deals?: boolean}} TreasureFacts the type, whether a Judge linked a roll table, and whether a press deals the type */

/**
 * @param {TreasureHolder} system
 * @returns {boolean} whether the sheet's treasure type is one the Deal button can deal
 */
export const dealsByType = (system) => Boolean(letterOf(system.details?.treasure?.type));

/**
 * @param {TreasureHolder} system
 * @param {boolean} mayDeal whether this seat may open a pot
 * @returns {TreasureFacts}
 */
export const treasureFacts = (system, mayDeal) => ({
  type: system.details?.treasure?.type ?? "",
  linked: Boolean(system.details?.treasure?.table),
  deals: mayDeal && dealsByType(system),
});

/**
 * The row's line: the table a Judge linked, the type a press deals, a type neither can use, or none.
 * @param {unknown} treasure the snapshot's `TreasureFacts`
 * @param {(key: string, data?: object) => string} loc
 * @returns {string}
 */
export function treasureLine(treasure, loc) {
  const { type = "", linked = false, deals = false } = /** @type {TreasureFacts} */ (treasure);
  if (linked) return loc("statblock.row.treasureLinked", { type: type === "" ? "—" : type });
  if (type === "") return loc("statblock.row.treasureNone");
  return loc(deals ? "statblock.row.treasureDeals" : "statblock.row.treasureType", { type });
}
