// @ts-check
/**
 * Cargo handling, warehouse space and prices that drift (RR pp. 375-377).
 * Pure: every figure is the imported page's and is passed in.
 */

/**
 * How long a warehouse takes to hand over or take in a load: its hours, and
 * the whole days they fill, never less than one.
 * @param {{stones: number, stonesPerHour: number, hoursPerDay: number, times: number}} load `times` what the wait outside the walls multiplies it by
 * @returns {{hours: number, days: number}}
 */
export function handlingTime({ stones, stonesPerHour, hoursPerDay, times }) {
  const hours = (stones / stonesPerHour) * times;
  return { hours, days: Math.max(1, Math.round(hours / hoursPerDay)) };
}

/**
 * What a warehouse's own workers charge for a load, in whole coppers.
 * @param {number} stones
 * @param {number} stonesPerGp
 * @returns {number}
 */
export const labourCp = (stones, stonesPerGp) => Math.round((stones / stonesPerGp) * 100);

/**
 * The warehouse space a market has left to let, or null where its families are not known.
 * @param {{families: number, perFamily: number, let: number}} market `let` the stone already rented
 * @returns {number | null}
 */
export const spaceLeft = ({ families, perFamily, let: rented }) => (families > 0 ? Math.max(0, families * perFamily - rented) : null);

/**
 * One more try at a chance that grows each time it fails and starts over once it comes up.
 * @param {{tries: number, chance: number, roll: number}} o `tries` failed so far, `chance` the percent each adds, `roll` a d100
 * @returns {{hit: boolean, tries: number}}
 */
export function growingChance({ tries, chance, roll }) {
  const hit = roll <= (tries + 1) * chance;
  return { hit, tries: hit ? 0 : tries + 1 };
}
