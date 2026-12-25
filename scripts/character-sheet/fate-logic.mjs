// @ts-check
/** Which of a card's rolls a Fate Point may throw again (JJ 395). Foundry-free. */
import { D20_FACES, naturalOf } from "../lib/throws.mjs";

/** @typedef {{total?: number, dice: {faces?: number}[], reroll: () => Promise<Again>}} Thrown  a stored roll */
/** @typedef {Thrown & {render: () => Promise<string>}} Again  the same dice thrown again */

/**
 * The roll of a card a point may throw again: its d20, unless it came up a 1, or else its damage.
 * @param {Thrown[]} rolls
 * @param {"throw" | "damage"} what
 * @returns {Thrown | null}
 */
export function fatedRoll(rolls, what) {
  const isThrow = (/** @type {Thrown} */ roll) => roll.dice[0]?.faces === D20_FACES;
  const found = rolls.find((roll) => isThrow(roll) === (what === "throw") && roll.dice.length > 0);
  if (!found || (what === "throw" && naturalOf(/** @type {Parameters<typeof naturalOf>[0]} */ (/** @type {unknown} */ (found))) === 1)) return null;
  // A lone roll of other dice is a check of its own; damage is what follows a throw.
  return what === "damage" && !rolls.some(isThrow) ? null : found;
}
