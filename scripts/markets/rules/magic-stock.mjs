// @ts-check
/**
 * A market's monthly stock of magic items, counted by type (TT p. 27). Pure
 * module: the grid is the imported table's, passed in by the engine, which
 * rolls the dice.
 */
import { cellFor } from "./availability.mjs";

/**
 * How a market stocks magic items: "" sells against the monthly grid by
 * price, `keep` adds what a new month brings to what is unsold, `replace`
 * clears last month's items first.
 */
export const MAGIC_STOCK_MODES = Object.freeze(/** @type {const} */ (["", "keep", "replace"]));

/** The imported grid's rows, and the magic-item list each is rolled on. */
export const MAGIC_STOCK_LISTS = Object.freeze(/** @type {Record<string, string>} */ ({
  potion: "potions", ring: "rings", scroll: "scrolls", implement: "implements",
  miscWeapon: "weapons", sword: "swords", misc: "misc", armor: "armors",
}));

/** @typedef {{type: string, byMarketClass: string[]}} StockRow */

/**
 * What a month offers of one type: whole items, and the percent chance of one more.
 * @param {StockRow} row
 * @param {number} marketClass
 * @param {number | null} [divisor] the share of the market the Judge counts, as one part in this many
 * @returns {{whole: number, chance: number}}
 */
export function monthlyCount(row, marketClass, divisor = 1) {
  /** @type {unknown} */
  const read = cellFor(row, marketClass);
  const cell = /** @type {{kind: string, n?: number, chance?: number}} */ (read);
  const percent = ((cell.n ?? 0) * 100 + (cell.chance ?? 0)) / Math.max(1, divisor ?? 1);
  return { whole: Math.floor(percent / 100), chance: percent % 100 };
}
