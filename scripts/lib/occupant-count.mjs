// @ts-check
/* global Roll */
/**
 * The count of a line that stands for a number of one creature, on a place's
 * roster or from a wandering encounter's throw: where its dice come from, the
 * throw, and the card that shows both.
 */
import { GROUP_LANG_PREFIX } from "./constants.mjs";
import { isCreatureStack, lineReading } from "./group-encounter-logic.mjs";
import { itemCite } from "./library.mjs";
import { renderRollCard } from "./roll-card.mjs";
import { traceLine } from "./roll-dialog.mjs";
import { makeLoc } from "./util.mjs";

/** @typedef {import("./library.mjs").LibraryDoc} LibraryDoc */
/** @typedef {import("./group-encounter-logic.mjs").RollContext} RollContext */
/** @typedef {import("./group-encounter-logic.mjs").RollState} RollState */
/** @typedef {{formula: string, source: string}} CountDice the dice, "" for none, and the words for where they were read */
/** @typedef {{die: Roll, total: number}} CountRoll */
/** @typedef {{name: string, count: number, source?: string, roll?: CountRoll | null}} CountLine */

const THROWN_PREFIX = `${GROUP_LANG_PREFIX}.thrown`;
const ROLL_PREFIX = `${GROUP_LANG_PREFIX}.roll`;
const loc = makeLoc(THROWN_PREFIX);
const rollWords = makeLoc(ROLL_PREFIX);

/**
 * A line's dice: its own, else the creature's for that encounter line and side.
 * @param {LibraryDoc | null} actor
 * @param {{formula?: string, context?: RollContext, state?: RollState}} [options]
 * @returns {CountDice}
 */
export function countDice(actor, { formula = "", context = "wilderness", state = "wandering" } = {}) {
  const own = formula.trim();
  if (own) return { formula: own.replaceAll(/\s*[×x]\s*(?=\d)/giu, "*"), source: loc("own", { formula: own }) };
  const read = actor && isCreatureStack({ template: { type: actor.type ?? "" } }) ? lineReading(actor, context, state).formula : "";
  if (!read) return { formula: "", source: "" };
  const cite = itemCite(actor) || rollWords("noCite");
  return { formula: read, source: loc("creature", { formula: read, where: rollWords(`context.${context}`), found: rollWords(`state.${state}`), cite }) };
}

/**
 * Throw a count, one body at the least. Null for no dice, or for dice Foundry refuses.
 * @param {string} formula
 * @returns {Promise<CountRoll | null>}
 */
export async function rollCount(formula) {
  if (!formula) return null;
  try {
    const die = await new Roll(formula).evaluate();
    return { die, total: Math.max(1, Math.floor(die.total)) };
  } catch {
    return null;
  }
}

/**
 * The card of one or more counts: each creature with where its dice were read, the throw and the number.
 * @param {{title: string, subtitle?: string, lines: CountLine[], footnote?: string, buttons?: import("./roll-card.mjs").RollCardAction[]}} card
 * @returns {string}
 */
export function countCard({ title, subtitle = "", lines, footnote = "", buttons = [] }) {
  const rows = lines.map(({ name, count, source = "", roll = null }) => ({ name, total: count, detail: source, trace: roll ? traceLine(roll.die) : "" }));
  return renderRollCard({ title, subtitle, sections: [{ rows }], footnote, buttons, labels: { name: loc("creatureHead"), total: loc("countHead") } });
}
