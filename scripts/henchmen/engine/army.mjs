// @ts-check
/* global Actor, foundry, game */
/**
 * An army read off its groups (RR 427-435). An army is a group with groups
 * inside it; each stack is a body of troops and says in its `service` where they
 * came from: hired, levied from a domain, sent by a vassal or come as followers.
 * This file raises such troops, takes some away, rests them and lists them.
 * Other features ask for it as the `army` service.
 */
import { writePlaceList } from "./market-lists.mjs";
import { createCompany, dressStack, MOUNTED_TYPES, troopBodyFlags } from "./hire-group.mjs";
import { CONSCRIPT_TYPE, peopleOf, printedHp, qualityOf, serviceFigures, serviceMorale, serviceOfKind, troopClassName, troopRow, troopTypes } from "../rules/troops.mjs";
import { henchmenSets } from "../rules.mjs";
import { hiredUnitsOf } from "./service-tree.mjs";
import { troopCreature } from "./troop-creature.mjs";
import { fightsAs } from "../rules/wages.mjs";
import { countCalamities, pressUnitLoyalty } from "./unit-loyalty-roll.mjs";
import { troopTitle } from "../spec-label.mjs";
import { stackWage } from "../unit-wage-figure.mjs";
import { addStack, applyCasualties, patchStack, removeStack, splitStack } from "../../lib/group.mjs";
import { groupTree, mergeStack } from "../../lib/group-logic.mjs";
import { HUMAN, peopleKept } from "../../lib/peoples.mjs";
import * as services from "../../lib/services.mjs";
import { STOCK_HIT_DICE } from "../../lib/stock-dice.mjs";
import { docOf } from "../../lib/util.mjs";

/** @typedef {"mercenary" | "conscript" | "militia" | "clanhold" | "vassal" | "follower"} Source */
/** @typedef {{type?: string, veteran?: boolean, source?: Source, domain?: string, raisedAt?: number, shift?: number, qualify?: number, unpaid?: boolean, home?: boolean, rest?: {until: number | null, note: string}, people?: string}} Service */
/** @typedef {{key: string, size: {current: number}, service: Service, mounted: boolean, template: {label: string}}} Stack */
/** @typedef {Actor.Stored & {system: {toObject: () => object, stacks: Stack[], unit: {officerUuid: string, employerUuid: string, loyalty: number | null}, stackOf: (key: string) => Stack | null, unitMoraleOf: (stack: Stack) => number}}} Group */
/** @typedef {{group: Group, stack: string, name: string, type: string, people: string, quality: string, troops: number, mounted: boolean, source: Source, domain: string, morale: number, loyalty: number | null, wage: number | null, worth: number | null, veteran: boolean, home: boolean, out: boolean, until: number | null}} Troops `wage` is what the whole body is paid a month and `worth` what its kind earns; `out` is resting. */
/** @typedef {{type: string, veteran?: boolean, count: number, source?: Source, name?: string, unpaid?: boolean, people?: string, morale?: number | null, hitDie?: string, service?: Service}} Raised `morale` is the base where the tables hold none for the type */

/** Whether a body of troops is out of action now. */
const isResting = (/** @type {Service} */ { rest }) => rest !== undefined && (rest.until === null || rest.until > game.time.worldTime);

/** What `count` bodies come to at a figure each. */
const times = (/** @type {number | null | undefined} */ each, /** @type {number} */ count) => (each === null || each === undefined ? null : each * count);

/**
 * The bodies of troops one group holds.
 * @param {Group} group
 * @returns {Troops[]}
 */
function troopsOf(group) {
  return group.system.stacks.filter((stack) => stack.size.current > 0).map((stack) => {
    const { service } = stack;
    const figure = /** @type {{each?: number | null, worked?: number | null} | null} */ (stackWage(/** @type {never} */ (group), stack));
    return {
      group,
      stack: stack.key,
      name: stack.template.label,
      type: service.type ?? "",
      people: peopleOf(service),
      quality: qualityOf(service),
      troops: stack.size.current,
      mounted: stack.mounted,
      source: service.source ?? "mercenary",
      domain: service.domain ?? "",
      morale: group.system.unitMoraleOf(stack),
      loyalty: group.system.unit.loyalty,
      wage: times(figure?.each, stack.size.current),
      worth: times(figure?.worked ?? figure?.each, stack.size.current),
      veteran: service.veteran === true,
      home: service.home === true,
      out: isResting(service),
      until: service.rest?.until ?? null,
    };
  });
}

/**
 * An army: who leads it, who commands each group inside it, and its troops.
 * @param {Group} group
 * @returns {{leader: Actor.Stored | null, commanders: {actor: Actor.Stored, group: Group}[], units: Troops[]}}
 */
export function armyOf(group) {
  const tree = /** @type {Group[]} */ (groupTree(group));
  const commanders = tree.flatMap((each) => {
    const actor = /** @type {Actor.Stored | null} */ (docOf(each.system.unit.officerUuid));
    return actor ? [{ actor, group: each }] : [];
  });
  const leader = commanders.find((each) => each.group === group)?.actor ?? /** @type {Actor.Stored | null} */ (docOf(group.system.unit.employerUuid));
  return { leader, commanders, units: tree.flatMap(troopsOf) };
}

/**
 * Raise a body of troops onto a group, as a hire stands them: their people's and kind's stat block, gear, morale and wage.
 * @param {Group} group
 * @param {Raised} raised
 * @returns {Promise<string | null>} the new stack's key
 */
async function raise(group, { type, veteran = false, people = HUMAN, count, source = "mercenary", name = "", unpaid = false, morale = null, hitDie = "", service: own = {} }) {
  const row = troopRow({ type, veteran, people });
  const label = name || troopTitle(type, people);
  const creature = await troopCreature(people, type);
  /** @type {unknown} */
  const className = troopClassName(row);
  const Implementation = /** @type {new (data: never) => Actor} */ (/** @type {unknown} */ (Actor.implementation));
  const proto = new Implementation(/** @type {never} */ ({
    name: label,
    type: "character",
    prototypeToken: { actorLink: false },
    flags: /** @type {object} */ (troopBodyFlags(row)),
    system: { details: { level: row?.level ?? 0, class: typeof className === "string" ? className : "" }, hp: { hd: hitDie || STOCK_HIT_DICE } },
  }));
  /** @type {unknown} */
  const fixedHp = printedHp(row);
  /** @type {unknown} */
  const key = await addStack(/** @type {never} */ (group), /** @type {never} */ (creature ?? proto), { count, ...(hitDie ? {} : { fixedHp: /** @type {never} */ (fixedHp) }) });
  if (typeof key !== "string") return null;
  const service = /** @type {Service} */ ({ type, ...serviceOfKind(veteran ? "veteran" : "regular"), source, ...peopleKept(people), ...(unpaid ? { unpaid } : {}), ...own });
  await patchStack(group, key, (/** @type {{template: {label: string, uuid: string | null}, service: object, mounted: boolean, baseMorale: number | null}} */ stack) => {
    stack.template.label = label;
    if (!creature) stack.template.uuid = null;
    stack.service = { ...stack.service, ...service };
    stack.mounted = MOUNTED_TYPES.has(type);
    stack.baseMorale = serviceMorale(service) ?? (morale === null ? null : morale + (own.shift ?? 0));
  });
  if (type !== CONSCRIPT_TYPE) await dressStack(/** @type {never} */ (group), key, row);
  return key;
}

/** `raise`, once the troop tables are in hand. */
export const addTroops = /** @type {typeof raise} */ (/** @type {unknown} */ (henchmenSets["pay"]?.command(raise)));

/**
 * Take troops off a group who left it living: no body is counted fallen.
 * @param {Group} group
 * @param {string} stackKey
 * @param {number} count
 * @returns {Promise<number>} how many went
 */
export async function dropTroops(group, stackKey, count) {
  const here = group.system.stackOf(stackKey)?.size.current ?? 0;
  const going = Math.min(Math.max(0, Math.floor(count)), here);
  if (going === 0) return 0;
  if (going === here) {
    await removeStack(group, stackKey);
    return going;
  }
  const parted = await splitStack(/** @type {never} */ (group), stackKey, going);
  // Bodies on the map cannot be parted from the rest; they go as the fallen do.
  if (parted === null) return applyCasualties(/** @type {never} */ (group), stackKey, going);
  await removeStack(group, parted);
  return going;
}

/**
 * Put a body of troops out of action until a time, or until a hand calls it back where none is given.
 * @param {Group} group
 * @param {string} stackKey
 * @param {{until: number | null, note?: string}} rest a time already past brings it back
 */
export const restTroops = (group, stackKey, { until, note = "" }) => patchStack(group, stackKey, (/** @type {{service: Service}} */ stack) => {
  stack.service = { ...stack.service, rest: { until, note } };
});

/**
 * Change what a body of troops' service says.
 * @param {Group} group
 * @param {string} stackKey
 * @param {Service} change
 */
const setService = (group, stackKey, change) => patchStack(group, stackKey, (/** @type {{service: Service}} */ stack) => {
  stack.service = { ...stack.service, ...change };
});

/** What makes two bodies of troops one: their label, their gear and their whole service, a rest that is over left out. */
const likeness = (/** @type {Stack & {kit?: {ref?: string, name?: string, row?: string}, baseMorale?: number | null}} */ { template, service: { rest, ...service }, kit: { ref = "", name = "", row = "" } = {}, baseMorale, mounted }) => ({ label: template.label, service, kit: { ref, name, row }, baseMorale, mounted, rest: isResting({ ...(rest ? { rest } : {}) }) ? rest : null });

/**
 * Stand bodies that are alike in every way as one, under the first one's key, so a levy that comes in parts makes whole units.
 * @param {Group} group
 */
async function fold(group) {
  const { stacks } = /** @type {{stacks: Stack[]}} */ (/** @type {unknown} */ (group.system.toObject()));
  /** @type {Stack[]} */
  const kept = [];
  for (const stack of stacks) {
    const into = stack.service.type ? kept.find((each) => foundry.utils.equals(likeness(each), likeness(stack))) : undefined;
    if (into) mergeStack(into, stack);
    else kept.push(stack);
  }
  if (kept.length < stacks.length) await group.update(/** @type {never} */ ({ "system.stacks": kept }));
}

/**
 * A new company for troops nobody hired.
 * @param {Actor.Stored | null} leader who it serves
 * @param {{name: string, loyalty?: number | null, ownership?: object}} how a loyalty left out is a hired company's
 * @returns {Promise<Group | null>}
 */
const newCompany = (leader, { name, ...how }) => /** @type {Promise<Group | null>} */ (createCompany(/** @type {never} */ (leader), null, name, how));

/**
 * Put mercenaries found across the realm on a place's market, where Hire as Group makes them an offer (RR 427-428).
 * @param {Actor.Stored} place
 * @param {{type: string, people?: string, troops: number, leader: string}} found `leader` is whose search it was
 * @returns {Promise<{error?: string}>}
 */
function offer(place, { type, people = HUMAN, troops, leader }) {
  const wageGp = /** @type {number | null} */ (serviceFigures({ type, people })?.each ?? null);
  return /** @type {Promise<{error?: string}>} */ (writePlaceList(/** @type {never} */ (place), "addCandidate", {
    // Its own id, so that two alike found at once are two rows and not one press sent twice.
    row: { id: foundry.utils.randomID(), segment: `mercenary:${type}`, kind: "mercenary", name: troopTitle(type, people), quantity: troops, level: 0, troopType: type, people, wageGp, wageUnit: "month", availableFromTime: game.time.worldTime, status: "available", monthLong: true, highlightFor: leader },
  }));
}

services.register("army", {
  armyOf, addTroops, dropTroops, restTroops, setService, newCompany, offer, fold, countCalamities,
  rollLoyalty: pressUnitLoyalty,
  split: splitStack,
  unitsUnder: hiredUnitsOf,
  types: troopTypes,
  title: troopTitle,
  fights: fightsAs,
  quality: qualityOf,
  wage: (/** @type {string} */ type, /** @type {string} */ people) => serviceFigures({ type, people })?.each ?? null,
  row: troopRow,
  ready: () => henchmenSets["pay"]?.load(),
});
