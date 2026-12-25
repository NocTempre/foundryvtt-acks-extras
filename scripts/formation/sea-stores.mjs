// @ts-check
/* global game */
/**
 * Who eats aboard a vessel (RR p. 321): the party's own mouths, and everyone
 * else she carries as one row under her name, fed from the same stores. Her row
 * keeps its hunger, thirst and scurvy on the vessel, and what it comes to is
 * her crew's state, which her speed reads.
 */
import { mouthsOf, vesselOf } from "./formation-model.mjs";
import { occupantsOf } from "../vehicles/occupants.mjs";
import { LEVEL_SHARE, provisionForecast } from "./provisions.mjs";
import { advanceScurvy } from "../lib/scurvy.mjs";
import { rowsOf } from "../lib/sheet-rows.mjs";

/** @typedef {import("../lib/survival.mjs").SurvivalState} SurvivalState */
/** @typedef {{id: string, name: string, type: string, isOwner?: boolean, items: Iterable<object>, system: {crew?: {roles?: {aboard?: number}[]}, cargo?: {passengers?: number}}, update: (data: object) => Promise<unknown>, setFlag: (scope: string, key: string, value: unknown) => Promise<unknown>}} Ship */
/** @typedef {{member: {actorId: string}, actor: Ship | null, bodies: number, crew?: boolean}} Meal A row that eats; `crew` marks the vessel's own. */

/**
 * The vessel the whole party is aboard, null for none.
 * @param {unknown} formation
 * @returns {Ship | null}
 */
const shipOf = (formation) => /** @type {Ship | null} */ (/** @type {unknown} */ (vesselOf(formation)));

/**
 * The people a vessel carries, her typed counts apart: who sits at a station or rides.
 * @param {Ship} ship
 * @returns {{id: string, bodies: number}[]}
 */
function peopleOn(ship) {
  const people = /** @type {{id: string, role: string, bodies?: number}[]} */ (occupantsOf(/** @type {never} */ (ship)));
  return people.filter(({ role }) => role === "crew" || role === "passenger").map(({ id, bodies }) => ({ id, bodies: bodies ?? 1 }));
}

/**
 * The world actors aboard her who are none of the party.
 * @param {unknown} formation
 * @returns {string[]}
 */
function strangersAboard(formation) {
  const ship = shipOf(formation);
  if (!ship) return [];
  const party = new Set(/** @type {Meal[]} */ (mouthsOf(formation).rows).map(({ member }) => member.actorId));
  return peopleOn(ship).map(({ id }) => id).filter((id) => !party.has(id));
}

/**
 * The mouths a day feeds: the party's (`mouthsOf`), and aboard a vessel one row
 * for everyone else she carries, whose stores feed the order as any pack does.
 * @param {unknown} formation
 * @returns {{total: number, rows: Meal[]}}
 */
export function mealsOf(formation) {
  const { rows, total } = /** @type {{rows: Meal[], total: number}} */ (mouthsOf(formation));
  const ship = shipOf(formation);
  if (!ship) return { rows, total };
  const strangers = new Set(strangersAboard(formation));
  const named = peopleOn(ship).filter(({ id }) => strangers.has(id)).reduce((sum, { bodies }) => sum + bodies, 0);
  const typed = /** @type {{aboard?: unknown}[]} */ (rowsOf(ship.system.crew?.roles)).reduce((sum, { aboard }) => sum + (Number(aboard) || 0), 0);
  const bodies = named + typed + Math.max(0, Number(ship.system.cargo?.passengers) || 0);
  const others = rows.filter(({ actor }) => actor?.id !== ship.id);
  return { rows: [...others, { member: { actorId: ship.id }, actor: ship, bodies, crew: true }], total: total + bodies };
}

/**
 * What a row that eats is called.
 * @param {unknown} row  a `Meal`
 * @returns {string}
 */
export function mealName(row) {
  const { actor, crew } = /** @type {Meal} */ (row);
  return crew ? game.i18n.format("ACKS-FORMATION.sea.crewOf", { ship: actor?.name ?? "" }) : actor?.name ?? "";
}

/**
 * Set a vessel's crew state from where its hunger and thirst stand (RR p. 321).
 * @param {{update: (data: object) => Promise<unknown>}} ship
 * @param {Pick<SurvivalState, "nourishment" | "hydration">} state
 */
export async function writeCrewState(ship, { nourishment, hydration }) {
  const starving = nourishment === "starving" || hydration === "dehydrated";
  await ship.update({ "system.condition": { underfed: nourishment === "underfed", starving } });
}

/**
 * What a cut ration leaves of a pool: the part of the day's need the mouths are allowed.
 * @param {number} pool
 * @param {number[]} mouths
 * @param {unknown} level  a ration level, or none said
 * @param {number} [need]
 * @returns {number}
 */
export function rationed(pool, mouths, level, need = 1) {
  const share = Object.entries(LEVEL_SHARE).find(([key]) => key === level)?.[1];
  return share === undefined ? pool : Math.min(pool, mouths.reduce((sum, n) => sum + n, 0) * need * share);
}

/** @typedef {{name: string, crew: boolean, scurvy: number, staleDays: number, befell: string[]}} Told What a meal's report says of a body; `befell` the calamities the day began. */

/**
 * The calamities a day began for a body (RR p. 321): a rung newly reached, or points newly lost.
 * @param {SurvivalState} before
 * @param {SurvivalState} after
 * @param {number} taken
 * @returns {string[]}
 */
const befellOf = (before, after, taken) => [
  ...(after.nourishment === "starving" && before.nourishment !== "starving" ? ["starving"] : []),
  ...(after.hydration === "dehydrated" && before.hydration !== "dehydrated" ? ["dehydrated"] : []),
  ...(taken > 0 ? ["scurvy"] : []),
];

/**
 * Settle a body's day past its meal: its count toward scurvy, and for a vessel's
 * crew the state her speed reads.
 * @param {Meal} row
 * @param {{before: SurvivalState, state: SurvivalState, atSea: boolean, full: boolean, known: boolean, from: {fresh?: boolean}[]}} day
 *   `full` a full ration, `known` false where what was eaten is not
 * @returns {Promise<{state: SurvivalState, said: Told}>}
 */
export async function settleAboard(row, { before, state: fed, atSea, full, known, from }) {
  const fresh = full && from.length > 0 && from.every((drawn) => drawn.fresh);
  const { state, taken } = advanceScurvy(fed, { fresh: known ? fresh : null, atSea });
  const changed = state.nourishment !== before.nourishment || state.hydration !== before.hydration;
  if (row.crew && row.actor && changed) await writeCrewState(row.actor, state);
  return { state, said: { name: mealName(row), crew: row.crew ?? false, scurvy: taken, staleDays: state.staleDays, befell: befellOf(before, state, taken) } };
}

/**
 * The voyage's stores after a day's meals, and the rows it was a calamity for.
 * @param {unknown} formation
 * @param {(Told & {actorId: string})[]} report
 * @param {{foodOf: (actor: Ship) => number, waterOf: (actor: Ship) => number, waterNeed: number}} by  how a pack's days are read
 */
export function storesLeft(formation, report, { foodOf, waterOf, waterNeed }) {
  const { rows, total } = mealsOf(formation);
  const pooled = (/** @type {(actor: Ship) => number} */ days) => rows.reduce((sum, { actor }) => sum + (actor ? days(actor) : 0), 0);
  const { foodDays, waterDays } = provisionForecast({ mouths: /** @type {never} */ (rows.map(({ bodies }) => bodies)), food: pooled(foodOf), water: pooled(waterOf), waterNeed });
  const calamities = report.filter(({ befell }) => befell.length > 0)
    .map(({ name, befell, scurvy, crew, actorId }) => ({ name, kinds: befell, scurvy, crew, actors: crew ? strangersAboard(formation) : [actorId] }));
  return { mouths: total, foodDays, waterDays, staleDays: Math.max(0, ...report.map(({ staleDays }) => staleDays)), calamities };
}

/**
 * The stores a day's provisioning left, as the finished day's log keeps them; nothing for a day ashore.
 * @param {unknown} provisions  `runProvisionDay`'s answer
 * @returns {{stores?: ReturnType<typeof storesLeft>}}
 */
export function storesTold(provisions) {
  const { stores } = /** @type {{stores?: ReturnType<typeof storesLeft>}} */ (provisions);
  return stores ? { stores } : {};
}
