// @ts-check
/**
 * A magic item made to order (JJ 131), figured from the research rules
 * (RR 388-391): the days a spellcaster of a level takes, what is paid and when,
 * and the throw that ends it. Pure: every printed figure is passed in.
 */
import { parseMoneyCp } from "./commissions.mjs";

/**
 * @typedef {{level: number, ratePerDay: string, throw: number}} ResearchRow
 * @typedef {{days: number, upfrontCp: number, researchCp: number, target: number}} EnchantPlan
 */

/** The kinds of magic item the lower of the two printed caster levels may make. */
const SMALL_KINDS = new Set(["potion", "scroll"]);

/**
 * The lowest caster level that makes an item of this kind.
 * @param {string} kind
 * @param {{smallItemLevel: number, itemLevel: number}} levels
 * @returns {number}
 */
export const levelFor = (kind, { smallItemLevel, itemLevel }) => (SMALL_KINDS.has(kind) ? smallItemLevel : itemLevel);

/**
 * Plan a magic item of base cost `costCp`. Its material, component and research
 * costs are each the base cost: the first two are paid at the start, the third
 * once the item is made, and the days are the research cost at the caster's rate.
 * @param {object} o
 * @param {number} o.costCp
 * @param {ResearchRow} o.row the caster's level
 * @param {number} o.rateCapGp the most a day a magic item's research goes by, whatever the level
 * @param {number} o.harder the spell level or bonus put into the item, which raises the throw
 * @param {boolean} o.ownComponents the buyer brings the special components
 * @returns {EnchantPlan | null} null where the rate does not read or the item has no cost
 */
export function enchantPlan({ costCp, row, rateCapGp, harder, ownComponents }) {
  const rate = Math.min(parseMoneyCp(row.ratePerDay), rateCapGp * 100);
  if (rate <= 0 || costCp <= 0) return null;
  return { days: Math.ceil(costCp / rate), upfrontCp: costCp * (ownComponents ? 1 : 2), researchCp: costCp, target: row.throw + harder };
}

/**
 * Whether the throw makes the item.
 * @param {number} die the unmodified die
 * @param {{target: number, failsThrough: number}} o
 * @returns {boolean}
 */
export const enchantSucceeds = (die, { target, failsThrough }) => die > failsThrough && die >= target;
