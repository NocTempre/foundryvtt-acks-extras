// @ts-check
/**
 * A fighter's figures off its own sheet: hit points, armor class, attack throw,
 * average damage and initiative, with the weapon in hand and what the attack
 * itself would add. One attack a round; a contest's own fields correct the rest.
 */
import { formulaAverage } from "../../lib/dice-bounds.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { previewAttack } from "../../lib/patches/attack-throw.mjs";
import { numOrNull } from "../../lib/util.mjs";

/** @typedef {import("./fields.mjs").Figures} Figures */
/** @typedef {{hp?: {max?: unknown}, ac?: {value?: unknown}, attack?: {throw?: unknown}, initiative?: {value?: unknown}}} FighterSystem */
/** @typedef {{type: string, system: {equipped?: boolean, damage?: {base?: {formula?: string}}}}} Carried */

/** @param {{value: string}[]} [rows] */
const summed = (rows = []) => rows.reduce((sum, { value }) => sum + (Number(value.replace("\u{2212}", "-").replaceAll(" ", "")) || 0), 0);

/**
 * What a contest reads off an actor; a figure its sheet lacks is null.
 * @param {Actor.Stored} actor
 * @returns {Figures}
 */
export function figuresOf(actor) {
  const system = /** @type {FighterSystem} */ (/** @type {unknown} */ (actor.system));
  const weapons = /** @type {Carried[]} */ (/** @type {unknown} */ (actor.items.filter((item) => item.type === ITEM_TYPE.weapon)));
  const weapon = weapons.find((item) => item.system.equipped) ?? weapons[0];
  const parts = weapon ? previewAttack(actor, /** @type {never} */ (weapon), { attackType: "melee" }) : null;
  const throwAt = numOrNull(system.attack?.throw);
  const average = formulaAverage(weapon?.system.damage?.base?.formula);
  return {
    hp: numOrNull(system.hp?.max),
    ac: numOrNull(system.ac?.value),
    hit: throwAt === null ? null : throwAt - summed(parts?.attack),
    damage: average === null ? null : Math.max(0, average + summed(parts?.damage)),
    init: numOrNull(system.initiative?.value) ?? 0,
  };
}
