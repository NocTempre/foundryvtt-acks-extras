// @ts-check
/** Whom a dawn wakes of those who return after a death, and where each of them stands now. */

/** @typedef {import("./secret-fields.mjs").ReturnRow} ReturnRow */
/** @typedef {import("./secret-fields.mjs").Returns} Returns */

/**
 * Whom a dawn wakes: everybody whose death is written down, since none is once nobody returns any more.
 * @param {Returns} returns
 * @param {number} now
 * @param {(at: number) => number} dawnAfter the first dawn after a moment
 */
export const wakers = (returns, now, dawnAfter) => returns.rows.filter(({ diedAt }) => diedAt !== null && dawnAfter(diedAt) <= now);

/**
 * Where somebody stands on the board: dead, won over, or alive.
 * @param {ReturnRow} row
 * @param {boolean} dead whether they are marked dead
 * @returns {"dead" | "won" | "alive"}
 */
export function zoneOf({ won, diedAt }, dead) {
  if (dead || diedAt !== null) return "dead";
  return won ? "won" : "alive";
}
