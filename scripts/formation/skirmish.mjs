// @ts-check
/**
 * What a skirmish stands on (SKS 2-8): the two sides of a fight, who commands
 * each, how far their voice carries and what the orders of a turn cost. All of
 * it is read off the fight's own item; the map is `skirmish-ground.mjs`, the
 * attack `skirmish-attack.mjs`, and the arithmetic `skirmish-logic.mjs`.
 */
import { getRetainMax } from "../henchmen/acks-adapter.mjs";
import { abilityMod, classLevel, hitDiceOrLevel } from "../lib/actor-read.mjs";
import { inHand, optTable } from "../lib/tables.mjs";
import { proficiencyRows } from "../lib/typed-modifiers.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { docOf } from "../lib/util.mjs";
import { writeFight } from "./fight.mjs";
import { formationSets } from "./rules.mjs";
import { breaksAt, countOf, heroicBonus, irregular, monsterLeadership, monsterStrategy, officerHeld, orderCost, read, reachOf, scaleFor } from "./skirmish-logic.mjs";

/** @typedef {import("./fight.mjs").FightItem} FightItem */
/** @typedef {import("./fight.mjs").FightSystem} FightSystem */
/** @typedef {import("./fight-logic.mjs").Platoon} Platoon */
/** @typedef {import("./skirmish-logic.mjs").Tables} Tables */
/** @typedef {"ours" | "theirs"} SideKey */
/** @typedef {{worked: number | null, value: number | null, typed: boolean}} Figure */
/** @typedef {{uuid: string, type: string, name: string, img: string | null, isOwner: boolean, system: {details?: {morale?: number | null}}}} Person */

export const skirmishSet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["skirmish"]);

/** The sides, the expedition's first. */
export const SIDES = Object.freeze(/** @type {const} */ (["ours", "theirs"]));
/** Where a fight keeps each side's platoons. */
export const PLATOONS = Object.freeze(/** @type {const} */ ({ ours: "units", theirs: "bands" }));
export const otherSide = (/** @type {SideKey} */ side) => (side === "ours" ? "theirs" : "ours");

/**
 * The article's tables, empty where none are read.
 * @returns {Tables}
 */
export function skirmishTables() {
  const rows = (/** @type {string} */ id) => /** @type {{rows?: unknown[]} | null} */ (optTable("skirmish", id))?.rows ?? [];
  return /** @type {Tables} */ (/** @type {unknown} */ ({ formations: rows("formations"), sizes: rows("sizes"), figures: optTable("skirmish", "figures") ?? {} }));
}

/** @type {Promise<unknown> | undefined} */
let reading;

/** Load what a skirmish reads, once on this seat, and call back when it is in hand. A seat that joins one begun has loaded nothing. */
export function onceRead(/** @type {() => unknown} */ then) {
  if (reading) return;
  reading = skirmishSet.load().then(then).catch(console.error);
}

/** The figures of battles and their officers (RR 435-463). */
const battleFigures = () => /** @type {import("./skirmish-logic.mjs").Figures} */ (optTable("battles", "figures") ?? {});
/** From how many units on a side a battle is fought (RR 463). */
const battleFrom = () => read(battleFigures(), "unitsLeast");

export const personOf = (/** @type {string} */ uuid) => /** @type {Person | null} */ (/** @type {unknown} */ (uuid ? docOf(uuid) : null));

/* ------------------------- its officers ------------------------- */

const STRATEGY = Object.freeze({ token: "military-strategy", pattern: /^military strategy/iu });

/**
 * A commander's strategic ability (RR 435): the better of the bonuses of wit and will, less the worse of their penalties, and what Military Strategy adds. A creature's comes of its Hit Dice.
 * @param {Person | null} actor
 */
export function strategicOf(actor) {
  if (!actor) return null;
  const { strategic } = officerHeld(battleFigures());
  if (actor.type !== ACTOR_TYPE.character) return strategic(monsterStrategy(battleFigures(), hitDiceOrLevel(/** @type {never} */ (actor))));
  const mods = ["int", "wis"].map((key) => {
    /** @type {unknown} */
    const mod = abilityMod(/** @type {never} */ (actor), /** @type {never} */ (key));
    return typeof mod === "number" ? mod : 0;
  });
  const ranks = /** @type {{rank?: number, rows?: unknown[]} | null} */ (/** @type {unknown} */ (proficiencyRows(/** @type {never} */ (actor), STRATEGY)));
  return strategic(Math.max(0, ...mods) + Math.min(0, ...mods) + (ranks ? Number(ranks.rank) || 1 : 0));
}

/** A commander's leadership ability: how many henchmen they may have, or what a creature's Hit Dice give it; null until its table is loaded. */
function leadershipOf(/** @type {Person | null} */ actor) {
  if (!actor) return null;
  const { leadership } = officerHeld(battleFigures());
  if (actor.type !== ACTOR_TYPE.character) return leadership(monsterLeadership(battleFigures(), hitDiceOrLevel(/** @type {never} */ (actor))));
  /** @type {unknown} */
  const most = inHand("wages") ? getRetainMax(/** @type {never} */ (actor)) : null;
  return leadership(/** @type {number | null} */ (most));
}

const over = (/** @type {number | null} */ worked, /** @type {number | null} */ typed) => ({ worked, value: typed ?? worked, typed: typed !== null });

/** Whether a row of a fight is one hero or beast and no platoon. */
export const alone = (/** @type {Platoon} */ { groupUuid, whole, men }) => !groupUuid && (whole ?? men ?? 1) <= 1;

/**
 * One side as it stands: its commander's figures, what they have left to spend, and its platoons.
 * @param {FightSystem} system
 * @param {SideKey} side
 */
export function sideNow(system, side) {
  const { figures } = skirmishTables();
  const said = system.skirmish[side];
  const commander = personOf(said.commander);
  const points = over(leadershipOf(commander), said.points);
  const all = system[PLATOONS[side]];
  return {
    side, commander, points, reach: over(reachOf(figures, points.value), said.reach), strategic: over(strategicOf(commander), said.strategic),
    spent: said.spent, left: points.value === null ? null : Math.max(0, points.value - said.spent), against: said.against,
    platoons: all.filter((unit) => !alone(unit)), singles: all.filter(alone),
  };
}

/** The people a side's platoons have with them, each once. */
export const attachedTo = (/** @type {Platoon[]} */ platoons) => [...new Set(platoons.flatMap(({ lieutenant, heroes }) => [lieutenant, ...heroes]).filter(Boolean))];

/**
 * How many each side counts for, and the scale that picks.
 * @param {FightSystem} system
 * @param {readonly {uuid: string}[]} heroes the expedition's own people who go
 */
export function scaleNow(system, heroes) {
  const { sizes, figures } = skirmishTables();
  const [ours, theirs] = SIDES.map((side) => {
    const { platoons, singles } = sideNow(system, side);
    const people = new Set([...(side === "ours" ? heroes.map(({ uuid }) => uuid) : []), system.skirmish[side].commander, ...attachedTo(platoons)].filter(Boolean));
    return { platoons: platoons.length, counted: countOf(platoons, people.size + singles.filter(({ uuid }) => !people.has(uuid)).length, sizes) };
  });
  const sides = { ours: ours ?? { platoons: 0, counted: 0 }, theirs: theirs ?? { platoons: 0, counted: 0 } };
  const counted = sides.ours.counted + sides.theirs.counted;
  const from = read(figures, "combatants");
  const worked = scaleFor({ counted, platoons: [sides.ours.platoons, sides.theirs.platoons], from, battleFrom: battleFrom() });
  return { ...sides, counted, from, battleFrom: battleFrom(), worked, scale: system.skirmish.scale || worked };
}

/* ------------------------- its platoons ------------------------- */

/** The platoon of an id, and the side it is on. */
export function platoonOf(/** @type {FightSystem} */ system, /** @type {string} */ id) {
  for (const side of SIDES) {
    const unit = system[PLATOONS[side]].find((one) => one.id === id);
    if (unit) return { side, unit };
  }
  return null;
}

/**
 * Change some of a fight's platoons, each by its id.
 * @param {FightItem} item
 * @param {Record<string, Partial<Platoon>>} changes
 * @param {(now: FightSystem) => FightSystem["skirmish"]} [skirmish]
 */
export const writePlatoons = (item, changes, skirmish) => writeFight(item, (now) => ({
  ...Object.fromEntries(SIDES.map((side) => [PLATOONS[side], now[PLATOONS[side]].map((unit) => ({ ...unit, ...changes[unit.id] }))])),
  ...(skirmish ? { skirmish: skirmish(now) } : {}),
}));

/**
 * What an order to a platoon costs, and why.
 * @param {Platoon} unit
 * @param {{far: boolean, casting: boolean}} how `far` is out of the commander's reach
 */
export const costOf = (unit, { far, casting }) => orderCost(skirmishTables().figures, { irregular: irregular(unit.formation), far, disordered: unit.states.includes("disordered"), casting, lieutenant: unit.lieutenant !== "" });

/** How many a platoon may lose before it is shaken. */
export const breaksOf = (/** @type {Platoon} */ { size, men }) => breaksAt(skirmishTables(), { size, start: men ?? 0 });

/**
 * What a skirmish does to somebody's initiative (SKS 3): a commander's strategic ability in place of their own quickness, a free hero's seasoning beside it. A commander who casts has the lesser of the two.
 * @param {FightItem} item
 * @param {Actor.Stored} actor
 * @param {boolean} casting
 */
export function initiativeShift({ system }, actor, casting) {
  const own = Number(/** @type {{initiative?: {mod?: unknown, value?: unknown}}} */ (/** @type {unknown} */ (actor.system)).initiative?.value) || 0;
  const seasoned = heroicBonus(skirmishTables().figures, actor.type === ACTOR_TYPE.character ? classLevel(actor) : hitDiceOrLevel(actor));
  const side = SIDES.find((key) => system.skirmish[key].commander === actor.uuid);
  if (!side) return { key: "heroic", shift: seasoned };
  const { value } = sideNow(system, side).strategic;
  if (value === null) return { key: "heroic", shift: seasoned };
  return { key: "strategic", shift: (casting ? Math.min(value, own + seasoned) : value) - own };
}

/** @typedef {{fight: string, platoon: string, role: "standard" | "body" | "with" | "free", made: boolean, at?: number}} Mark what a token of a skirmish is; `at` a body's place in the ranks, the front first */
