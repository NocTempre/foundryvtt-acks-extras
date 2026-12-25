// @ts-check
/**
 * The arithmetic of selling treasure found under a city that claims a share of
 * it: what a party sold lately, how likely an official is to ask about the next
 * sale, the city's share and what a fence pays. Every figure is passed in.
 */

/** @typedef {{partyId: string, time: number, gp: number}} TreasureSale what one sale, or one correction, adds to a party's treasure sold */
/** @typedef {{chance: number | null, step: number | null, stepGp: number | null, share: number | null}} TaxFigures percents, the step for each `stepGp` sold before */
/** @typedef {{share: number | null, friendShare: number | null}} FenceFigures percents of a treasure's value */

/** How a treasure may be sold: openly, or to a fence. */
export const TREASURE_ROUTES = Object.freeze({ open: "open", fence: "fence" });

const WHOLE = 100;
const roundCp = (/** @type {number} */ gp) => Math.round(gp * WHOLE) / WHOLE;

/**
 * The sales still inside the last month. A calendar with no month keeps them all.
 * @param {readonly TreasureSale[]} sales
 * @param {number} now
 * @param {number} month seconds
 */
export const recentSales = (sales, now, month) => sales.filter(({ time }) => month <= 0 || (time > now - month && time <= now));

/**
 * What a party sold in the last month, in gp of value.
 * @param {readonly TreasureSale[]} sales
 * @param {string} partyId
 * @param {number} now
 * @param {number} month seconds
 */
export const soldLately = (sales, partyId, now, month) => Math.max(0, roundCp(recentSales(sales, now, month).reduce((sum, sale) => (sale.partyId === partyId ? sum + sale.gp : sum), 0)));

/**
 * The chance in a hundred that an official asks, and the steps in it. Null where no chance is set.
 * @param {TaxFigures} figures
 * @param {number} sold what the party sold before this sale, in gp
 * @returns {{chance: number, steps: number} | null}
 */
export function askChance({ chance, step, stepGp }, sold) {
  if (chance === null) return null;
  const steps = stepGp !== null && stepGp > 0 ? Math.floor(sold / stepGp) : 0;
  return { steps, chance: Math.min(WHOLE, Math.max(0, chance + steps * (step ?? 0))) };
}

/**
 * A share of a treasure's value, in gp; null where the share is not set.
 * @param {number} valueGp
 * @param {number | null} share a percent
 */
export const shareOf = (valueGp, share) => (share === null ? null : roundCp((valueGp * share) / WHOLE));

/**
 * What a fence pays this party, as a percent of a treasure's value; null where it pays nothing known.
 * @param {FenceFigures} figures
 * @param {boolean} friend
 */
export const fenceShare = ({ share, friendShare }, friend) => (friend ? (friendShare ?? share) : share);
