// @ts-check
/**
 * The imported tax on found treasure and its fence, as each location stores
 * them (`markets/treasure-tax-figures.mjs`): every member null where no table is imported.
 */
import { CITY_TRAVEL_DOC } from "./gate-toll-figure.mjs";
import { storedFigure } from "../../lib/rules/instance-figure.mjs";
import { citeOf, optTable } from "../../lib/tables.mjs";
import { numOrNull } from "../../lib/util.mjs";

/** @typedef {{tax: import("../rules/treasure-tax.mjs").TaxFigures, fence: import("../rules/treasure-tax.mjs").FenceFigures, cite: string}} TreasureFigure */

/** The figure's id, which is its flag's key, and the tables it reads. */
export const TREASURE_FIGURE = "treasureTax";
export const TREASURE_TABLES = Object.freeze({ tax: "treasureTax", fence: "treasureFence" });

/**
 * @param {string} table
 * @returns {(key: string) => number | null}
 */
function reader(table) {
  const held = /** @type {Record<string, unknown> | null} */ (optTable(CITY_TRAVEL_DOC, table));
  return (key) => numOrNull(held?.[key]);
}

/**
 * The figure as the tables give it.
 * @returns {TreasureFigure}
 */
export function treasureFromTables() {
  const tax = reader(TREASURE_TABLES.tax);
  const fence = reader(TREASURE_TABLES.fence);
  return {
    tax: { chance: tax("chance"), step: tax("step"), stepGp: tax("stepGp"), share: tax("share") },
    fence: { share: fence("share"), friendShare: fence("friendShare") },
    cite: citeOf(CITY_TRAVEL_DOC, TREASURE_TABLES.tax) ?? "",
  };
}

/**
 * What a location stores of it.
 * @param {unknown} location
 * @returns {Partial<TreasureFigure>}
 */
export const storedTreasure = (location) => /** @type {Partial<TreasureFigure> | null} */ (/** @type {unknown} */ (storedFigure(/** @type {never} */ (location), TREASURE_FIGURE))) ?? {};
