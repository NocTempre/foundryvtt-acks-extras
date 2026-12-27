// @ts-check
/* global Hooks, foundry, game */
/**
 * Companies in a battle (RR 435, 470): the groups that hold troops brought to
 * one army as units no larger than a company, and what the battle cost them
 * written back to the groups they came from. A unit keeps the group and stack it
 * came from; one typed by hand has neither and is left alone.
 */
import { battleTables, ratingRows, titleOf, writeBattle } from "./battle.mjs";
import { TROOPS, calamitiesOf, tollOf, unitSizes } from "./battle-logic.mjs";
import { automationOn, unswitched } from "../lib/automations.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { applyCasualties } from "../lib/group.mjs";
import { worldGroups } from "../lib/group-logic.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import * as services from "../lib/services.mjs";
import { docOf, elementOf, wholeDoc } from "../lib/util.mjs";
import { secondsPerWeek } from "../lib/world-time.mjs";

/** @typedef {import("./battle-logic.mjs").Battle} Battle */
/** @typedef {import("./battle-logic.mjs").SideKey} SideKey */
/** @typedef {import("./battle-logic.mjs").Unit} Unit */
/** @typedef {import("./battle.mjs").Place} Place */
/** @typedef {import("../henchmen/engine/army.mjs").Group} Group */
/** @typedef {import("../henchmen/engine/army.mjs").Troops} Troops */
/** @typedef {typeof import("../henchmen/engine/army.mjs")} ArmyFile */
/** @typedef {{armyOf: ArmyFile["armyOf"], dropTroops: ArmyFile["dropTroops"], restTroops: ArmyFile["restTroops"], ready: () => Promise<unknown>, fold: (group: Group) => Promise<void>, countCalamities: (group: Group, calamities: number, note: string) => Promise<void>, rollLoyalty: (group: Group, how: {more: number, event: Event}) => Promise<void>, split: (group: Group, stackKey: string, count: number) => Promise<string | null>}} Army */
/** @typedef {{men: number | null, large: number | null, huge: number | null}} Sizes The most of each size a unit may hold. */
/** @typedef {{group: Group, troops: number, units: Troops[]}} Company */

const army = () => /** @type {Army | null} */ (services.get("army"));

/** How many of a body of troops this battle holds already, their losses not yet written back. */
const fielded = (/** @type {Battle} */ battle, /** @type {Troops} */ { group, stack }) => battle.units.filter((unit) => unit.groupUuid === group.uuid && unit.stackKey === stack && !unit.written).reduce((sum, { troops }) => sum + (troops ?? 0), 0);

/**
 * The companies that can still send troops to the battle: those serving, not at home nor resting.
 * @param {Battle} battle
 * @returns {Promise<Company[]>}
 */
export async function companiesFor(battle) {
  const service = army();
  if (!service) return [];
  await service.ready();
  // Those healed since the last battle stand with their company again; a body this battle holds keeps its place.
  for (const group of /** @type {Group[]} */ (worldGroups())) {
    if (group.isOwner && battle.units.every((unit) => unit.groupUuid !== group.uuid || unit.written)) await service.fold(group);
  }
  return /** @type {Group[]} */ (worldGroups()).flatMap((group) => {
    const units = service.armyOf(group).units
      .filter((unit) => unit.group === group && unit.type !== "" && !unit.home && !unit.out)
      .map((unit) => ({ ...unit, troops: unit.troops - fielded(battle, unit) }))
      .filter(({ troops }) => troops > 0);
    return units.length > 0 ? [{ group, units, troops: units.reduce((sum, { troops }) => sum + troops, 0) }] : [];
  });
}

/** The card press that rolls a company's loyalty after a calamity. */
const LOYALTY = "acks-extras-battle-loyalty";

/** The peoples as large as a horse and its rider (RR 435). */
const LARGE = new Set(["ogre"]);

/** Whether a body of troops counts by the size of a horse and its rider. */
export const countsLarge = (/** @type {{people?: string, mounted?: boolean}} */ { people = "", mounted = false }) => mounted || LARGE.has(people);

/** The most of this kind a unit may hold. */
const sizeFor = (/** @type {Troops} */ { type, people, mounted }, /** @type {Sizes} */ { men, large, huge }) => {
  if (type === "warElephant") return huge;
  return countsLarge({ people, mounted }) ? large : men;
};

/**
 * The units a company's troops make, rated for how many stand in each: a part of a company is worth its part of the rating (RR 463).
 * @param {Company} company
 * @param {Unit} fresh a unit of the army they join, all else blank
 * @param {Sizes} sizes
 * @returns {Unit[]}
 */
export function unitsFrom({ group, units }, fresh, sizes) {
  const { figures } = battleTables();
  const full = { men: figures.unitMen ?? null, large: figures.unitLarge ?? null, huge: figures.unitGigantic ?? null };
  return units.flatMap((body) => {
    const kind = TROOPS.find(({ id }) => id === body.type);
    const rating = ratingRows().find(({ id }) => id === body.type)?.[body.people] ?? null;
    const whole = sizeFor(body, full);
    return unitSizes(body.troops, sizeFor(body, sizes)).map((troops) => ({
      ...fresh,
      id: foundry.utils.randomID(),
      name: units.length === 1 ? group.name : `${body.name} (${group.name})`,
      kind: kind?.kind ?? (body.mounted ? "cavalry" : "infantry"),
      missile: kind?.missile === true,
      loose: kind?.loose === true,
      troops,
      br: rating === null || whole === null ? rating : Math.round((rating * troops * 100) / whole) / 100,
      morale: body.morale,
      wage: body.worth === null ? null : body.worth / body.troops,
      groupUuid: group.uuid,
      stackKey: body.stack,
    }));
  });
}

/** Whether a unit's losses are still to be written to the company it came from. */
export const owesLosses = (/** @type {Battle} */ { stage }, /** @type {Unit} */ unit) => stage === "done" && unit.groupUuid !== "" && !unit.written;

/**
 * Take a unit's losses off its company: the dead fall, those who fled or were taken leave, and the lightly wounded rest for the imported time, or until a hand calls them back (RR 470).
 * @param {Army} service
 * @param {Pick<Unit, "groupUuid" | "stackKey" | "troops" | "left">} unit
 * @param {Pick<import("./battle-logic.mjs").Toll, "back" | "deserted" | "prisoners" | "left">} toll
 * @param {{note: string, weeks: number | undefined}} told `weeks` is how long the wounded rest
 */
export async function writeUnit(service, unit, toll, { note, weeks }) {
  const group = /** @type {Group | null} */ (wholeDoc(unit.groupUuid));
  const here = group?.system.stackOf(unit.stackKey)?.size.current ?? 0;
  if (!group || here === 0) return null;
  // What a hand typed as fit after the battle outranks the toll.
  const lost = Math.min(here, Math.max(0, (unit.troops ?? 0) - (unit.left ?? toll.left)));
  const gone = Math.min(lost, toll.deserted + toll.prisoners);
  const hurt = Math.min(toll.back, here - lost);
  if (hurt > 0) {
    const resting = hurt === here ? unit.stackKey : await service.split(group, unit.stackKey, hurt);
    if (resting) await service.restTroops(group, resting, { until: weeks === undefined ? null : game.time.worldTime + weeks * secondsPerWeek(), note });
  }
  if (gone > 0) {
    const { service: from = {} } = group.system.stackOf(unit.stackKey) ?? {};
    await service.dropTroops(group, unit.stackKey, gone);
    // The dead count against their domain as every casualty does; those who fled or were taken are no casualties.
    if (automationOn("automateLevyFallen")) await /** @type {{lost: (service: object, count: number) => Promise<void>} | null} */ (services.get("domain-troops"))?.lost(from, gone);
  }
  if (lost > gone) await applyCasualties(group, unit.stackKey, lost - gone);
  return { group, name: group.name, dead: lost - gone, gone, hurt };
}

/**
 * Write what the battle cost each unit back to the company it came from, once.
 * @param {Place} place
 * @param {string} battleId
 * @param {(key: string, data?: Record<string, string>) => string} loc
 * @returns {Promise<boolean>} whether any unit still owed its losses
 */
export async function writeLosses(place, battleId, loc) {
  const service = army();
  const battle = place.system.battles.find(({ id }) => id === battleId);
  if (!service || !battle || (battle.loser !== "a" && battle.loser !== "b")) return false;
  const owed = battle.units.filter((unit) => owesLosses(battle, unit));
  if (owed.length === 0) return false;
  const ids = new Set(owed.map(({ id }) => id));
  // Marked first, so a second press takes nobody twice.
  await writeBattle(place, battleId, ({ units }) => ({ units: units.map((unit) => (ids.has(unit.id) ? { ...unit, written: true } : unit)) }));
  const { figures } = battleTables();
  /** @type {import("../lib/roll-card.mjs").RollCardRow[]} */
  const rows = [];
  /** @type {Map<Group, number>} */
  const calamities = new Map();
  for (const unit of owed) {
    const toll = tollOf(unit, unit.side !== battle.loser, figures);
    const told = await writeUnit(service, unit, toll, { note: titleOf(battle), weeks: figures.restWeeks });
    if (told) calamities.set(told.group, Math.max(calamities.get(told.group) ?? 0, calamitiesOf(toll, figures)));
    if (told && told.dead + told.gone + told.hurt > 0) rows.push({ name: told.name, detail: loc("lossesLine", { gone: String(told.gone), hurt: String(told.hurt) }), total: String(told.dead) });
  }
  // A company is one loyalty, so the worst its units suffered counts for it. None is rolled for one with nobody left.
  const shaken = [...calamities].filter(([group, count]) => count > 0 && group.system.stacks.some(({ size }) => size.current > 0));
  for (const [group, count] of shaken) await service.countCalamities(group, count, titleOf(battle));
  const buttons = shaken.map(([group, count]) => ({ action: LOYALTY, label: loc("loyalty", { name: group.name }), icon: "fa-solid fa-dice", data: { group: group.uuid, more: String(count > 1 ? 0 - (count - 1) * (figures.calamityMore ?? 0) : 0) } }));
  if (rows.length > 0) await postToJudges({ content: renderRollCard({ title: loc("lossesTitle"), subtitle: titleOf(battle), sections: [{ rows }], labels: { total: loc("lossesDead") }, lines: [...shaken.map(([group, count]) => loc("calamities", { name: group.name, n: String(count) })), "RR 429, 470"], buttons }) });
  return true;
}

/** Bind the press that rolls a company's loyalty, on the Judge's own cards. Called once. */
export function installBattleArmy() {
  Hooks.on("renderChatMessageHTML", unswitched((/** @type {unknown} */ _message, /** @type {unknown} */ html) => {
    const root = elementOf(/** @type {never} */ (html));
    if (!root || !game.user.isGM) return;
    bindCardButtons(root, {
      [`[data-action="${LOYALTY}"]`]: async (button, event) => {
        const { group: uuid = "", more = "0" } = button.dataset;
        const group = /** @type {Group | null} */ (docOf(uuid));
        if (group) await army()?.rollLoyalty(group, { more: Number(more), event });
      },
    }, { board: true, failed: "a company's loyalty could not be rolled" });
  }));
}
