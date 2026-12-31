// @ts-check
/**
 * What a trader's loads cost them, kept on the loads themselves as an average, so
 * a sale can say what the goods sold had cost (RR p. 424).
 */
import { ITEM_FLAG, MODULE_ID } from "../constants.mjs";
import { stackCountOf } from "../../lib/item-model.mjs";

/** @typedef {{id: string, getFlag: (scope: string, key: string) => {boughtCp?: number} | undefined}} Load */

/** @type {(load: Load) => number} */
const stonesIn = (load) => Math.max(0, Number(stackCountOf(/** @type {never} */ (load))) || 0);

/**
 * What a stone of these loads cost on average, in copper; a load nobody bought counts at the good's base price.
 * @param {unknown} loads
 * @param {unknown} merch the good's catalogue row
 * @returns {number}
 */
export function meanCostCp(loads, merch) {
  const base = (Number(/** @type {{pricePerStoneGp?: number}} */ (merch).pricePerStoneGp) || 0) * 100;
  const held = /** @type {Load[]} */ (loads).map((load) => ({ stones: stonesIn(load), cp: load.getFlag(MODULE_ID, ITEM_FLAG)?.boughtCp ?? base }));
  const stones = held.reduce((sum, row) => sum + row.stones, 0);
  return stones ? held.reduce((sum, row) => sum + row.stones * row.cp, 0) / stones : base;
}

/**
 * What the stones sold had cost, in copper, from what a stone of the loads cost on average.
 * @param {number} eachCp
 * @param {number} stones
 * @returns {number}
 */
export const soldCostCp = (eachCp, stones) => Math.round(eachCp * stones);

/**
 * The new average once more stones are bought, for `keepCost`.
 * @param {unknown} loads the loads held before
 * @param {unknown} merch
 * @param {{stones: number, unitCp: number}} bought
 * @returns {number}
 */
export function costAfter(loads, merch, { stones, unitCp }) {
  const held = /** @type {Load[]} */ (loads).reduce((sum, load) => sum + stonesIn(load), 0);
  return (held * meanCostCp(loads, merch) + stones * unitCp) / (held + stones);
}

/**
 * Write an average cost on a trader's loads.
 * @param {unknown} holder
 * @param {unknown} loads
 * @param {number} boughtCp
 */
export async function keepCost(holder, loads, boughtCp) {
  const changes = /** @type {Load[]} */ (loads).map(({ id }) => ({ _id: id, [`flags.${MODULE_ID}.${ITEM_FLAG}.boughtCp`]: boughtCp }));
  await /** @type {{updateEmbeddedDocuments: (kind: string, data: object[]) => Promise<unknown>}} */ (holder).updateEmbeddedDocuments("Item", changes);
}
