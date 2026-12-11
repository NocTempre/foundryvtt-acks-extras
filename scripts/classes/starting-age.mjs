/* global game, ui, Roll */
/**
 * A class's starting age (RR p. 19): the dice formula its `startingAge` holds
 * and the roll of it that sets a character's age. Chargen rolls it when it
 * applies, and the character sheet's Edit Tags rolls it into the Age box; both
 * post the roll to chat as `plainRoll` does. The formula is the Judge's own
 * import or hand entry, so nothing here states a figure.
 */
import { LANG_PREFIX } from "./constants.mjs";
import { plainRoll } from "../lib/util.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

/** A class's starting age formula, trimmed, or the empty string where it holds none. */
export const startingAgeOf = (cls) => String(cls?.system?.startingAge ?? "").trim();

/**
 * Roll a starting age formula for a character and post it to chat. A formula
 * the roller cannot read is said in a warning and rolls nothing.
 * @param {object} actor the character the roll speaks as
 * @param {string} formula a dice formula, as `startingAgeOf` returns it
 * @returns {Promise<number|null>} the whole-year result, null where nothing was rolled
 */
export async function rollStartingAge(actor, formula) {
  if (!formula || !Roll.validate(formula)) {
    notifyGuidance("warn", game.i18n.format(`${LANG_PREFIX}.chargen.startingAgeBad`, { formula }));
    return null;
  }
  const roll = await plainRoll(actor, formula, {}, game.i18n.localize(`${LANG_PREFIX}.chargen.startingAgeRoll`));
  return Math.max(0, Math.round(roll.total));
}
