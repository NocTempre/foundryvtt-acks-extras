// @ts-check
/* global foundry, fromUuid */
/** What a unit of a battle or a platoon of a fight reads off the creature or the group it stands for. */
import { castsKind } from "../magic/sacrifice-record-live.mjs";
import { commandRungs } from "../henchmen/rules/wages.mjs";
import { henchmenSets } from "../henchmen/rules.mjs";
import { monsterXpTables, workMonsterXp, xpFactsOf } from "../lib/monster-xp.mjs";
import { isGroupActor } from "../lib/group-logic.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { countsLarge } from "./battle-army.mjs";
import { battleSet, battleTables, ratingRows } from "./battle.mjs";
import { monsterLevel } from "./fight-logic.mjs";
import { foraySet, tablesNow } from "./foray.mjs";

/** @typedef {import("./fight-logic.mjs").Platoon} Platoon */
/** @typedef {{type?: string, flags?: object, system?: {ac?: {value?: number | null}, saves?: {death?: {value?: number | null}}}}} Sheet an actor, or what a group kept of one */
/** @typedef {{template: {label: string, snapshot: Sheet}, size: {current: number}, mounted?: boolean, key?: string, service?: {type?: string, people?: string}}} Stack */
/** @typedef {Sheet & {name: string, uuid: string, system: {stacks?: Stack[]}}} Source */

/**
 * The figures a hero is rated from (RR 466), null where the sheet has none.
 * @param {Sheet} sheet
 */
export function heroFigures(sheet) {
  const { rating } = xpFactsOf(/** @type {never} */ (sheet));
  // A class counts as the abilities the page gives it, more where it casts arcane spells; a monster's are those its Hit Dice are marked with.
  const { classAbilities, casterAbilities } = battleTables().figures;
  const ofClass = (castsKind(sheet, "arcane") ? casterAbilities : classAbilities) ?? null;
  return { ac: sheet.system?.ac?.value ?? null, hd: rating?.count ?? null, abilities: sheet.type === ACTOR_TYPE.character ? ofClass : rating?.abilities ?? null };
}

/**
 * The army level of what a sheet describes: its worth in experience on the monsters' table, or the table's first for ordinary men (JJ 282).
 * @param {Sheet} sheet
 * @param {string} [people]
 */
function armyLevel(sheet, people = "") {
  const { levels } = tablesNow();
  if (people === "human") return levels[0]?.level ?? null;
  const { rating, stated } = xpFactsOf(/** @type {never} */ (sheet));
  return monsterLevel(levels, stated ?? workMonsterXp(rating, monsterXpTables())?.xp ?? null);
}

/** How many ordinary men, and how many mounted or large, a platoon holds (RR 169), null where the page is not read. */
function platoon() {
  const { infantry = null, cavalry = null } = commandRungs().at(-1) ?? {};
  return { infantry, cavalry };
}

/**
 * The platoons a body of troops makes: as many full ones as stand, and one for the rest.
 * @param {number} troops
 * @param {number | null} size
 * @returns {number[]} how many stand in each
 */
const platoonsOf = (troops, size) => (size ? Array.from({ length: Math.ceil(troops / size) }, (_, at) => Math.min(size, troops - at * size)) : [troops]);

/**
 * The platoons a group or a creature brings to a fight, rated from the imported table (JJ 282).
 * @param {string} uuid
 * @returns {Promise<Platoon[]>}
 */
export async function platoonsFrom(uuid) {
  const source = /** @type {Source | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {never} */ (uuid))));
  if (!source) return [];
  const unit = (/** @type {Sheet} */ sheet, /** @type {Omit<Platoon, "id" | "uuid" | "save">} */ said) => ({ id: foundry.utils.randomID(), uuid, ...said, save: sheet.system?.saves?.death?.value ?? null });
  await Promise.all([battleSet.load(), foraySet.load(), henchmenSets["wages"]?.load()]);
  if (!isGroupActor(/** @type {never} */ (source))) return [unit(source, { name: source.name, groupUuid: "", stackKey: "", br: null, level: armyLevel(source), men: 1, whole: 1 })];
  const { infantry, cavalry } = platoon();
  const bodies = (source.system.stacks ?? []).filter(({ size }) => size.current > 0);
  return bodies.flatMap(({ template, size, mounted = false, key = "", service: { type, people = "human" } = {} }) => {
    const said = {
      name: bodies.length === 1 ? source.name : `${template.label} (${source.name})`,
      groupUuid: source.uuid,
      stackKey: key,
      br: ratingRows().find(({ id }) => id === type)?.[people] ?? null,
      level: armyLevel(template.snapshot, type ? people : ""),
      whole: countsLarge({ people, mounted }) ? cavalry : infantry,
    };
    return platoonsOf(size.current, said.whole).map((men) => unit(template.snapshot, { ...said, men }));
  });
}
