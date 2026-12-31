// @ts-check
/**
 * A magic item made to order (JJ 131), figured from the research rules
 * (RR 388-391): the days a spellcaster of a level takes, what is paid and when.
 * Pure: every printed figure is passed in.
 */

export { levelFor } from "../../lib/commission-level.mjs";

/**
 * @typedef {{level: number, rate: number, throw: number}} ResearchRow a caster's level, the gp a day their work on a magic item goes by, and the throw
 * @typedef {{days: number, upfrontCp: number, researchCp: number, target: number}} EnchantPlan
 */

/**
 * Plan a magic item of base cost `costCp`. Its material, component and research
 * costs are each the base cost: the first two are paid at the start, the third
 * once the item is made, and the days are the research cost at the caster's rate.
 * @param {object} o
 * @param {number} o.costCp
 * @param {ResearchRow} o.row the caster's level
 * @param {number} o.harder the spell level or bonus put into the item, which raises the throw
 * @param {boolean} o.ownComponents the buyer brings the special components
 * @returns {EnchantPlan | null} null where the item has no cost
 */
export function enchantPlan({ costCp, row, harder, ownComponents }) {
  if (row.rate <= 0 || costCp <= 0) return null;
  return { days: Math.ceil(costCp / (row.rate * 100)), upfrontCp: costCp * (ownComponents ? 1 : 2), researchCp: costCp, target: row.throw + harder };
}
