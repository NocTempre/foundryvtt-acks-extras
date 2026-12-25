// @ts-check
/**
 * A creature on the monster chassis as the rules for a slain one's body ask
 * after it (`lib/body-worth.mjs`): its types, age, Hit Dice, weight and scores,
 * read off its sheet.
 */
import MonsterExtras from "./monster-extras.mjs";
import { monsterSets } from "./rules.mjs";
import { abilityMod, enteredScore, monsterHitDice, rankOfSize } from "../lib/actor-read.mjs";
import { isNaturalAttack } from "../lib/item-model.mjs";

/** @typedef {import("../lib/body-worth.mjs").Creature} Creature */
/** @typedef {{id: string, name: string, type: string, flags?: Record<string, Record<string, unknown>|undefined>, system?: {cost?: number, damage?: {base?: {formula?: string}}}}} BodyItem */
/** @typedef {Omit<Actor.Stored, "items"> & {items: {contents: BodyItem[]}}} Body */
/**
 * What of the sheet's own record a body is read from.
 * @typedef {{types?: string[], age?: string, size?: string, noncombatant?: boolean, hd?: {asterisks?: number}, mass?: {lbs?: number|null}, speeds?: {type?: string, combat?: number|null}[], spellcasting?: {class?: string}}} BodyRecord
 */

/** The tables a body is worked out from, for each press that reads them. */
export const bodySet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (monsterSets["bodies"]);

/** The three scores a pelt's worth moves by. */
export const PELT_SCORES = Object.freeze(["str", "con", "cha"]);
const SCORES = Object.freeze(["str", "int", "wis", "dex", "con", "cha"]);

/** The sheet's own record of a creature. */
export const recordOf = (/** @type {Body} */ actor) => /** @type {BodyRecord} */ (/** @type {unknown} */ (MonsterExtras.fromActor(actor)));

/** A creature's natural weapons. */
export const weaponsOf = (/** @type {Body} */ actor) => actor.items.contents.filter((item) => isNaturalAttack(item));

/**
 * The creature as the pages ask after it.
 * @param {Body} actor
 * @returns {Creature}
 */
export function creatureOf(actor) {
  const extras = recordOf(actor);
  const { count } = monsterHitDice(actor);
  const scores = Object.fromEntries(PELT_SCORES.map((key) => [key, enteredScore(actor, key)]));
  const flies = (extras.speeds ?? []).some((speed) => speed.type === "fly" && Number(speed.combat) > 0);
  return {
    name: actor.name,
    types: [...(extras.types ?? [])],
    age: extras.age ?? "",
    hitDice: count > 0 ? count : null,
    asterisks: extras.hd?.asterisks ?? 0,
    pounds: extras.mass?.lbs ?? null,
    noncombatant: extras.noncombatant === true,
    scores,
    modifiers: SCORES.reduce((sum, key) => sum + abilityMod(actor, key), 0),
    attacks: weaponsOf(actor).length,
    carriesRider: flies && (rankOfSize(extras.size) ?? 0) >= (rankOfSize("large") ?? 0),
  };
}
