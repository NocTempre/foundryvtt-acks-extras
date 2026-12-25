// @ts-check
/**
 * What a caster has on that their class is not trained with. Such gear shuts
 * out the class's powers, spells among them (RR p. 15), and armor a caster is
 * trained in never does (RR p. 107). It warns every seat and stops none.
 */
import { LANG_PREFIX } from "./constants.mjs";
import { getLoadout, VIOLATION } from "../equipment/loadout.mjs";
import { automationOn } from "../lib/automations.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";

const GEAR_PREFIX = `${LANG_PREFIX}.cast.gear`;
const loc = makeLoc(GEAR_PREFIX);

/** @typedef {{notice: string, tip: string}} GearFinding */

/**
 * The gear in the way of a character's casting, in words; null for none, for a creature and with the switch off.
 * @param {unknown} caster
 * @returns {GearFinding | null}
 */
export function castGear(caster) {
  const actor = /** @type {Actor.Implementation} */ (caster);
  if (actor.type !== ACTOR_TYPE.character || !automationOn("automateCastingGear")) return null;
  const { nonProficientUse, violations } = /** @type {{nonProficientUse: boolean, violations: {type: string, items: {name: string}[]}[]}} */ (/** @type {unknown} */ (getLoadout(/** @type {Actor.Stored} */ (actor))));
  if (!nonProficientUse) return null;
  const gear = violations.find(({ type }) => type === VIOLATION.NON_PROFICIENT_USE)?.items ?? [];
  const isStyle = violations.every(({ type }) => type !== VIOLATION.WEAPON_NOT_PROFICIENT && type !== VIOLATION.ARMOR_NOT_PROFICIENT) && violations.some(({ type }) => type === VIOLATION.STYLE_NOT_PROFICIENT);
  return { notice: loc(isStyle ? "style" : "worn", { name: actor.name, gear: gear.map(({ name }) => name).join(", ") }), tip: loc("tip") };
}
