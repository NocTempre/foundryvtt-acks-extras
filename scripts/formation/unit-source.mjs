// @ts-check
/* global foundry, fromUuid */
/** What a unit of a battle or a platoon of a fight reads off the creature or the group it stands for. */
import { sizeKeyOf } from "../lib/actor-read.mjs";
import { combatSpeedAtPace, speedsOf } from "../lib/capacity.mjs";
import { findMountAwaited } from "../lib/gen-chips.mjs";
import { castsKind } from "../magic/sacrifice-record-live.mjs";
import { troopRow } from "../henchmen/rules/troops.mjs";
import { commandRungs } from "../henchmen/rules/wages.mjs";
import { henchmenSets } from "../henchmen/rules.mjs";
import { monsterXpTables, workMonsterXp, xpFactsOf } from "../lib/monster-xp.mjs";
import { groupTree, isGroupActor } from "../lib/group-logic.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { countsLarge } from "./battle-army.mjs";
import { battleSet, battleTables, ratingRows } from "./battle.mjs";
import { monsterLevel } from "./fight-logic.mjs";
import { foraySet, tablesNow } from "./foray.mjs";
import { formationSets } from "./rules.mjs";
import { MOST_PLATOONS, formationFor } from "./skirmish-logic.mjs";
import { optTable } from "../lib/tables.mjs";

/** @typedef {import("./fight-logic.mjs").Platoon} Platoon */
/** @typedef {{type?: string, flags?: object, system?: {ac?: {value?: number | null}, saves?: {death?: {value?: number | null}}}}} Sheet an actor, or what a group kept of one */
/** @typedef {{template: {label: string, snapshot: Sheet}, size: {current: number}, mounted?: boolean, key?: string, gen?: {mount?: import("../lib/gen-chips.mjs").Mount}, service?: {type?: string, people?: string, veteran?: boolean}}} Stack */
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
const platoonsOf = (troops, size) => (size ? Array.from({ length: Math.min(MOST_PLATOONS, Math.ceil(troops / size)) }, (_, at) => (at === MOST_PLATOONS - 1 ? troops - at * size : Math.min(size, troops - at * size))) : [troops]);

/** The size the article counts a body by: the sheet's own, the greatest as huge and the least as a man. */
function sizeOf(/** @type {Sheet} */ sheet) {
  const { type, system, flags } = sheet;
  // What a group kept of a sheet is data, so its flags are read off the record.
  const kept = /** @type {Record<string, Record<string, unknown> | undefined>} */ (flags ?? {});
  const own = { type, system, flags, getFlag: (/** @type {string} */ scope, /** @type {string} */ key) => kept[scope]?.[key] };
  /** @type {unknown} */
  const size = sizeKeyOf(/** @type {never} */ (own));
  if (size === "large") return size;
  return typeof size === "string" && ["huge", "gigantic", "colossal"].includes(size) ? "huge" : "man";
}

/**
 * How fast riders go in a fight, by what bears them (RR 308): the mount their group records, or else the pace of their row among the troops (RR 439). Null where neither says.
 * @param {Stack} stack
 * @returns {Promise<number | null>}
 */
async function borneSpeed({ gen, service: { type = "", veteran = false } = {} }) {
  const found = await findMountAwaited(gen?.mount);
  const mount = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (found && await fromUuid(/** @type {never} */ (found.uuid))));
  const pace = /** @type {{move: number | null} | null} */ (troopRow({ type, veteran }))?.move ?? null;
  return (mount ? speedsOf(mount).combat : null) ?? (pace === null ? null : combatSpeedAtPace(pace));
}

/** What a platoon has before anyone leads it or it has fought. */
export const FRESH = Object.freeze({ foeId: "", size: "man", formation: "irregularFoot", speed: null, lieutenant: "", heroes: [], standard: "", states: [], ordered: false, strike: { front: null, second: null, on: null, bonus: null, cleaves: null, disorder: null, morale: null } });

/**
 * The platoons a group, with the groups inside it, or a creature brings to a fight, rated from the imported table (JJ 282).
 * @param {string} uuid
 * @param {{foeId?: string, stackKey?: string, count?: number}} [said] the row of those met they are, the one body of a group asked for, and how many of a creature
 * @returns {Promise<Platoon[]>}
 */
export async function platoonsFrom(uuid, { foeId = "", stackKey: only = "", count = 1 } = {}) {
  const source = /** @type {Source | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {never} */ (uuid))));
  if (!source) return [];
  const unit = (/** @type {Sheet} */ sheet, /** @type {Pick<Platoon, "name" | "groupUuid" | "stackKey" | "br" | "level" | "men" | "whole" | "size" | "formation"> & {speed?: number | null}} */ said) => ({ ...foundry.utils.deepClone(FRESH), id: foundry.utils.randomID(), uuid: said.groupUuid || uuid, foeId, ...said, save: sheet.system?.saves?.death?.value ?? null });
  await Promise.all([battleSet.load(), foraySet.load(), formationSets["skirmish"]?.load(), henchmenSets["wages"]?.load()]);
  const mostOf = (/** @type {string} */ size) => (/** @type {{rows?: {id: string, most: number | null}[]} | null} */ (optTable("skirmish", "sizes"))?.rows ?? []).find(({ id }) => id === size)?.most ?? null;
  if (!isGroupActor(/** @type {never} */ (source))) {
    const size = sizeOf(source);
    const whole = count > 1 ? mostOf(size) : 1;
    return platoonsOf(count, whole).map((men) => unit(source, { name: source.name, groupUuid: "", stackKey: "", br: null, level: armyLevel(source), men, whole: whole ?? men, size, formation: formationFor({}) }));
  }
  const { infantry, cavalry } = platoon();
  const groups = /** @type {Source[]} */ (groupTree(source)).map((group) => ({ group, bodies: (group.system.stacks ?? []).filter(({ key, size }) => size.current > 0 && (!only || key === only)) }));
  const riders = groups.flatMap(({ bodies }) => bodies.filter(({ mounted }) => mounted));
  const speeds = new Map(await Promise.all(riders.map(async (stack) => /** @type {const} */ ([stack, await borneSpeed(stack)]))));
  return groups.flatMap(({ group, bodies }) => bodies.flatMap((stack) => {
    const { template, size, mounted = false, key = "", service: { type, people = "human" } = {} } = stack;
    const large = countsLarge({ people, mounted });
    const own = large ? "large" : sizeOf(template.snapshot);
    const said = {
      name: bodies.length === 1 ? group.name : `${template.label} (${group.name})`,
      groupUuid: group.uuid,
      stackKey: key,
      br: ratingRows().find(({ id }) => id === type)?.[people] ?? null,
      level: armyLevel(template.snapshot, type ? people : ""),
      whole: large ? cavalry : (own === "man" ? null : mostOf(own)) ?? infantry,
      size: own,
      formation: formationFor({ type: type ?? "", mounted }),
      speed: speeds.get(stack) ?? null,
    };
    return platoonsOf(size.current, said.whole).map((men) => unit(template.snapshot, { ...said, men }));
  }));
}

/**
 * The platoons the creatures of these rows make.
 * @param {readonly import("./fight-logic.mjs").Foe[]} foes
 */
export const bandsFrom = async (foes) => (await Promise.all(foes.map(async ({ uuid, id: foeId, stackKey, count, name }) => {
  const found = uuid && count > 0 ? await platoonsFrom(uuid, { foeId, stackKey, count }) : [];
  // One known by its name alone still stands somewhere, its figures for a hand to give.
  return found.length > 0 ? found : [{ ...foundry.utils.deepClone(FRESH), id: foundry.utils.randomID(), uuid, name, foeId, groupUuid: "", stackKey: "", br: null, level: null, save: null, men: count, whole: count }];
}))).flat();
