/* global game, Roll */
/**
 * A day's provisioning, actually applied.
 *
 * [provisions.mjs](./provisions.mjs) deals the pool and
 * [lib/survival.mjs](../lib/survival.mjs) walks the ladder; both are pure. This
 * is the impure half that reads the packs, spends them, and writes each body's
 * state, a flag on the actor.
 *
 * The sky's toll is applied here too, after each body's meal and exposure walk:
 * the sun's burn, the heat's armour save, the cold's mark and the week's
 * disease (RR 277-279). The runs of consecutive days that disease counts live
 * on the formation record. Every outcome is told on one card to the whole table,
 * and the feed keeps a line of it (`sightings.mjs`).
 *
 * A delve's day is fed the same way, with no sky over it (`underRoof`).
 */
import { MODULE_ID, WATER_PATTERN } from "./constants.mjs";
import { getMemberActor, patchFormation, realMembers, vesselOf } from "./formation-model.mjs";
import { mealsOf, rationed, settleAboard, storesLeft, writeCrewState } from "./sea-stores.mjs";
import { isGroupActor } from "../lib/group-logic.mjs";
import { VEHICLE_TYPE } from "../vehicles/constants.mjs";
import {
  EPSILON, LEVEL_SHARE, SETTING_SHARE_POLICY, daysCarried, dealProvisions, provisionDay, provisionOf, tidy, unsizedProvisions,
} from "./provisions.mjs";
import {
  FOOD_AND_GAME, fedPartOf, refillActor, spendFood, spendShares, spendWater,
} from "./provision-spend.mjs";
import {
  HELD, advanceSurvival, advanceExposureHour, survivalOf, freshSurvival, setRung,
  EXPOSURE, HYDRATION, NOURISHMENT, heatBurden, thirstDie, coldDie, isDiceExpression,
} from "../lib/survival.mjs";
import { SURVIVAL_FLAG, changeSurvival, writeSurvival } from "./survival-marks.mjs";
import { shelterOf } from "./shelter.mjs";
import { travelOf, underRoof } from "./travel-state.mjs";
import { standingWaterOf } from "./foraging.mjs";
import { automationOn } from "../lib/automations.mjs";
import { headOf } from "./camp-head.mjs";
import { addSighting } from "./sighting-store.mjs";
import { conditionsOf } from "./weather.mjs";
import { weatherEffects } from "./weather-effects.mjs";
import { holdsAbility } from "../lib/capabilities.mjs";
import { adjustHp, resolveTargets } from "../lib/hp.mjs";
import { HP_MODE } from "../lib/hp-logic.mjs";
import { STONE, isWorn, sumWeight6, weight6Of } from "../lib/item-model.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { conditionStacksOf, setConditionStacks } from "../lib/status-effects.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { naturalDecidedLine } from "../lib/throws.mjs";
import { editedSave } from "../lib/throw-dialog.mjs";
import { keyOf } from "./edit-keys.mjs";
import { postToTable } from "../lib/roll-audience.mjs";
import { makeLoc, numOrNull } from "../lib/util.mjs";

const loc = makeLoc("ACKS-FORMATION");

export { SURVIVAL_FLAG, WATER_PATTERN };

/** What counts as food: whatever `provisionOf` reads as food, foraged deposits included. */
export const FOOD_SOURCES = Object.freeze({ kind: "food" });

/** What counts as water: whatever `provisionOf` reads as water, foraged deposits included. */
export const WATER_SOURCES = Object.freeze({ kind: "water" });

/**
 * Food days an actor carries: provisions plus hunted game, which is its own kind. An unsized item adds none.
 */
export function foodDaysOf(actor) {
  return [FOOD_SOURCES, { kind: "hunt" }].reduce((days, source) => days + daysCarried(actor, source), 0);
}

/**
 * Water days an actor carries: what its vessels hold now, and the water it has found. An unsized vessel adds none.
 */
export function waterDaysOf(actor) {
  return daysCarried(actor, WATER_SOURCES);
}

/** The sharing policy this world uses, `even` when unset or unreadable. */
function policy() {
  try {
    return game.settings.get(MODULE_ID, SETTING_SHARE_POLICY) ?? "even";
  } catch {
    return "even";
  }
}

/**
 * Does this body have something that keeps the cold out: a vessel under the whole
 * party (RR p. 321), or an item, each read by `shelterOf` (a hand's word first, then its name)?
 */
export function sheltered(actor, formation) {
  return Boolean(vesselOf(formation)) || (actor?.items ?? []).some((i) => shelterOf(i)?.kind === "shelter");
}

/**
 * The armour this body has on, in stone: the sum of its worn armour items, the
 * figure the heat's armour save and a night slept in kit are measured by.
 */
export function wornArmourStone(actor) {
  const worn = [...(actor?.items ?? [])].filter((i) => i?.type === ITEM_TYPE.armor && isWorn(i));
  return sumWeight6(worn, weight6Of) / STONE;
}

/** The ability that keeps the sun's burn off a body. */
const SAVAGE_RESILIENCE = /savage resilience/i;

/** One roll's total. */
async function throwDie(formula) {
  return (await new Roll(String(formula)).evaluate()).total;
}

/** The save the day's weather asks of a body, as its row on End day's board is keyed. */
export const WEATHER_SAVE = "weatherSave";

/**
 * One death save of a body's, the target the way `lib/saves.mjs` reads it, so
 * the body's conditions, save records and saved change count, with what a hand
 * changed on End day's board. Nothing is thrown, and `success` is null, where
 * the sheet states no target.
 * @param {object} actor
 * @param {import("../lib/throw-dialog.mjs").ThrowEdit|null} edit
 */
const throwDeath = (actor, edit) => editedSave(/** @type {Parameters<typeof editedSave>[0]} */ (actor), "death", { magical: false }, edit);

/**
 * Whether the day about to close may ask a body the weather's save: the heat's
 * where the worn armour owes it, or the cold's, whose exposure is only known
 * once the hours are walked.
 * @param {{weather?: {temperature?: string}, ground?: string, camp: {heads: Record<string, object|undefined>}}} travel  `travelOf`'s answer
 * @param {Actor} actor
 * @param {string} actorId
 * @returns {boolean}
 */
export function weatherSaves(travel, actor, actorId) {
  const burden = heatBurden({ band: travel.weather?.temperature ?? "", armourStone: wornArmourStone(actor) });
  if (burden.armourSave && headOf(travel.camp.heads[actorId]).hours > 0) return true;
  return Boolean(weatherEffects(conditionsOf(travel.weather), { terrain: travel.ground }).frostbite);
}

/** The weather's runs of consecutive days on the record, as whole numbers keyed by condition. */
function weatherRunsOf(formation) {
  const raw = travelOf(formation).weatherRuns ?? formation?.travel?.weatherRuns ?? {};
  const runs = {};
  for (const [key, n] of Object.entries(raw)) runs[key] = Math.max(0, Math.floor(Number(n) || 0));
  return runs;
}

/**
 * Advance the weather's disease runs by one day. A condition in `diseaseFx`
 * with both figures imported climbs by one; every other key drops, because a
 * run that breaks starts over. A run that reaches its count is due and resets.
 *
 * @returns {{runs: Record<string, number>, due: Array<{key: string, days: number, pct: number}>}}
 */
function advanceWeatherRuns(prior, diseaseFx) {
  const runs = {};
  const due = [];
  for (const entry of diseaseFx ?? []) {
    if (entry.days == null || entry.pct == null || entry.days <= 0) continue;
    const run = (prior[entry.key] ?? 0) + 1;
    if (run >= entry.days) {
      due.push({ key: entry.key, days: entry.days, pct: entry.pct });
      runs[entry.key] = 0;
    } else runs[entry.key] = run;
  }
  return { runs, due };
}

/** The sun's damage: a rolled die or a flat figure; null when unimported. */
async function sunburnDamage(sunburn) {
  if (isDiceExpression(sunburn.damage)) return throwDie(String(sunburn.damage).replaceAll(/\s+/g, ""));
  const flat = numOrNull(sunburn.damage);
  return flat != null && flat > 0 ? flat : null;
}

/** Write damage to one actor through the hit-point tool; the amount that landed, or 0. */
async function damageActor(actor, amount) {
  const target = resolveTargets({ actors: [actor] }).find((t) => !t.reason && t.hp);
  if (!target) return 0;
  const [result] = await adjustHp([{ target, amount }], { mode: HP_MODE.damage });
  return result?.ok ? amount : 0;
}

/**
 * What the sky does to one body beyond its meals: the sun's burn, the heat's
 * armour save, the cold's mark and the week's disease. Each outcome is a field
 * on the returned object only when it happened.
 * @param {import("./party-record.mjs").MemberActor} actor
 * @param {{fx: ReturnType<typeof weatherEffects>, band: string, hours: number, warm: boolean, state: {exposure?: string}, dueDiseases: unknown[], edit: import("../lib/throw-dialog.mjs").ThrowEdit|null}} day
 */
async function weatherToll(actor, { fx, band, hours, warm, state, dueDiseases, edit }) {
  const toll = {};

  const sun = fx.sunburn;
  const sunHours = numOrNull(sun?.hours);
  const resilient = holdsAbility(actor, "kw:savageResilience", SAVAGE_RESILIENCE);
  if (sun && sunHours != null && hours >= sunHours && !warm && !resilient) {
    const damage = await sunburnDamage(sun);
    if (damage != null) {
      await damageActor(actor, damage);
      toll.sunburn = { damage, type: sun.type ?? null };
    }
  }

  // Each hour of exposure in too much armour is a throw.
  const burden = heatBurden({ band, armourStone: wornArmourStone(actor) });
  if (burden.armourSave && hours > 0) {
    let failedAt = null;
    let thrown = 0;
    let last = null;
    let target = null;
    let decided = null;
    let changed = "";
    for (let h = 1; h <= hours && failedAt == null; h++) {
      const made = await throwDeath(actor, edit);
      if (made.success === null) break;
      changed = made.changed;
      last = made.total;
      decided = naturalDecidedLine(made);
      target = made.target;
      thrown = h;
      if (!made.success) failedAt = h;
    }
    if (failedAt != null) {
      await setConditionStacks(actor, "fatigued", conditionStacksOf(actor, "fatigued") + 1);
    }
    if (thrown) toll.heatSaves = { hours: thrown, failedAt, total: last, target, ...(changed ? { changed } : {}), ...(decided ? { decided } : {}) };
  }

  if (fx.frostbite && state.exposure === "hypothermic") {
    const made = await throwDeath(actor, edit);
    if (made.success !== null) {
      if (!made.success) await actor.toggleStatusEffect("frostbitten", { active: true });
      const decided = naturalDecidedLine(made);
      toll.frostbite = { total: made.total, target: made.target, ...(made.changed ? { changed: made.changed } : {}), failed: !made.success, ...(decided ? { decided } : {}), die: fx.frostbite.die ?? null, row: fx.frostbite.row ?? null };
    }
  }

  if (dueDiseases.length) {
    const throws = [];
    for (const due of dueDiseases) {
      const total = await throwDie("1d100");
      const caught = total <= due.pct;
      if (caught) await actor.toggleStatusEffect("diseased", { active: true });
      throws.push({ key: due.key, total, pct: due.pct, caught });
    }
    toll.diseaseThrows = throws;
    toll.disease = throws.find((t) => t.caught) ?? throws[0];
  }
  return toll;
}

/** @typedef {{name: string, sunburn?: {damage: number}, held?: Record<string, string[]>, diseaseThrows?: Array<{total: number, pct: number, caught: boolean}>}} ReportRow The rest of a body's row the toll reads. */

/** @typedef {{total: number|null, target: number|null, decided?: string, changed?: string}} SaveMade A weather save as the card prints it. */

/**
 * The "weather's toll" rows of a day's report, one section per kind of harm.
 * @param {Array<ReportRow & {heatSaves?: SaveMade & {hours: number, failedAt: number|null}, frostbite?: SaveMade & {failed: boolean, die: string|null, row: string|null}}>} report
 */
function tollSections(report) {
  const rowsFor = (pick) => report.filter((r) => pick(r)).map((r) => ({ name: r.name, ...pick(r) }));
  const sections = [];
  const add = (key, rows) => rows.length && sections.push({ title: loc(`toll.${key}.title`), rows });

  add("sunburn", rowsFor((r) => r.sunburn && {
    total: r.sunburn.damage, outcome: loc("toll.sunburn.outcome"), emphasis: "failure",
  }));
  add("heat", rowsFor((r) => r.heatSaves && {
    total: r.heatSaves.total ?? "", target: r.heatSaves.target,
    detail: loc("toll.heat.detail", { hours: r.heatSaves.hours }),
    decided: r.heatSaves.decided, changed: r.heatSaves.changed,
    outcome: loc(r.heatSaves.failedAt == null ? "toll.saved" : "toll.heat.failed", { hour: r.heatSaves.failedAt }),
    emphasis: r.heatSaves.failedAt == null ? "success" : "failure",
  }));
  add("frostbite", rowsFor((r) => r.frostbite && {
    total: r.frostbite.total, target: r.frostbite.target, decided: r.frostbite.decided, changed: r.frostbite.changed,
    detail: r.frostbite.failed && (r.frostbite.die || r.frostbite.row)
      ? loc("toll.frostbite.detail", { die: r.frostbite.die ?? "", row: r.frostbite.row ?? "" }) : undefined,
    outcome: loc(r.frostbite.failed ? "toll.frostbite.failed" : "toll.saved"),
    emphasis: r.frostbite.failed ? "failure" : "success",
  }));
  add("disease", report.flatMap((r) => (r.diseaseThrows ?? []).map((t) => ({
    name: r.name, total: t.total, detail: loc("toll.disease.detail", { pct: t.pct }),
    outcome: loc(t.caught ? "toll.disease.caught" : "toll.disease.escaped"),
    emphasis: t.caught ? "failure" : "success",
  }))));
  add("held", report.filter((r) => r.held).map((r) => ({
    name: r.name,
    total: "",
    detail: Object.entries(r.held).map(([ladder, names]) => loc("toll.held.item", {
      kind: game.i18n.localize(`ACKS-EQUIPMENT.itemSheet.provision.kind.${ladder}`),
      items: names.join(", "),
      cite: game.i18n.localize(`ACKS-EQUIPMENT.itemSheet.provision.cite.${ladder}`),
    })).join(" · "),
    outcome: loc("toll.held.outcome"),
    outcomeTooltip: loc("toll.held.hint"),
    emphasis: "neutral",
  })));
  return sections;
}

/** `Name ×count` for each item of the kinds named that an actor holds with no size. */
function unsizedNames(actor, kinds) {
  return unsizedProvisions(actor, { kind: kinds }).map(({ item }) => `${item.name} ×${provisionOf(item)?.units ?? 0}`);
}

/**
 * Fill every sized water vessel the members carry, for the members `only`
 * accepts (a predicate over a member's actor; every member where null). What
 * is left is unset on each vessel, which reads as full. There is no Judge-only
 * gate: who may press it is the caller's `only`, by Foundry ownership.
 *
 * @returns {Promise<{filled: Array<{actor: object, item: object}>, skipped: Array<{actor: object, item: object}>}>}
 *   the vessels filled, and the unsized ones skipped.
 */
export async function refillVessels(formation, { only = null } = {}) {
  const filled = [];
  const skipped = [];
  for (const member of realMembers(formation ?? {})) {
    const actor = getMemberActor(member);
    if (!actor || (only && !only(actor))) continue;
    const got = await refillActor(actor);
    filled.push(...got.filled.map((item) => ({ actor, item })));
    skipped.push(...got.skipped.map((item) => ({ actor, item })));
  }
  return { filled, skipped };
}

/**
 * The cold's hours, applied to one body.
 *
 * Walks the clock an HOUR at a time: the rung is reached mid-stretch and every
 * hour after it costs, each hour rolling its own die.
 * @param {import("../lib/survival.mjs").SurvivalState} state
 * @param {{hours: number, band: string, protectedFrom: boolean, atHeatSource: boolean, wet: boolean, die: string|null}} day
 */
async function walkExposure(state, { hours, band, protectedFrom, atHeatSource, wet, die }) {
  let s = state;
  let drain = 0;
  let unrolled = false;
  let worsened = false;
  for (let h = 0; h < hours; h++) {
    const coldRoll = die ? (await new Roll(die).evaluate()).total : null;
    const step = advanceExposureHour(s, { band, protectedFrom, atHeatSource, wet, coldRoll });
    s = step.state;
    drain += step.drain;
    unrolled ||= step.unrolled;
    worsened ||= step.worsened;
  }
  return { state: s, drain, unrolled, worsened };
}

/**
 * What a day's stores deal each row that eats, with nothing spent yet: null where there is nobody to feed.
 * @param {{id?: string, name?: string}|null|undefined} formation
 * @param {{food?: string, water?: string}} rations  as `runProvisionDay` takes them
 */
function dealMeals(formation, rations) {
  const rows = mealsOf(formation ?? {}).rows.filter((r) => r.actor);
  const actors = rows.map((r) => r.actor);
  const bodies = rows.map((r) => r.bodies);
  if (bodies.every((n) => !(n > 0))) return null;

  const travel = underRoof(travelOf(formation));
  const atSea = Boolean(vesselOf(formation));
  const atWater = rations.water ? false : drinksHere(travel, atSea);
  // The days of food the press gave each row for the day being closed.
  const given = actors.map((a) => fedPartOf(a, formation));
  const fedToday = given.map((part) => part >= 1 - EPSILON);

  const food = actors.reduce((n, a) => n + foodDaysOf(a), 0);
  const water = actors.reduce((n, a) => n + waterDaysOf(a), 0);
  // The band comes from the day's own weather.
  const burden = heatBurden({ band: travel.weather?.temperature ?? "" });
  const foodMouths = bodies.filter((_, i) => !fedToday[i]);
  const day = provisionDay({
    mouths: bodies,
    foodMouths,
    food: rationed(food, foodMouths, rations.food),
    water: atWater ? bodies.reduce((n, b) => n + b, 0) * burden.waterNeed : rationed(water, bodies, rations.water, burden.waterNeed),
    // A cut ration is everyone's cut, whatever a short pool would be dealt by.
    policy: rations.food || rations.water ? "even" : policy(),
    waterNeed: burden.waterNeed,
  });

  // A row fed a whole day is full and takes no share. One fed part of a day
  // is dealt as any mouth, is spent for no more than the rest of the day, and
  // takes the level the press's part and the share together reach. A share is
  // a body's, and a row owes it for each of its bodies.
  let nextFood = 0;
  const foodShares = [];
  const meals = actors.map((_, i) => {
    let level = "full";
    let share = 0;
    if (!fedToday[i]) {
      const dealt = day.food.levels[nextFood++] ?? "none";
      share = Math.min(Number(LEVEL_SHARE[dealt]), tidy(1 - Number(given[i])));
      level = given[i] > EPSILON ? dealProvisions({ mouths: 1, supply: tidy(given[i] + share), policy: "even" }).levels[0] : dealt;
    }
    foodShares.push(bodies[i] * share);
    return { food: level, water: day.water.levels[i] ?? "none" };
  });

  return { rows, actors, bodies, travel, atSea, atWater, fedToday, food, water, burden, day, foodShares, meals };
}

/**
 * One body's ladders past its meal, the thirst die thrown by the caller. A
 * ladder short of its day, with food or water on the body that has no size, is
 * held: the day it would count is not known. A stack carries no goods, so what
 * it eats from is the whole order's.
 * @param {object} actor
 * @param {{food: string, water: string}} meal
 * @param {{actors: object[], heat: number, thirstRoll?: number|null}} day  `heat` the band's multiplier on thirst
 */
function eatDay(actor, meal, { actors, heat, thirstRoll = null }) {
  const carriers = isGroupActor(actor) ? actors : [actor];
  /** @type {(level: string, kinds: string | readonly string[]) => string[]} */
  const unsized = (level, kinds) => (level === "full" ? [] : carriers.flatMap((c) => unsizedNames(c, kinds)));
  const [foodUnsized, waterUnsized] = [unsized(meal.food, FOOD_AND_GAME), unsized(meal.water, "water")];
  /** @type {{food?: string[], water?: string[]}} */
  const held = { ...(foodUnsized.length > 0 ? { food: foodUnsized } : {}), ...(waterUnsized.length > 0 ? { water: waterUnsized } : {}) };
  const step = advanceSurvival(survivalStateOf(actor), {
    food: held.food ? HELD : meal.food,
    water: held.water ? HELD : meal.water,
    thirstRoll,
    heat,
  });
  return { held, step };
}

/**
 * What `walkExposure` reads of a body's day in the open, `die` the cold's, or null to throw none.
 * @param {ReturnType<typeof headOf>} head
 * @param {{band: string, warm: boolean, die: string|null}} sky
 */
const inTheOpen = (head, { band, warm, die }) => ({ hours: head.hours, band, protectedFrom: warm, atHeatSource: head.fire, wet: head.wet, die });

/**
 * Where the day about to close leaves each body's ladders once it has eaten and
 * stood its hours out, by member id, with nothing spent, thrown or written. No
 * die moves a rung, so the Constitution lost is the only figure left out.
 * @param {unknown} party  the formation record
 * @returns {Promise<Map<string, import("../lib/survival.mjs").SurvivalState>>}
 */
export async function statesAtDayEnd(party) {
  const formation = /** @type {{id?: string, name?: string}|null|undefined} */ (party);
  /** @type {Awaited<ReturnType<typeof statesAtDayEnd>>} */
  const ends = new Map();
  const dealt = dealMeals(formation, {});
  if (!dealt) return ends;
  const { rows, actors, bodies, burden, meals } = dealt;
  const { camp, weather } = /** @type {{camp: {heads: Record<string, object|undefined>}, weather?: {temperature?: string}}} */ (dealt.travel);
  for (const [i, actor] of actors.entries()) {
    if (!bodies[i]) continue;
    const { actorId } = rows[i].member;
    const { step } = eatDay(actor, meals[i], { actors, heat: burden.dehydrationDrain });
    const open = inTheOpen(headOf(camp.heads[actorId]), { band: weather?.temperature ?? "", warm: sheltered(actor, formation), die: null });
    const { state } = await walkExposure(step.state, open);
    ends.set(actorId, state);
  }
  return ends;
}

/**
 * Feed the order for one day, spend what was dealt and walk every ladder one
 * step.
 *
 * `rations` cuts what each mouth may have of either (`{food, water}`, a ration
 * level each). Aboard a vessel everyone else she carries eats too, as one row
 * (`mealsOf`), and `stores` says what is left.
 *
 * The pool is every member's sized food and water, a dead member's, a wagon's
 * and a mule's included. Mouths are `mouthsOf`: a stack is one row that eats by
 * the living bodies it holds, a dead member, a vehicle and an empty stack are
 * rows of none and take no meal, ladder or toll. The pool is dealt under the
 * sharing policy, a row at its bodies, then taken out of the packs through
 * `spendShares`: each row's share from its own pack first (a stack has none),
 * then from the rest of the order's, in member order, so the food and water
 * spent are what was dealt. What the Supplies press gave a row for the day being
 * ended is read through `fedPartOf`, which counts a mark only for this
 * formation and this End-day counter. A row given a whole day is counted fed in
 * full and neither dealt nor spent for. A row given part of a day is dealt as
 * any mouth, but is spent for no more than the rest of the day, and the level
 * its ladder walks is the one the press's part and what End day spent together
 * reach, so the day's food is the press's part plus the spend, never more than
 * one day. A row dealt less than full of a kind while carrying an item of that
 * kind with no size has that ladder held: left as it was, and named on the card.
 * A stack carries no goods, so its test reads the unsized items across the
 * whole order.
 *
 * Returns a per-row report: what it got, what was drawn for it, where it left
 * it, and what it cost. Nothing is written when there is nobody to feed.
 *
 * @param {unknown} party  the formation record
 * @param {import("../lib/throw-dialog.mjs").ThrowEdits} [edits]  what a hand changed on End day's board (`askNight`)
 * @param {{rations?: {food?: string, water?: string}}} [cut]
 * @returns {Promise<object|null>} `{report, weatherRuns, short, food, water,
 *   pooled, spent: {food, water}, exposure: {band}}`; `spent` is the days drawn, and
 *   each report row's `spent` is `{food: {days, from}, water: {days, from}}`,
 *   `from` listing `{name, owner, days}`. A row's `held` is `{food?, water?}`,
 *   the unsized items named, where a ladder was held.
 */
export async function runProvisionDay(party, edits = {}, { rations = {} } = {}) {
  const formation = /** @type {{id?: string, name?: string}|null|undefined} */ (party);
  if (!game.user?.isGM) return null;
  const dealt = dealMeals(formation, rations);
  if (!dealt) return null;
  const { rows, actors, bodies, travel, atSea, atWater, fedToday, food, water, burden, day, foodShares, meals } = dealt;

  // What the levels cost, drawn from the packs and vessels.
  const foodDrawn = await spendShares(
    actors,
    foodShares,
    (actor, days) => spendFood(actor, days, { kinds: FOOD_AND_GAME }),
  );
  const waterDrawn = await spendShares(actors, bodies.map((n, i) => (atWater ? 0 : n * (day.water.shares[i] ?? 0) * burden.waterNeed)), spendWater);
  const filled = atWater ? (await refillVessels(formation)).filled.length : 0;
  const sum = (rows) => tidy(rows.reduce((n, r) => n + r.days, 0));

  // The ladder is pure, so the dice are thrown here, one per body.
  const die = thirstDie();
  const cold = coldDie();

  // The exposure hours are declared, not inferred from the march: each row's
  // own, with its fire and its wet (`camp-head.mjs`), read per body below.
  const band = travel.weather?.temperature ?? "";

  // Disease runs are the party's weather, advanced once for the day; a run
  // that comes due is thrown per member.
  const fx = weatherEffects(conditionsOf(travel.weather), { terrain: travel.ground });
  const prior = weatherRunsOf(formation);
  const { runs, due } = advanceWeatherRuns(prior, fx.disease);
  if (formation?.id && JSON.stringify(runs) !== JSON.stringify(prior)) {
    await patchFormation(formation.id, (rec) => {
      rec.travel = { ...rec.travel, weatherRuns: runs };
    });
  }

  const report = [];
  for (const [i, actor] of actors.entries()) {
    // A row of no bodies eats nothing, so no ladder or toll is walked for it.
    if (!bodies[i]) continue;
    const head = headOf(travel.camp.heads[rows[i].member.actorId]);
    const hours = head.hours;
    const meal = meals[i];
    const before = survivalStateOf(actor);
    const thirstRoll = die ? (await new Roll(die).evaluate()).total : null;
    const { held, step } = eatDay(actor, meal, { actors, heat: burden.dehydrationDrain, thirstRoll });

    // The cold runs on its own clock, walked after the day's meal.
    const warm = sheltered(actor, formation);
    let state = step.state;
    let chill = { drain: 0, unrolled: false, worsened: false };
    if (hours > 0) {
      chill = await walkExposure(state, inTheOpen(head, { band, warm, die: cold }));
      state = chill.state;
    }

    const aboard = await settleAboard(rows[i], {
      before, state, atSea, full: meal.food === "full", known: !held.food && !fedToday[i], from: foodDrawn[i].from,
    });
    ({ state } = aboard);
    await writeSurvival(actor, state, step.low);
    // What the sky does to a vessel's crew below decks is the Judge's.
    const toll = rows[i].crew ? {} : await weatherToll(actor, { fx, band, hours, warm, state, dueDiseases: due, edit: edits[keyOf(WEATHER_SAVE, rows[i].member.actorId)] ?? null });
    report.push({
      ...toll,
      actorId: actor.id,
      ...aboard.said,
      meal,
      spent: {
        food: { days: foodDrawn[i].days, from: foodDrawn[i].from },
        water: { days: waterDrawn[i].days, from: waterDrawn[i].from },
      },
      ...(Object.keys(held).length ? { held } : {}),
      nourishment: state.nourishment,
      hydration: state.hydration,
      exposure: state.exposure,
      sheltered: warm,
      drain: step.drain + chill.drain,
      unrolled: step.unrolled || chill.unrolled,
      worsened: step.worsened || chill.worsened,
      eased: step.eased,
      owed: state.conLost,
    });
  }

  // The toll card posts only on a day something was thrown or dealt.
  const sections = tollSections(report);
  if (sections.length) {
    try {
      const message = await postToTable({
        speaker: { alias: loc("toll.speaker") },
        content: renderRollCard({
          title: loc("toll.title"),
          subtitle: formation?.name ?? "",
          sections,
          footnote: loc("toll.footnote"),
        }),
      });
      await addSighting(formation, {
        kind: "weather",
        summary: "toll",
        data: { names: report.filter((r) => r.worsened).map((r) => r.name) },
        messageId: message?.id ?? null,
      });
    } catch (error) {
      console.error(`${MODULE_ID} | the weather's toll could not be posted; the day still ends`, error);
    }
  }

  return {
    report,
    weatherRuns: runs,
    short: day.short,
    food: day.food,
    water: day.water,
    pooled: { food, water },
    spent: { food: sum(foodDrawn), water: sum(waterDrawn) },
    ...(atWater ? { atWater: { filled } } : {}),
    exposure: { band },
    ...(atSea ? { stores: storesLeft(formation, report, { foodOf: foodDaysOf, waterOf: waterDaysOf, waterNeed: burden.waterNeed }) } : {}),
  };
}

/**
 * Whether the party drinks from the water it stands by at the day's end and
 * fills its vessels there. Aboard a vessel only the Judge's own word says so.
 * @param {{camp?: {water?: boolean}}} travel
 * @param {boolean} atSea
 * @returns {boolean}
 */
const drinksHere = (travel, atSea) => automationOn("automateDrinkAtWater") && (atSea ? Boolean(travel.camp?.water) : standingWaterOf(travel));

/**
 * What a day's meals came to, one line each for the night's card: the water
 * found at hand, and every body whose ladder moved or who lost Constitution.
 * @param {{atWater?: {filled: number}, report: {name: string, nourishment: string, hydration: string, exposure: string, worsened: boolean, eased: boolean, drain: number, owed: number}[]}} provisions  `runProvisionDay`'s answer
 * @returns {string[]}
 */
export function toldOf({ atWater, report }) {
  const moved = report.filter(({ worsened, eased, drain }) => worsened || eased || drain > 0).map((row) => {
    const rungs = [NOURISHMENT[row.nourishment], HYDRATION[row.hydration], EXPOSURE[row.exposure]].filter((rung) => rung?.rung > 0);
    const state = (rungs.length > 0 ? rungs : [NOURISHMENT.fed, HYDRATION.watered]).map(({ label }) => game.i18n.localize(label)).join(", ");
    return loc(row.owed > 0 ? "without.toldOwing" : "without.told", { name: row.name, state, lost: row.drain, owed: row.owed });
  });
  return [...(atWater ? [loc("without.atWater", { n: atWater.filled })] : []), ...moved];
}

/** One body's state, for a readout. Never throws on an unprovisioned actor. */
export function survivalStateOf(actor) {
  return survivalOf(actor?.getFlag?.(MODULE_ID, SURVIVAL_FLAG) ?? freshSurvival());
}

/**
 * Set one ladder of a body to a rung by hand (`setRung`), written to the actor
 * as the seat. A body's owner may write its flag, so no Judge-only gate stands
 * here: whether this seat may is the caller's test of the actor's ownership.
 *
 * @param {object} actor
 * @param {"nourishment"|"hydration"} ladder
 * @returns {Promise<object|null>} the state written, or null where the ladder
 *   or the rung is unknown and nothing was written.
 */
export async function setBodyRung(actor, ladder, rung) {
  const next = await changeSurvival(actor, (state) => setRung(state, ladder, rung));
  if (!next) return null;
  if (actor.type === VEHICLE_TYPE) await writeCrewState(actor, next);
  return next;
}
