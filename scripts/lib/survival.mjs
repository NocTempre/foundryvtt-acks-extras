// @ts-check
/**
 * Going without: hunger and thirst as ladders a day at a time, and the cold as
 * a condition by the hour. The formation surface automates this for a marching
 * order; it does not own it.
 *
 * Three pressures of different shapes: food has three rungs, water one, and
 * cold is a condition while heat is a set of modifiers (`heatBurden`). What
 * ships is the ladder (rungs, order, what each forbids, and that a full day's
 * food steps a starving body down a rung rather than clearing it). Every
 * duration, penalty, drain and recovery rate arrives through the `survival`
 * registered document.
 */
import { isRecord } from "./sheet-rows.mjs";
import { optTable } from "./tables.mjs";
import { numOrNull } from "./util.mjs";

/** @typedef {"fed" | "hungry" | "underfed" | "starving"} Nourishment */
/** @typedef {"watered" | "dehydrated"} Hydration */
/** @typedef {"sheltered" | "hypothermic"} Exposure */
/** @typedef {{ label: string, rung: number, forbids: string[], drains?: boolean }} Rung */
/** @typedef {{ nourishment: Nourishment, hydration: Hydration, exposure: Exposure, hoursUnprotected: number, noFoodRun: number, noWaterRun: number, shortFoodRun: number, shortWaterRun: number, lowWaterRun: number, underfedNoFoodRun: number, underfedShortRun: number, conLost: number, conBy: ConBy, staleDays: number, scurvy: number, handSet: { nourishment: boolean, hydration: boolean } }} SurvivalState a body's record, normalized by `survivalOf` */
/** @typedef {{ hunger: number, thirst: number, cold: number }} ConBy the Constitution each cause has taken and still owes back */
/** @typedef {Record<string, unknown>} Registry one table of the registered `survival` document */
/** @typedef {"full" | "half" | "scant" | "none" | "held"} Ration what a body ate or drank in a day, or `HELD` */

/** The registered document these ladders read. */
export const SURVIVAL_DOC = "survival";

/** How much of a day's ration a creature actually got: `scant` is some, under half. */
export const RATION_LEVELS = Object.freeze(["full", "half", "scant", "none"]);

/**
 * Is this a key of the map?
 * @template {string} K
 * @param {Readonly<Record<K, unknown>>} map
 * @param {unknown} v
 * @returns {v is K}
 */
const isKey = (map, v) => typeof v === "string" && Object.hasOwn(map, v);

/**
 * The value at a path through nested records, undefined where any step is not a record.
 * @param {unknown} root
 * @param {string[]} keys
 * @returns {unknown}
 */
const pathOf = (root, ...keys) => keys.reduce((v, k) => (isRecord(v) ? v[k] : undefined), root);

/**
 * A fourth thing a caller may pass `advanceSurvival` for food or water, apart
 * from `RATION_LEVELS`: the day is not known, so that ladder is left as it was.
 * Its runs and rung do not move, and it charges and recovers nothing.
 */
export const HELD = "held";

/**
 * The hunger ladder, in order. `forbids` is what the rung takes away — the
 * kind of the effect is structural; its size is not.
 *
 * @type {Readonly<Record<Nourishment, Rung>>}
 */
export const NOURISHMENT = Object.freeze({
  fed: { label: "ACKS-LIB.survival.fed", rung: 0, forbids: [] },
  hungry: { label: "ACKS-LIB.survival.hungry", rung: 1, forbids: ["throws"] },
  underfed: { label: "ACKS-LIB.survival.underfed", rung: 2, forbids: ["forceMarch", "naturalHealing"] },
  starving: {
    label: "ACKS-LIB.survival.starving",
    rung: 3,
    forbids: ["forceMarch", "naturalHealing"],
    drains: true,
  },
});

/**
 * The thirst ladder. One rung, and it arrives quickly.
 * @type {Readonly<Record<Hydration, Rung>>}
 */
export const HYDRATION = Object.freeze({
  watered: { label: "ACKS-LIB.survival.watered", rung: 0, forbids: [] },
  dehydrated: {
    label: "ACKS-LIB.survival.dehydrated",
    rung: 1,
    forbids: ["forceMarch", "naturalHealing"],
    drains: true,
  },
});

/**
 * What the cold does to a body left in it: hypothermia, a condition that drains
 * by the hour and ends only at a heat source. Heat is not a rung here
 * (`heatBurden`).
 *
 * @type {Readonly<Record<Exposure, Rung>>}
 */
export const EXPOSURE = Object.freeze({
  sheltered: { label: "ACKS-LIB.survival.sheltered", rung: 0, forbids: [] },
  hypothermic: {
    label: "ACKS-LIB.survival.hypothermic",
    rung: 1,
    forbids: ["forceMarch", "naturalHealing"],
    drains: true,
  },
});

/**
 * One table of the registered `survival` document, or null when the document
 * or the table is not registered. The one reader every body-ladder file shares
 * (`fatigue.mjs` reads its figures through it).
 *
 * @param {string} key
 * @returns {Registry | null}
 */
export const survivalTable = (key) => {
  const found = optTable(SURVIVAL_DOC, key);
  return isRecord(found) ? found : null;
};

const table = survivalTable;

/**
 * A fresh, fed and watered body.
 * @returns {SurvivalState}
 */
export function freshSurvival() {
  return {
    nourishment: "fed",
    hydration: "watered",
    /** Consecutive days with nothing at all, per ladder. */
    noFoodRun: 0,
    noWaterRun: 0,
    /** Consecutive days on short commons, per ladder. */
    shortFoodRun: 0,
    shortWaterRun: 0,
    /** Consecutive days with less than half the water needed, none included. */
    lowWaterRun: 0,
    /** Consecutive days begun underfed: with nothing at all, and on short commons. */
    underfedNoFoodRun: 0,
    underfedShortRun: 0,
    /** How the cold is treating this body. */
    exposure: "sheltered",
    /** Hours spent unprotected, which is the clock the cold runs on. */
    hoursUnprotected: 0,
    /** Constitution the ladders have taken and owe back, and how much of it each took. */
    conLost: 0,
    conBy: { hunger: 0, thirst: 0, cold: 0 },
    /** Consecutive days at sea without fresh food, and the Strength and Constitution scurvy has taken (`lib/scurvy.mjs`). */
    staleDays: 0,
    scurvy: 0,
    /**
     * Which ladders a hand set. Both keys are always written, as booleans:
     * a stored flag merges objects, so a missing key would leave a stale one.
     */
    handSet: { nourishment: false, hydration: false },
  };
}

/**
 * The parts of a Constitution loss, made to add up to `total`, which is what a
 * hand edits: a loss no cause accounts for is hunger's, and a total set lower
 * comes off thirst, then cold, then hunger.
 *
 * @param {ConBy} parts
 * @param {number} total
 * @returns {ConBy}
 */
function partsOf({ hunger, thirst, cold }, total) {
  let over = Math.max(0, hunger + thirst + cold - total);
  /**
   * @param {number} part
   * @returns {number}
   */
  const less = (part) => {
    const off = Math.min(part, over);
    over -= off;
    return part - off;
  };
  const left = { thirst: less(thirst), cold: less(cold) };
  return { ...left, hunger: total - left.thirst - left.cold };
}

/**
 * A state holding what each cause owes, its total their sum.
 *
 * @param {SurvivalState} state
 * @param {ConBy} conBy
 * @returns {SurvivalState}
 */
const owing = (state, conBy) => ({ ...state, conBy, conLost: conBy.hunger + conBy.thirst + conBy.cold });

/**
 * Normalize whatever a record holds. The hand-set marks are kept, as explicit booleans.
 *
 * @param {unknown} [state]
 * @returns {SurvivalState}
 */
export function survivalOf(state) {
  /** @type {Record<string, unknown>} */
  const s = isRecord(state) ? state : {};
  const fresh = freshSurvival();
  /**
   * @param {unknown} v
   * @returns {number}
   */
  const int = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : 0);
  const nourishment = s["nourishment"];
  const hydration = s["hydration"];
  const exposure = s["exposure"];
  const conLost = int(s["conLost"]);
  return {
    nourishment: isKey(NOURISHMENT, nourishment) ? nourishment : fresh.nourishment,
    hydration: isKey(HYDRATION, hydration) ? hydration : fresh.hydration,
    exposure: isKey(EXPOSURE, exposure) ? exposure : fresh.exposure,
    hoursUnprotected: int(s["hoursUnprotected"]),
    noFoodRun: int(s["noFoodRun"]),
    noWaterRun: int(s["noWaterRun"]),
    shortFoodRun: int(s["shortFoodRun"]),
    shortWaterRun: int(s["shortWaterRun"]),
    lowWaterRun: int(s["lowWaterRun"]),
    underfedNoFoodRun: int(s["underfedNoFoodRun"]),
    underfedShortRun: int(s["underfedShortRun"]),
    conLost,
    conBy: partsOf({ hunger: int(pathOf(s, "conBy", "hunger")), thirst: int(pathOf(s, "conBy", "thirst")), cold: int(pathOf(s, "conBy", "cold")) }, conLost),
    staleDays: int(s["staleDays"]),
    scurvy: int(s["scurvy"]),
    handSet: {
      nourishment: pathOf(s, "handSet", "nourishment") === true,
      hydration: pathOf(s, "handSet", "hydration") === true,
    },
  };
}

/**
 * A body's state with one ladder's rung set by hand: the rung chosen, that
 * ladder's runs reset to nothing (the climb starts again from this rung), and
 * the ladder marked as set by hand. The mark stays until a day steps that
 * ladder (`advanceSurvival`). Null where the ladder or the rung is unknown.
 *
 * @param {unknown} state
 * @param {string} ladder `"nourishment"` or `"hydration"`
 * @param {string} rung a key of that ladder
 * @returns {SurvivalState | null}
 */
export function setRung(state, ladder, rung) {
  const s = survivalOf(state);
  if (ladder === "nourishment" && isKey(NOURISHMENT, rung)) {
    return { ...s, nourishment: rung, noFoodRun: 0, shortFoodRun: 0, underfedNoFoodRun: 0, underfedShortRun: 0, handSet: { ...s.handSet, nourishment: true } };
  }
  if (ladder === "hydration" && isKey(HYDRATION, rung)) {
    return { ...s, hydration: rung, noWaterRun: 0, shortWaterRun: 0, lowWaterRun: 0, handSet: { ...s.handSet, hydration: true } };
  }
  return null;
}

/**
 * Everything a rung takes away, from both ladders at once.
 * @param {unknown} state
 * @returns {string[]}
 */
export function forbidden(state) {
  const s = survivalOf(state);
  return [...new Set([
    ...NOURISHMENT[s.nourishment].forbids,
    ...HYDRATION[s.hydration].forbids,
    ...EXPOSURE[s.exposure].forbids,
  ])];
}

/**
 * Is this body losing Constitution today?
 * @param {unknown} state
 * @returns {boolean}
 */
export function draining(state) {
  const s = survivalOf(state);
  return Boolean(NOURISHMENT[s.nourishment].drains
    ?? HYDRATION[s.hydration].drains
    ?? EXPOSURE[s.exposure].drains);
}

/**
 * Which hunger rung a body has climbed to, given how long it has gone short.
 * The two clocks (no food, short food) run in parallel and the worse answer
 * wins. Starving is counted from becoming underfed, on clocks of its own (RR 276).
 * A threshold that is not imported never advances the body.
 *
 * @param {{ noFoodRun?: number, shortFoodRun?: number, underfedNoFoodRun?: number, underfedShortRun?: number }} [runs]
 * @returns {Nourishment}
 */
export function hungerRung({ noFoodRun = 0, shortFoodRun = 0, underfedNoFoodRun = 0, underfedShortRun = 0 } = {}) {
  const t = table("food") ?? {};
  /**
   * @param {string} key
   * @returns {number | null}
   */
  const at = (key) => numOrNull(t[key]);
  /**
   * @param {number} run
   * @param {number | null} threshold
   * @returns {boolean}
   */
  const reached = (run, threshold) => threshold != null && run >= threshold;

  if (reached(underfedNoFoodRun, at("starvingNoFood")) || reached(underfedShortRun, at("starvingShort"))) return "starving";
  if (reached(noFoodRun, at("underfedNoFood")) || reached(shortFoodRun, at("underfedShort"))) return "underfed";
  if (reached(shortFoodRun, at("hungryAfter"))) return "hungry";
  return "fed";
}

/**
 * The thirst rung. One step, reached by any of three clocks.
 * @param {{ noWaterRun?: number, shortWaterRun?: number, lowWaterRun?: number }} [runs]
 * @returns {Hydration}
 */
export function thirstRung({ noWaterRun = 0, shortWaterRun = 0, lowWaterRun = 0 } = {}) {
  const t = table("water") ?? {};
  /**
   * @param {string} key
   * @returns {number | null}
   */
  const at = (key) => numOrNull(t[key]);
  /**
   * @param {number} run
   * @param {number | null} threshold
   * @returns {boolean}
   */
  const reached = (run, threshold) => threshold != null && run >= threshold;
  if (reached(noWaterRun, at("dehydratedNoWater")) || reached(lowWaterRun, at("dehydratedBelowHalf")) || reached(shortWaterRun, at("dehydratedShort"))) {
    return "dehydrated";
  }
  return "watered";
}

/**
 * Does this registry cell hold a die rather than a flat figure?
 * @param {unknown} v
 * @returns {v is string}
 */
export function isDiceExpression(v) {
  return typeof v === "string" && /^\s*(?:\d+\s*)?d\s*\d+/iu.test(v);
}

/**
 * The thirst die the registry holds, or null when the toll is flat/unimported.
 * @returns {string | null}
 */
export function thirstDie() {
  const cost = table("water")?.["conPerDay"];
  return isDiceExpression(cost) ? cost.replaceAll(/\s+/gu, "") : null;
}

/**
 * Does this temperature band run a cold clock at all? A band with no threshold
 * (mild, or nothing imported) costs nothing for hours spent unprotected, so a
 * caller can offer or withhold a control on the answer.
 *
 * @param {string} band
 * @returns {boolean}
 */
export function exposureBites(band) {
  return numOrNull(pathOf(table("exposure"), "hoursUnprotected", band)) != null;
}

/**
 * The cold's hourly die, on the same terms as the thirst die.
 * @returns {string | null}
 */
export function coldDie() {
  const cost = table("exposure")?.["conPerHour"];
  return isDiceExpression(cost) ? cost.replaceAll(/\s+/gu, "") : null;
}

/**
 * What a registry toll costs: a flat figure, or a die the caller has rolled. A die with no roll costs
 * nothing and is reported `unrolled`.
 *
 * @param {unknown} cost the registry cell
 * @param {unknown} roll
 * @param {number} mult
 * @returns {{ drain: number | null, unrolled: boolean }}
 */
function toll(cost, roll, mult) {
  const flat = numOrNull(cost);
  if (flat != null) return { drain: flat * mult, unrolled: false };
  if (!isDiceExpression(cost)) return { drain: null, unrolled: false };
  if (roll != null && Number.isFinite(Number(roll))) return { drain: Number(roll) * mult, unrolled: false };
  return { drain: null, unrolled: true };
}

/**
 * The food ladder's day: its clocks, then its rung. A held ladder stays where it was; short
 * rations never step a body down a rung, the clocks only climb.
 *
 * @param {SurvivalState} s the body before the day
 * @param {SurvivalState} next the body after it, written in place
 * @param {Ration} food
 * @returns {void}
 */
function stepFood(s, next, food) {
  if (food === HELD) return;
  next.noFoodRun = food === "none" ? s.noFoodRun + 1 : 0;
  next.shortFoodRun = food === "full" ? 0 : s.shortFoodRun + 1;
  const underfed = NOURISHMENT[s.nourishment].rung >= NOURISHMENT.underfed.rung;
  next.underfedNoFoodRun = underfed && food === "none" ? s.underfedNoFoodRun + 1 : 0;
  next.underfedShortRun = underfed && food !== "full" ? s.underfedShortRun + 1 : 0;
  if (food === "full") {
    next.nourishment = s.nourishment === "starving" ? "underfed" : "fed";
    return;
  }
  const climbed = hungerRung(next);
  next.nourishment = NOURISHMENT[climbed].rung >= NOURISHMENT[s.nourishment].rung ? climbed : s.nourishment;
}

/**
 * The water ladder's day, as `stepFood` has the food's. Only a full day's water ends
 * dehydration: a short day never steps it down.
 *
 * @param {SurvivalState} s the body before the day
 * @param {SurvivalState} next the body after it, written in place
 * @param {Ration} water
 * @returns {void}
 */
function stepWater(s, next, water) {
  if (water === HELD) return;
  next.noWaterRun = water === "none" ? s.noWaterRun + 1 : 0;
  next.shortWaterRun = water === "full" ? 0 : s.shortWaterRun + 1;
  next.lowWaterRun = water === "none" || water === "scant" ? s.lowWaterRun + 1 : 0;
  if (water === "full") {
    next.hydration = "watered";
    return;
  }
  const climbed = thirstRung(next);
  next.hydration = HYDRATION[climbed].rung >= HYDRATION[s.hydration].rung ? climbed : s.hydration;
}

/**
 * What the day's rungs cost in Constitution, charged for the rung the day began on, before
 * anything is eaten or drunk (JJ 38): the day a body becomes starving or dehydrated costs
 * nothing, and the day its ration ends it still does. A held ladder charges nothing: the
 * day it would charge for is not known. Thirst's toll is registered flat or as a die; a die needs the
 * caller's roll.
 *
 * @param {SurvivalState} s the body before the day
 * @param {Ration} food
 * @param {Ration} water
 * @param {unknown} thirstRoll
 * @param {unknown} heat
 * @returns {{ hunger: number, thirst: number, unrolled: boolean }}
 */
function dayDrain(s, food, water, thirstRoll, heat) {
  const foodDrain = food !== HELD && s.nourishment === "starving" ? numOrNull(table("food")?.["conPerDay"]) : null;
  /** @type {{ drain: number | null, unrolled: boolean }} */
  let thirst = { drain: null, unrolled: false };
  if (water !== HELD && s.hydration === "dehydrated") {
    const mult = Number.isFinite(Number(heat)) && Number(heat) > 0 ? Number(heat) : 1;
    thirst = toll(table("water")?.["conPerDay"], thirstRoll, mult);
  }
  return { hunger: foodDrain ?? 0, thirst: thirst.drain ?? 0, unrolled: thirst.unrolled };
}

/**
 * What a day's full ration gives back of what each cause took (RR 276): food
 * returns hunger's loss at its rate and water returns thirst's at its own, the
 * one whether or not the other still drains, the day's own loss with the rest. The cold's loss returns with food,
 * once the body is warm.
 *
 * @param {SurvivalState} s the body before the day
 * @param {{ hunger: number, thirst: number }} drained what the day itself took
 * @param {Ration} food
 * @param {Ration} water
 * @returns {ConBy}
 */
function dayReturn(s, drained, food, water) {
  /**
   * @param {string} key
   * @param {Ration} ration
   * @returns {number}
   */
  const rate = (key, ration) => (ration === "full" ? numOrNull(table(key)?.["recoverPerDay"]) ?? 0 : 0);
  return {
    hunger: Math.min(s.conBy.hunger + drained.hunger, rate("food", food)),
    thirst: Math.min(s.conBy.thirst + drained.thirst, rate("water", water)),
    cold: EXPOSURE[s.exposure].drains ? 0 : Math.min(s.conBy.cold, rate("food", food)),
  };
}

/**
 * One day passes, and this is what the body got. A full day's food steps a
 * starving body back to underfed; a full day's water ends dehydration.
 *
 * Returns the next state plus what happened (`drain`, `low` what was owed before
 * the ration gave any back, `recovered`, `worsened`, `eased`, `unpriced`, `unrolled`). Pure: the caller owns the dice and passes
 * `thirstRoll`. A rolled cost with no roll supplied is reported as `unrolled`
 * and charged nothing. See docs/lib/DECISIONS.md, "Thirst charges a rolled toll;
 * hunger charges a flat one". A ladder this steps loses its hand-set mark
 * (`setRung`); a held ladder keeps it.
 *
 * @param {unknown} state
 * @param {object} [opts]
 * @param {Ration} [opts.food]  what this body ate, or `HELD`
 * @param {Ration} [opts.water] what it drank, or `HELD`
 * @param {unknown} [opts.thirstRoll]  a roll of the registry's thirst die
 * @param {unknown} [opts.heat]  the band's multiplier on a thirst toll (heatBurden)
 * @returns {{ state: SurvivalState, drain: number, low: ConBy, recovered: number, worsened: boolean, eased: boolean, unpriced: boolean, unrolled: boolean }}
 */
export function advanceSurvival(state, {
  food = "full",
  water = "full",
  thirstRoll = null,
  heat = 1,
} = {}) {
  const s = survivalOf(state);
  const next = { ...s };
  const before = { nourishment: s.nourishment, hydration: s.hydration };

  // A ladder the day steps is no longer where a hand put it; a held one is not stepped.
  next.handSet = {
    nourishment: food === HELD && s.handSet.nourishment,
    hydration: water === HELD && s.handSet.hydration,
  };
  stepFood(s, next, food);
  stepWater(s, next, water);

  // --- the cost, and the debt coming back ---
  const { unrolled, ...drained } = dayDrain(s, food, water, thirstRoll, heat);
  const back = dayReturn(s, drained, food, water);

  return {
    state: owing(next, {
      hunger: s.conBy.hunger + drained.hunger - back.hunger,
      thirst: s.conBy.thirst + drained.thirst - back.thirst,
      cold: s.conBy.cold - back.cold,
    }),
    drain: drained.hunger + drained.thirst,
    low: { ...s.conBy, hunger: s.conBy.hunger + drained.hunger, thirst: s.conBy.thirst + drained.thirst },
    recovered: back.hunger + back.thirst + back.cold,
    worsened: NOURISHMENT[next.nourishment].rung > NOURISHMENT[before.nourishment].rung
      || HYDRATION[next.hydration].rung > HYDRATION[before.hydration].rung,
    eased: NOURISHMENT[next.nourishment].rung < NOURISHMENT[before.nourishment].rung
      || HYDRATION[next.hydration].rung < HYDRATION[before.hydration].rung,
    unpriced: !survivalReady(),
    unrolled,
  };
}

/**
 * Has the cold taken hold? A wet body is hypothermic at once, with no clock;
 * otherwise it is hours unprotected against the band's limit. Immunity to cold
 * skips all of it.
 *
 * @param {object} [o]
 * @param {string} [o.band]
 * @param {boolean} [o.protectedFrom]
 * @param {boolean} [o.wet]
 * @param {unknown} [o.hoursUnprotected]
 * @param {boolean} [o.immune]
 * @returns {Exposure}
 */
export function exposureRung({
  band = "",
  protectedFrom = false,
  wet = false,
  hoursUnprotected = 0,
  immune = false,
} = {}) {
  if (immune) return "sheltered";
  const limit = numOrNull(pathOf(table("exposure"), "hoursUnprotected", band));
  if (limit == null) return "sheltered"; // this band does not bite, or is unimported
  if (wet) return "hypothermic"; // no clock needed
  if (protectedFrom) return "sheltered";
  return Number(hoursUnprotected) >= limit ? "hypothermic" : "sheltered";
}

/**
 * An hour in the cold, its own step because the cold runs by the hour where
 * hunger runs by the day. Warming at a heat source ends it; a caller passes the
 * hour it has actually spent there.
 *
 * @param {unknown} state
 * @param {object} [o]
 * @param {string} [o.band]
 * @param {boolean} [o.protectedFrom]
 * @param {boolean} [o.wet]
 * @param {boolean} [o.atHeatSource]
 * @param {boolean} [o.immune]
 * @param {unknown} [o.coldRoll] a roll of the registry's cold die
 * @returns {{ state: SurvivalState, drain: number, eased: boolean } | { state: SurvivalState, drain: number, unrolled: boolean, worsened: boolean, owesDeathSave: boolean }}
 */
export function advanceExposureHour(state, {
  band = "",
  protectedFrom = false,
  wet = false,
  atHeatSource = false,
  immune = false,
  coldRoll = null,
} = {}) {
  const s = survivalOf(state);
  const next = { ...s };

  if (atHeatSource) {
    next.exposure = "sheltered";
    next.hoursUnprotected = 0;
    return { state: next, drain: 0, eased: s.exposure !== "sheltered" };
  }

  next.hoursUnprotected = protectedFrom && !wet ? 0 : s.hoursUnprotected + 1;
  const rung = exposureRung({
    band,
    protectedFrom,
    wet,
    hoursUnprotected: next.hoursUnprotected,
    immune,
  });
  // The cold only tightens its grip within an hour; it never loosens without a fire.
  next.exposure = EXPOSURE[rung].rung >= EXPOSURE[s.exposure].rung ? rung : s.exposure;

  // As with thirst, the toll is flat or a die and the caller owns the dice.
  const cold = next.exposure === "hypothermic"
    ? toll(table("exposure")?.["conPerHour"], coldRoll, 1)
    : { drain: null, unrolled: false };
  const drain = cold.drain ?? 0;
  const { unrolled } = cold;
  return {
    state: owing(next, { ...s.conBy, cold: s.conBy.cold + drain }),
    drain,
    unrolled,
    worsened: EXPOSURE[next.exposure].rung > EXPOSURE[s.exposure].rung,
    owesDeathSave: next.exposure === "hypothermic",
  };
}

/**
 * What the heat asks of a body, as modifiers rather than a condition: the water
 * need, the dehydration drain and whether heavy armour owes a saving throw.
 * Immunity to fire skips all three.
 *
 * @param {object} [o]
 * @param {string} [o.band]
 * @param {unknown} [o.armourStone]
 * @param {boolean} [o.immune]
 * @returns {{ waterNeed: number, dehydrationDrain: number, armourSave: boolean, armourAt?: number | null }}
 */
export function heatBurden({ band = "", armourStone = 0, immune = false } = {}) {
  // An unstated band takes the same "not in the table" path a mild band does.
  const row = pathOf(table("heat"), band);
  if (!isRecord(row) || immune) return { waterNeed: 1, dehydrationDrain: 1, armourSave: false };
  const armourAt = numOrNull(row["armourStone"]);
  return {
    waterNeed: numOrNull(row["waterNeed"]) ?? 1,
    dehydrationDrain: numOrNull(row["dehydrationDrain"]) ?? 1,
    armourSave: armourAt != null && Number(armourStone) >= armourAt,
    armourAt,
  };
}

/**
 * What an animal needs in a day, in the units its own sheet uses. The figures
 * arrive with the creature from the importer, so this reads the actor rather
 * than a table. Null for either means unstated, never zero.
 *
 * @param {{ flags?: unknown } | null | undefined} actor
 * @returns {{ food: number | null, water: number | null, stated: boolean }}
 */
export function animalNeeds(actor) {
  const food = numOrNull(pathOf(actor?.flags, "acks-extras", "extras", "feed", "food"));
  const water = numOrNull(pathOf(actor?.flags, "acks-extras", "extras", "feed", "water"));
  return { food, water, stated: food != null || water != null };
}

/**
 * The simplified survival variant: what a party should carry. The registry
 * supplies the figures; water is waived in watered country. Returns null when
 * unimported.
 *
 * @param {object} [o]
 * @param {unknown} [o.mouths]
 * @param {unknown} [o.animals]
 * @param {unknown} [o.days]
 * @param {boolean} [o.wateredCountry]
 * @returns {{ food: number, water: number, wateredCountry: boolean, confidence: number | null } | null}
 */
export function simplifiedSupply({ mouths = 0, animals = 0, days = 0, wateredCountry = false } = {}) {
  const row = table("simplified");
  const foodShare = numOrNull(row?.["foodShareOfTrip"]);
  const waterDays = numOrNull(row?.["waterDays"]);
  if (foodShare == null || waterDays == null) return null;
  const people = Math.max(0, Math.floor(Number(mouths) || 0));
  const beasts = Math.max(0, Math.floor(Number(animals) || 0));
  const trip = Math.max(0, Number(days) || 0);
  return {
    food: Math.ceil(people * trip * foodShare),
    // Animals drink too.
    water: wateredCountry ? 0 : Math.ceil((people + beasts) * waterDays),
    wateredCountry,
    confidence: numOrNull(row?.["confidence"]),
  };
}

/**
 * True once the registry can time either ladder.
 * @returns {boolean}
 */
export function survivalReady() {
  return numOrNull(table("food")?.["hungryAfter"]) != null
    || numOrNull(table("water")?.["dehydratedNoWater"]) != null;
}
