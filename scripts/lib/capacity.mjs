/* global game, CONFIG */
/**
 * Capacity is one concept, answered once: how much can this document hold, how
 * much is it holding, and is that too much — for any document that can carry
 * (a character, a monster or mount, a container item).
 *
 * The canonical unit is SIXTHS of a stone — the books' minimum denomination
 * and core's own storage unit (`item.system.weight6`, `encumbrance.value6`).
 * Stone is the DISPLAY unit, derived by division.
 *
 * `null` capacity means unstated, and unstated never warns. `overCapacity` is
 * a STATE, not a gate: what an overloaded mount means is the caller's to
 * decide.
 */
import { LOAD6_KEY, MODULE_ID } from "./constants.mjs";
import { netNumericChange } from "./effect-scan.mjs";
import { heldNetAt } from "./patches/prepared-changes.mjs";
import { ACTOR_TYPE, carryOwner, originOf, storedCarry } from "./vocab.mjs";
import {
  STONE,
  capacityOf,
  encumbering6,
  sumWeight6,
  contentsWeight6,
} from "./item-model.mjs";
import { riderOf } from "./mount.mjs";
import { bodyCount } from "./group-logic.mjs";
import { expectTables, getDoc, hasDoc, inHand, optOrigin } from "./tables.mjs";
import { loadRule, loadStanding, speedUnder } from "./load-rule.mjs";
import { speedMath, subjectOf } from "./conditions.mjs";
import { positiveFigure, tenths } from "./util.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { isMonsterChassis } from "./actor-read.mjs";
import { ownSpeeds } from "./movement-scales.mjs";
import { vitalsOf } from "./vitals.mjs";

/** @typedef {import("./attachment.mjs").AttachActor & import("./effect-scan.mjs").ScanActor & {documentName: "Actor", type: string, isOwner: boolean, flags: object, system: unknown, items: Iterable<Item.Implementation> | null}} LoadActor an actor, as far as its load, its capacity and its speeds read it */
/** @typedef {{documentName: "Item", id: string | null, parent: object | null}} LoadItem a container item, as far as its load reads it */
/** @typedef {LoadActor | null | undefined} MaybeActor */
/** @typedef {LoadActor | LoadItem | null | undefined} MaybeDoc */
/** @typedef {{exploration: number | null, combat: number | null, running: number | null}} Bearing */

/** The registered document the weight of a man-sized body arrives in (RR p. 161). */
export const CAPACITY_DOC = "capacity";
/** Its table holding the body a rider or a passenger is assumed to weigh: `{stone}`. */
export const RIDER_BODY_TABLE = "riderBody";

/**
 * The seat's localization, null before Foundry has one.
 * @returns {typeof game.i18n | null}
 */
function seatI18n() {
  return typeof game === "undefined" ? null : game.i18n;
}

/**
 * The seat's user, null before Foundry has one.
 * @returns {typeof game.user | null}
 */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * A stored value as a record, the empty one for anything else.
 * @param {unknown} value
 * @returns {Record<string, unknown>}
 */
const recordOf = (value) => (isRecord(value) ? value : {});

/**
 * A finite number as itself, null for anything else.
 * @param {unknown} value
 * @returns {number | null}
 */
const finiteOrNull = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/**
 * The module's `extras` flag block of an actor, empty where it has none.
 * @param {MaybeActor} actor
 * @returns {Record<string, unknown>}
 */
const extrasOf = (actor) => recordOf(recordOf(recordOf(actor?.flags)[MODULE_ID])["extras"]);

/**
 * The `encumbrance` block of a character's system data, empty where it has none.
 * @param {{system: unknown}} actor
 * @returns {Record<string, unknown>}
 */
const encumbranceOf = (actor) => recordOf(recordOf(actor.system)["encumbrance"]);

/** Declare the capacity tables, so an import names them as missing until they land. */
export function declareCapacityTables() {
  expectTables(CAPACITY_DOC, [RIDER_BODY_TABLE]);
}

/**
 * A man-sized body's weight in stone read from the `capacity` table; null when none is imported. Reads the table, so it is for a caller with it in hand.
 * @returns {number | null}
 */
function tableStone() {
  if (!hasDoc(CAPACITY_DOC)) return null;
  return positiveFigure(recordOf(recordOf(getDoc(CAPACITY_DOC).tables)[RIDER_BODY_TABLE])["stone"]);
}

/**
 * The man-sized body's weight read from its table, with where it came from: what the figure keeper stores in the carry figure (`carry-figure.mjs`). Reads the table, so it is for a caller with it in hand.
 * @returns {{stone: number | null, origin: import("./vocab.mjs").FigureOrigin}}
 */
export function riderBodyTableFigure() {
  const stone = tableStone();
  return { stone, origin: optOrigin(CAPACITY_DOC, RIDER_BODY_TABLE, stone !== null) };
}

/**
 * A man-sized body's weight in sixths of a stone: what the holder's actor stores, or for no holder the `capacity` table where it is in hand (`inHand`, which starts no load); null when none is imported.
 * @param {unknown} [holder] the actor (or its item) whose stored figure it reads
 * @returns {number | null}
 */
export function riderBody6(holder = null) {
  const owner = carryOwner(holder);
  if (owner) {
    const stored = positiveFigure(storedCarry(owner, RIDER_BODY_TABLE)?.["stone"]);
    return stored === null ? null : stored * STONE;
  }
  const stone = inHand(CAPACITY_DOC, [RIDER_BODY_TABLE]) ? tableStone() : null;
  return stone === null ? null : stone * STONE;
}

/**
 * Where the man-sized body's weight came from: the Judge's edit, the imported page, or nothing.
 * @param {unknown} [holder] the actor (or its item) whose stored figure it reads
 * @returns {{state: "override"|"imported"|"missing", cite: string|null}}
 */
export function riderBodySource(holder = null) {
  const owner = carryOwner(holder);
  if (owner) return originOf(storedCarry(owner, RIDER_BODY_TABLE)?.["origin"]);
  if (!inHand(CAPACITY_DOC, [RIDER_BODY_TABLE])) return originOf(null);
  return optOrigin(CAPACITY_DOC, RIDER_BODY_TABLE, tableStone() !== null);
}

/**
 * The body weight a creature states for itself, in stone: a character's own
 * vitals (`vitals.stone`), a vehicle's own model (`bodyStone`), any other creature's stat block (`extras.mass.stone`,
 * one body's own mass whatever the stack holds). Null when blank or no weight
 * above nothing.
 * @param {MaybeActor} actor
 * @returns {number | null}
 */
export function statedBodyStone(actor) {
  if (actor?.type === ACTOR_TYPE.character) return vitalsOf(actor).stone;
  return positiveFigure(recordOf(actor?.system)["bodyStone"]) ?? positiveFigure(recordOf(extrasOf(actor)["mass"])["stone"]);
}

/**
 * Tooltip naming where the man-sized body's weight came from; empty for an actor who states their own.
 * @param {MaybeActor} actor
 * @returns {string}
 */
export function riderBodyTip(actor) {
  const i18n = seatI18n();
  if (!i18n || statedBodyStone(actor) !== null) return "";
  const { state, cite } = riderBodySource(actor);
  if (state === "override") return i18n.localize("ACKS-LIB.capacity.riderBody.judge");
  if (state === "imported" && cite) return i18n.format("ACKS-LIB.capacity.riderBody.page", { cite });
  return i18n.localize("ACKS-LIB.capacity.riderBody.none");
}

/**
 * One body's weight in sixths of a stone: the stated weight, else the imported man-sized body; null when neither.
 * @param {MaybeActor} actor
 * @returns {number | null}
 */
export function bodyWeight6(actor) {
  const own = statedBodyStone(actor);
  return own === null ? riderBody6(actor) : own * STONE;
}

/**
 * An item listed on the sheet that is not on the body: a spoil (a creature's
 * own parts, harvestable) and a thrown weapon lying where it landed until it
 * is recovered. Neither weighs on anyone.
 * @param {Partial<Pick<Item.Implementation, "getFlag">>} item a plain stand-in for an item may hold no `getFlag`
 * @returns {boolean}
 */
const isAbsent = (item) => Boolean(item.getFlag?.(MODULE_ID, "spoil")) || Boolean(item.getFlag?.(MODULE_ID, "thrownAway"));

/**
 * What is on the body: every item that has not left it.
 * @param {{items?: Iterable<Item.Implementation> | null}} actor
 * @returns {Item.Implementation[]}
 */
const present = (actor) => [...(actor.items ?? [])].filter((item) => !isAbsent(item));

/**
 * The "borne" reading: the kit a bearer answers for — no carrying overlay,
 * clothing free, nothing that has left the body. Coin is part of the kit and
 * weighs through the item model like the rest.
 * @param {MaybeActor} actor
 * @returns {number}
 */
export function borneWeight6(actor) {
  if (!isActor(actor)) return 0;
  return sumWeight6(present(actor), encumbering6);
}

/**
 * The "carried" reading: everything on the body at what it weighs, clothing
 * included.
 * @param {MaybeActor} actor
 * @returns {number}
 */
export function carriedWeight6(actor) {
  if (!isActor(actor)) return 0;
  return sumWeight6(present(actor));
}

/**
 * What this actor costs the thing carrying them: their body plus their kit,
 * unmitigated, per living body of a stack (`riderBody6`, RR p. 161). Null
 * where the body's weight is not known.
 * @param {MaybeActor} actor
 * @returns {number|null}
 */
export function borneBy6(actor) {
  const body6 = bodyWeight6(actor);
  return body6 === null ? null : body6 * (actor ? bodyCount(actor) : 0) + borneWeight6(actor);
}

/**
 * Whether a document is an actor, by its `documentName`.
 * @param {MaybeDoc} doc
 * @returns {doc is LoadActor}
 */
const isActor = (doc) => doc?.documentName === "Actor";

/**
 * Whether a document is an item, by its `documentName`.
 * @param {MaybeDoc} doc
 * @returns {doc is LoadItem}
 */
const isItem = (doc) => doc?.documentName === "Item";

/**
 * A monster's stated load, `{capacity, normal}` as the stat block holds them, empty where none is stated.
 * @param {MaybeActor} actor
 * @returns {Record<string, unknown>}
 */
const monsterLoadSpec = (actor) => recordOf(extrasOf(actor)["load"]);

/**
 * A monster's own carried weight: items and coin (core computes neither for
 * monsters, so both are summed here — clothing weighs nothing carried).
 * Spoils are the monster's own harvestable parts, not cargo.
 * @param {MaybeActor} actor
 * @returns {number}
 */
const monsterCarried6 = (actor) => borneWeight6(actor);

/**
 * What the document can hold, in sixths of a stone; null when unstated.
 * @param {MaybeDoc} doc
 * @returns {number | null}
 */
export function capacity6(doc) {
  if (isItem(doc)) {
    const cap = capacityOf(doc);
    return cap === null ? null : cap * STONE;
  }
  if (!isActor(doc)) return null;
  if (doc.type === ACTOR_TYPE.character) {
    const max = Number(encumbranceOf(doc)["max"]);
    return Number.isFinite(max) ? max * STONE : null;
  }
  // Monster chassis covers mounts, animals and whatever a wagon is played by.
  const load = monsterLoadSpec(doc);
  const stated = finiteOrNull(load["capacity"]);
  if (stated !== null) return stated * STONE;
  // Without a stated maximum, the imported multiple of the normal load (MM p. 13); none imported, none stated.
  const { maxMultiple } = loadRule(doc);
  const normal = finiteOrNull(load["normal"]);
  if (maxMultiple !== null && normal !== null) return normal * maxMultiple * STONE;
  return null;
}

/**
 * The load the character's own Active Effects add, in sixths of a stone: the net
 * of every enabled change on `system.encumbrance.value6` (a recorded wound's
 * load writes one). Core rebuilds `system.encumbrance` after effects apply and
 * drops the figure an effect put there, so the encumbrance wrapper
 * (`encumbranceDelta6`) adds this back onto core's sum, and `load6` adds it to
 * the kit a seat that holds no derived figure weighs. The shield's weight
 * correction is one such change, stored on the managed loadout effect.
 * @param {LoadActor} actor
 * @returns {number}
 */
export function effectLoad6(actor) {
  // A change a provider holds for an effect (the equipment loadout's, between an item write and its sync) stands in place of that effect's stored one.
  const { replaced, net } = heldNetAt(actor, LOAD6_KEY);
  return netNumericChange(actor, LOAD6_KEY, 0, { admit: (effect) => !replaced.has(effect) }) + net;
}

/**
 * What the document is holding, in sixths of a stone; null for a mount whose rider's body weight is unknown.
 * The one reader of a character's load: core derives `encumbrance.value6` for
 * the character's owner and a GM alone, so a seat that holds no figure reads the
 * kit the character bears (`borneWeight6`) plus the load its effects add
 * (`effectLoad6`), and agrees with the others.
 * @param {MaybeDoc} doc
 * @returns {number|null}
 */
export function load6(doc) {
  if (isItem(doc)) {
    return doc.parent ? Number(contentsWeight6(doc.parent, doc.id)) : 0;
  }
  if (!isActor(doc)) return 0;
  if (doc.type === ACTOR_TYPE.character) {
    const bears = () => Math.max(0, borneWeight6(doc) + effectLoad6(doc));
    // A seat core derives nothing for weighs what the character bears; a figure
    // found on the document there is not core's reading for this seat.
    if (seatLacksDerived(doc)) return bears();
    const encumbrance = encumbranceOf(doc);
    const v6 = Number(encumbrance["value6"]);
    if (Number.isFinite(v6)) return v6;
    const v = Number(encumbrance["value"]);
    return Number.isFinite(v) ? v * STONE : bears();
  }
  let sum = monsterCarried6(doc);
  // The rider's borne weight, never their encumbrance (see borneWeight6).
  const rider = riderOf(doc);
  if (rider) {
    const borne = borneBy6(rider);
    if (borne === null) return null;
    sum += borne;
  }
  return sum;
}

/** @typedef {{name: string, stone: number | null, tip: string}} RiderLine a rider's body and kit in stone, null where the body's weight is unknown */
/** @typedef {{stone: number | null, normal: number | null, max: number | null, maxMultiple: number | null, pct: number | null, normalPct: number | null, state: string, speedFactor: number | null, rider: RiderLine | null}} CreatureLoad a creature's load as its sheet reads it */

/**
 * The rider's line: name, body and gear in stone (null where unknown) and a
 * provenance tooltip. It is body weight plus kit, not the rider's own encumbrance.
 * @param {LoadActor & {name: string}} rider
 * @returns {RiderLine}
 */
function riderLine(rider) {
  const borne = borneBy6(rider);
  return { name: rider.name, stone: borne === null ? null : tenths(borne / STONE), tip: riderBodyTip(rider) };
}

/**
 * What a creature carries against its own normal load and maximum, as figures:
 * the load in stone (a mounted rider at body weight plus kit; null where that
 * weight is unknown), the creature's own normal load and maximum, the bar's
 * fill and tick, where the load stands, and the speed share it leaves. The
 * multiple and the speed share are the load rule the actor stores for its type, null where it
 * stores none, and the bar then fills against the larger of the load and the
 * normal load. An unstated normal load leaves the standing unknown.
 * @param {LoadActor} actor
 * @returns {CreatureLoad}
 */
export function creatureLoad(actor) {
  const stone = loadStone(actor);
  const rider = riderOf(actor);
  const normal = finiteOrNull(monsterLoadSpec(actor)["normal"]);
  const max = capacityStone(actor);
  const { maxMultiple, steps } = loadRule(actor);
  let state = "unknown";
  let speedFactor = null;
  let pct = null;
  let normalPct = null;
  if (normal !== null && stone !== null) {
    const standing = loadStanding({ stone, normal, max, maxMultiple });
    state = standing.state;
    pct = Math.min(100, Math.max(0, (stone / standing.denom) * 100));
    normalPct = Math.min(100, (normal / standing.denom) * 100);
    if (state === "unencumbered") speedFactor = 1;
    else if (state === "overloaded") speedFactor = 0;
    else speedFactor = speedUnder(stone, normal, steps);
  }
  return { stone: stone === null ? null : tenths(stone), normal, max, maxMultiple, pct, normalPct, state, speedFactor, rider: rider ? riderLine(rider) : null };
}

/**
 * Is it holding more than it can? Unstated capacity and an unknown load never warn.
 * @param {MaybeDoc} doc
 * @returns {boolean}
 */
export function overCapacity(doc) {
  const cap = capacity6(doc);
  const load = load6(doc);
  return cap !== null && load !== null && load > cap;
}

/**
 * The document's capacity in stone, for display; null when none is stated.
 * @param {MaybeDoc} doc
 * @returns {number | null}
 */
export const capacityStone = (doc) => {
  const cap = capacity6(doc);
  return cap === null ? null : cap / STONE;
};
/**
 * What the document is holding, in stone, for display; null where `load6` is.
 * @param {MaybeDoc} doc
 * @returns {number | null}
 */
export const loadStone = (doc) => {
  const load = load6(doc);
  return load === null ? null : load / STONE;
};

/** @typedef {{system: {encumbrance: {value: number, max: number}, movement: {mod: number, base: number}, movementacks: Record<string, unknown>}}} MovementStub */

/**
 * `CONFIG` as far as the movement calculation's lookup reads it, undefined before Foundry has one.
 * @returns {{Actor?: {documentClass?: {prototype?: unknown}}} | undefined}
 */
function configView() {
  return typeof CONFIG === "undefined" ? undefined : CONFIG;
}

/**
 * Core's movement calculation, which fills a stand-in's `movementacks`; null where the system's actor class has none.
 * @returns {((this: MovementStub) => void) | null}
 */
function systemMovement() {
  const prototype = configView()?.Actor?.documentClass?.prototype;
  const calculate = isRecord(prototype) ? prototype["_calculateMovement"] : null;
  return typeof calculate === "function" ? /** @type {(this: MovementStub) => void} */ (calculate) : null;
}

/**
 * The speeds that the system's own movement calculation gives a character
 * bearing `stone` against a maximum of `max`, with `mod` as the character's
 * movement modifier: exploration per turn, combat and running per round. Null
 * when the system's actor class has no such calculation or it throws. A figure
 * for a bearing the actor's own document does not hold: a seat core derived
 * nothing for, a carrier's load with a casualty's share added, or a swimmer
 * lifting a body.
 *
 * Core's `_calculateMovement` runs on a stub shaped as it reads, so the
 * system's tiers and bands stay the system's: nothing here states one. The
 * stub carries no `statuses`, which is the condition wrapper's own test for
 * "nothing to apply" — a condition on the real actor must not slow a bearing
 * that is hypothetical.
 *
 * @param {object} o
 * @param {number} o.stone the encumbrance, in stone
 * @param {number} o.max the maximum encumbrance, in stone
 * @param {unknown} [o.mod] the movement modifier added to the tier, as stored: blank or off type is none
 * @returns {Bearing | null}
 *   `running` is core's charge and run speed
 */
export function movementBearing({ stone, max, mod = 0 }) {
  const calculate = systemMovement();
  if (calculate === null) return null;
  /** @type {MovementStub} */
  const stub = {
    system: {
      encumbrance: { value: stone, max },
      movement: { mod: Number(mod) || 0, base: 0 },
      movementacks: {},
    },
  };
  try {
    calculate.call(stub);
  } catch (error) {
    console.warn(`${MODULE_ID} | the system's movement calculation could not run on a stand-in actor`, error);
    return null;
  }
  const speeds = stub.system.movementacks;
  return { exploration: finiteOrNull(speeds["exploration"]), combat: finiteOrNull(speeds["combat"]), running: finiteOrNull(speeds["chargerun"]) };
}

/**
 * The combat speed in feet per round that the system's own movement
 * calculation gives a pace of `speed` feet per turn; null where it gives none.
 * The calculation takes a bearing and not a pace, so the stand-in is given the
 * movement modifier that lands its base speed on `speed`: the unmodified base
 * is read from the same calculation first, so no tier is stated here.
 *
 * @param {number | null} speed the exploration pace in feet per turn
 * @returns {number|null}
 */
export function combatSpeedAtPace(speed) {
  const pace = Number(speed);
  if (!Number.isFinite(pace) || pace < 0) return null;
  const base = movementBearing({ stone: 0, max: 1 })?.exploration ?? null;
  if (base === null) return null;
  return movementBearing({ stone: 0, max: 1, mod: pace - base })?.combat ?? null;
}

/**
 * The exploration speed in feet per turn of a bearing (`movementBearing`), or
 * null where the system gives none.
 *
 * @param {{stone: number, max: number, mod?: unknown}} bearing
 * @returns {number|null}
 */
export function explorationSpeedBearing(bearing) {
  return movementBearing(bearing)?.exploration ?? null;
}

/**
 * Whether core derived no figures for this character on this seat: it computes
 * the load and the speeds that follow from it for the character's owner and a
 * GM alone, so on any other seat they stay at the schema's zero.
 * @param {{type?: string, isOwner?: boolean} | null | undefined} actor a plain stand-in for an actor may state no `isOwner`
 * @returns {boolean}
 */
export const seatLacksDerived = (actor) => actor?.type === ACTOR_TYPE.character && actor.isOwner === false && !seatUser()?.isGM;

/**
 * A character's speeds, read one way on every seat: exploration in feet per
 * turn, combat and run in feet per round, each null where nothing answers. Where
 * core derived none for this seat and the character's speed follows its load
 * (`movementAuto`), they are the system's own calculation for the load the
 * character bears (`load6`), cut by the character's conditions as core's
 * wrapper cuts them on the seat that computes; else the figures core holds on
 * the actor (`movementacks`, then `movement`).
 * @param {MaybeActor} actor
 * @returns {{exploration: number|null, combat: number|null, run: number|null}}
 */
export function characterSpeeds(actor) {
  const system = recordOf(actor?.system);
  const own = recordOf(system["movementacks"]);
  const core = recordOf(system["movement"]);
  const bearing = unseenBearing(actor, system, core["mod"]);
  return {
    exploration: bearing?.exploration ?? finiteOrNull(own["exploration"]) ?? finiteOrNull(core["base"]),
    combat: bearing?.combat ?? finiteOrNull(own["combat"]) ?? positiveFigure(core["encounter"]),
    run: bearing?.running ?? finiteOrNull(own["chargerun"]) ?? positiveFigure(core["base"]),
  };
}

/**
 * Anybody's speeds: a creature on the monster chassis moves at its own
 * (`ownSpeeds`), anyone else at what every seat reads (`characterSpeeds`).
 * @param {MaybeActor} actor
 * @returns {{exploration: number|null, combat: number|null, run: number|null}}
 */
export const speedsOf = (actor) => (isMonsterChassis(actor) ? ownSpeeds(/** @type {Parameters<typeof ownSpeeds>[0]} */ (/** @type {unknown} */ (actor))) : characterSpeeds(actor));

/**
 * The speeds the system's calculation gives the load a character bears, cut by
 * the character's conditions, for a seat core derived nothing for; null on any
 * other seat, for a character whose speed does not follow its load, or where the
 * system answers none.
 * @param {MaybeActor} actor
 * @param {Record<string, unknown>} system the actor's system data
 * @param {unknown} mod the character's stored movement modifier
 * @returns {Bearing | null}
 */
function unseenBearing(actor, system, mod) {
  if (!actor || !seatLacksDerived(actor) || !recordOf(system["config"])["movementAuto"]) return null;
  const max = capacityStone(actor);
  const calculated = max === null ? null : movementBearing({ stone: Math.round((load6(actor) ?? 0) / STONE), max, mod });
  if (!calculated) return null;
  const { factor } = speedMath(subjectOf(actor));
  /**
   * @param {number | null} v
   * @returns {number | null}
   */
  const keep = (v) => (v === null || factor >= 1 ? v : Math.floor(v * factor * 10) / 10);
  return { exploration: keep(calculated.exploration), combat: keep(calculated.combat), running: keep(calculated.running) };
}
