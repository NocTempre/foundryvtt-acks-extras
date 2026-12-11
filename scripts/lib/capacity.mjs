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
import { ACTOR_TYPE } from "./vocab.mjs";
import {
  STONE,
  capacityOf,
  encumbering6,
  sumWeight6,
  contentsWeight6,
} from "./item-model.mjs";
import { riderOf } from "./mount.mjs";
import { bodyCount } from "./group-logic.mjs";
import { expectTables, getDoc, hasDoc, optOrigin } from "./tables.mjs";
import { loadRule } from "./load-rule.mjs";
import { speedMath, subjectOf } from "./conditions.mjs";
import { speedValuesOf } from "./condition-speed.mjs";
import { positiveFigure } from "./util.mjs";
import { vitalsOf } from "./vitals.mjs";

/** The registered document the weight of a man-sized body arrives in (RR p. 161). */
export const CAPACITY_DOC = "capacity";
/** Its table holding the body a rider or a passenger is assumed to weigh: `{stone}`. */
export const RIDER_BODY_TABLE = "riderBody";

/** Declare the capacity tables, so an import names them as missing until they land. */
export function declareCapacityTables() {
  expectTables(CAPACITY_DOC, [RIDER_BODY_TABLE]);
}

/** A man-sized body's weight in sixths of a stone from the `capacity` table; null when none is imported. */
export function riderBody6() {
  if (!hasDoc(CAPACITY_DOC)) return null;
  const raw = getDoc(CAPACITY_DOC)?.tables?.[RIDER_BODY_TABLE]?.stone;
  const n = Number(raw);
  return raw != null && raw !== "" && Number.isFinite(n) && n > 0 ? n * STONE : null;
}

/**
 * Where the man-sized body's weight came from: the Judge's edit, the imported page, or nothing.
 * @returns {{state: "override"|"imported"|"missing", cite: string|null}}
 */
export function riderBodySource() {
  return optOrigin(CAPACITY_DOC, RIDER_BODY_TABLE, riderBody6() !== null);
}

/**
 * The body weight a creature states for itself, in stone: a character's own
 * vitals (`vitals.stone`), any other creature's stat block (`extras.mass.stone`,
 * one body's own mass whatever the stack holds). Null when blank or no weight
 * above nothing.
 */
export function statedBodyStone(actor) {
  if (actor?.type === ACTOR_TYPE.character) return vitalsOf(actor).stone;
  const stated = actor?.flags?.[MODULE_ID]?.extras?.mass?.stone;
  const body = stated == null || stated === "" ? NaN : Number(stated);
  return Number.isFinite(body) && body > 0 ? body : null;
}

/** Tooltip naming where the man-sized body's weight came from; empty for an actor who states their own. */
export function riderBodyTip(actor) {
  const i18n = globalThis.game?.i18n;
  if (!i18n || statedBodyStone(actor) !== null) return "";
  const { state, cite } = riderBodySource();
  if (state === "override") return i18n.localize("ACKS-LIB.capacity.riderBody.judge");
  if (state === "imported" && cite) return i18n.format("ACKS-LIB.capacity.riderBody.page", { cite });
  return i18n.localize("ACKS-LIB.capacity.riderBody.none");
}

/** One body's weight in sixths of a stone: the stated weight, else the imported man-sized body; null when neither. */
export function bodyWeight6(actor) {
  const own = statedBodyStone(actor);
  return own === null ? riderBody6() : own * STONE;
}

/**
 * An item listed on the sheet that is not on the body: a spoil (a creature's
 * own parts, harvestable) and a thrown weapon lying where it landed until it
 * is recovered. Neither weighs on anyone.
 */
const isAbsent = (item) => !!item.getFlag?.(MODULE_ID, "spoil") || !!item.getFlag?.(MODULE_ID, "thrownAway");

/** What is on the body: every item that has not left it. */
const present = (actor) => [...(actor.items ?? [])].filter((item) => !isAbsent(item));

/**
 * The "borne" reading: the kit a bearer answers for — no carrying overlay,
 * clothing free, nothing that has left the body. Coin is part of the kit and
 * weighs through the item model like the rest.
 */
export function borneWeight6(actor) {
  if (!isActor(actor)) return 0;
  return sumWeight6(present(actor), encumbering6);
}

/**
 * The "carried" reading: everything on the body at what it weighs, clothing
 * included.
 */
export function carriedWeight6(actor) {
  if (!isActor(actor)) return 0;
  return sumWeight6(present(actor));
}

/**
 * What this actor costs the thing carrying them: their body plus their kit,
 * unmitigated, per living body of a stack (`riderBody6`, RR p. 161). Null
 * where the body's weight is not known.
 * @returns {number|null}
 */
export function borneBy6(actor) {
  const body6 = bodyWeight6(actor);
  return body6 === null ? null : body6 * bodyCount(actor) + borneWeight6(actor);
}

const isActor = (doc) => doc?.documentName === "Actor";
const isItem = (doc) => doc?.documentName === "Item";

const monsterLoadSpec = (actor) => actor?.flags?.[MODULE_ID]?.extras?.load ?? null;

/** A monster's own carried weight: items and coin (core computes neither for
 * monsters, so both are summed here — clothing weighs nothing carried).
 * Spoils are the monster's own harvestable parts, not cargo. */
const monsterCarried6 = (actor) => borneWeight6(actor);

/**
 * What the document can hold, in sixths of a stone; null when unstated.
 */
export function capacity6(doc) {
  if (isItem(doc)) {
    const cap = capacityOf(doc);
    return cap === null ? null : cap * STONE;
  }
  if (!isActor(doc)) return null;
  if (doc.type === ACTOR_TYPE.character) {
    const max = Number(doc.system?.encumbrance?.max);
    return Number.isFinite(max) ? max * STONE : null;
  }
  // Monster chassis covers mounts, animals and whatever a wagon is played by.
  const load = monsterLoadSpec(doc);
  if (Number.isFinite(load?.capacity)) return Number(load.capacity) * STONE;
  // Without a stated maximum, the imported multiple of the normal load (MM p. 13); none imported, none stated.
  const { maxMultiple } = loadRule();
  if (maxMultiple !== null && Number.isFinite(load?.normal)) return Number(load.normal) * maxMultiple * STONE;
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
 * @returns {number|null}
 */
export function load6(doc) {
  if (isItem(doc)) {
    return doc.parent ? contentsWeight6(doc.parent, doc.id) : 0;
  }
  if (!isActor(doc)) return 0;
  if (doc.type === ACTOR_TYPE.character) {
    const bears = () => Math.max(0, borneWeight6(doc) + effectLoad6(doc));
    // A seat core derives nothing for weighs what the character bears; a figure
    // found on the document there is not core's reading for this seat.
    if (seatLacksDerived(doc)) return bears();
    const v6 = Number(doc.system?.encumbrance?.value6);
    if (Number.isFinite(v6)) return v6;
    const v = Number(doc.system?.encumbrance?.value);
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

/** Is it holding more than it can? Unstated capacity and an unknown load never warn. */
export function overCapacity(doc) {
  const cap = capacity6(doc);
  const load = load6(doc);
  return cap !== null && load !== null && load > cap;
}

/** The document's capacity in stone, for display; null when none is stated. */
export const capacityStone = (doc) => {
  const cap = capacity6(doc);
  return cap === null ? null : cap / STONE;
};
/** What the document is holding, in stone, for display; null where `load6` is. */
export const loadStone = (doc) => {
  const load = load6(doc);
  return load === null ? null : load / STONE;
};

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
 * @param {number} [o.mod] the movement modifier added to the tier
 * @returns {{exploration: number|null, combat: number|null, running: number|null}|null}
 *   `running` is core's charge and run speed
 */
export function movementBearing({ stone, max, mod = 0 }) {
  const calculate = globalThis.CONFIG?.Actor?.documentClass?.prototype?._calculateMovement;
  if (typeof calculate !== "function") return null;
  const stub = {
    system: {
      encumbrance: { value: Number(stone), max: Number(max) },
      movement: { mod: Number(mod) || 0, base: 0 },
      movementacks: {},
    },
  };
  try {
    calculate.call(stub);
  } catch (err) {
    console.warn(`${MODULE_ID} | the system's movement calculation could not run on a stand-in actor`, err);
    return null;
  }
  const speeds = stub.system.movementacks;
  const read = (n) => (Number.isFinite(n) ? n : null);
  return { exploration: read(speeds.exploration), combat: read(speeds.combat), running: read(speeds.chargerun) };
}

/**
 * The combat speed in feet per round that the system's own movement
 * calculation gives a pace of `speed` feet per turn; null where it gives none.
 * The calculation takes a bearing and not a pace, so the stand-in is given the
 * movement modifier that lands its base speed on `speed`: the unmodified base
 * is read from the same calculation first, so no tier is stated here.
 *
 * @param {number} speed the exploration pace in feet per turn
 * @returns {number|null}
 */
export function combatSpeedAtPace(speed) {
  const pace = Number(speed);
  if (!Number.isFinite(pace) || pace < 0) return null;
  const base = movementBearing({ stone: 0, max: 1 })?.exploration;
  if (!Number.isFinite(base)) return null;
  return movementBearing({ stone: 0, max: 1, mod: pace - base })?.combat ?? null;
}

/**
 * The exploration speed in feet per turn of a bearing (`movementBearing`), or
 * null where the system gives none.
 *
 * @param {{stone: number, max: number, mod?: number}} bearing
 * @returns {number|null}
 */
export function explorationSpeedBearing(bearing) {
  return movementBearing(bearing)?.exploration ?? null;
}

/**
 * Whether core derived no figures for this character on this seat: it computes
 * the load and the speeds that follow from it for the character's owner and a
 * GM alone, so on any other seat they stay at the schema's zero.
 */
export const seatLacksDerived = (actor) => actor?.type === ACTOR_TYPE.character && actor.isOwner === false && !globalThis.game?.user?.isGM;

/**
 * A character's speeds, read one way on every seat: exploration in feet per
 * turn, combat and run in feet per round, each null where nothing answers. Where
 * core derived none for this seat and the character's speed follows its load
 * (`movementAuto`), they are the system's own calculation for the load the
 * character bears (`load6`), cut by the character's conditions as core's
 * wrapper cuts them on the seat that computes; else the figures core holds on
 * the actor (`movementacks`, then `movement`).
 * @returns {{exploration: number|null, combat: number|null, run: number|null}}
 */
export function characterSpeeds(actor) {
  const own = actor?.system?.movementacks ?? {};
  const core = actor?.system?.movement ?? {};
  let bearing = null;
  if (seatLacksDerived(actor) && actor.system?.config?.movementAuto) {
    const max = capacityStone(actor);
    const calculated = max == null ? null : movementBearing({ stone: Math.round(load6(actor) / STONE), max, mod: core.mod });
    if (calculated) {
      const { factor } = speedMath(subjectOf(actor), speedValuesOf(actor));
      const keep = (v) => (v == null || factor >= 1 ? v : Math.floor(v * factor * 10) / 10);
      bearing = { exploration: keep(calculated.exploration), combat: keep(calculated.combat), running: keep(calculated.running) };
    }
  }
  const figure = (v) => (Number.isFinite(v) ? v : null);
  return {
    exploration: bearing?.exploration ?? figure(own.exploration) ?? figure(core.base),
    combat: bearing?.combat ?? figure(own.combat) ?? positiveFigure(core.encounter),
    run: bearing?.running ?? figure(own.chargerun) ?? positiveFigure(core.base),
  };
}
