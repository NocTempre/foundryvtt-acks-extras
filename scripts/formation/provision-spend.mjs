/**
 * Spending what a pack holds: the one consumer of food and the one draw of
 * water.
 *
 * [provisions.mjs](./provisions.mjs) reads what an item is and deals the pool;
 * this takes the days dealt back out of the items, so the Supplies press and
 * End day ([provision-day.mjs](./provision-day.mjs)) spend through one function
 * and nothing is spent twice. Food leaves a pack as units (a stack's quantity)
 * and part-units (the `uses` flag, in days); water stays in its vessels as
 * what is left (`provision.left`, days across the stack), except found water,
 * which leaves as units like food. Only SIZED items are
 * touched: an item with no size is left as it is.
 */
import { MODULE_ID } from "./constants.mjs";
import { unset } from "../lib/util.mjs";
import { quantityOf } from "../lib/storage-logic.mjs";
import { EPSILON, figureOf, flagOf, isFoundWater, provisionOf, tidy } from "./provisions.mjs";
import { isFresh } from "./fresh-food.mjs";

/**
 * The actor flag recording what the Supplies press gave a member:
 * `{formation, day, days}`, the formation's id, its End-day counter (`fedDayOf`)
 * and the days of food spent, up to one. A stack's `days` is the share of its
 * day that each of its bodies has had. Read it through `fedPartOf`.
 */
export const FED_FLAG = "fedOn";

/**
 * The day a formation is in, for `FED_FLAG`: its End-day counter, which only
 * End day advances. The press writes it and End day compares it, so a member
 * fed once is not fed again for the same day however the clock has moved. The
 * counter alone does not name a party, so the mark carries the formation too.
 */
export const fedDayOf = (formation) => Number(formation?.travel?.dayCount) || 0;

/** The formation id as the mark stores it; a formation with no id is the empty key. */
const fedKey = (formation) => String(formation?.id ?? "");

/**
 * The days of food the Supplies press has given a member for the day a
 * formation is closing: 0 to 1, and 0 where the mark names another formation or
 * another day. A whole day is 1 (within `EPSILON`).
 *
 * @param {object} actor
 * @param {object} formation the formation being fed or closed
 * @returns {number}
 */
export function fedPartOf(actor, formation) {
  const mark = actor?.getFlag?.(MODULE_ID, FED_FLAG);
  const day = fedDayOf(formation);
  // A bare number is a whole day for that counter, in any formation.
  if (typeof mark === "number") return mark === day ? 1 : 0;
  if (!mark || typeof mark !== "object") return 0;
  if (mark.formation !== fedKey(formation) || Number(mark.day) !== day) return 0;
  return Math.min(1, Math.max(0, Number(mark.days) || 0));
}

/**
 * Record on a member that the press has given `days` of food for the day the
 * formation is in. `days` is the whole of today's part, the earlier press's
 * included, and is held to one day.
 */
export async function markFed(actor, formation, days) {
  await actor.setFlag(MODULE_ID, FED_FLAG, {
    formation: fedKey(formation),
    day: fedDayOf(formation),
    days: Math.min(1, tidy(Math.max(0, Number(days) || 0))),
  });
}

/** What the press spends: food and nothing else. */
const FOOD_ONLY = Object.freeze(["food"]);

/** What End day spends: the food it counts, hunted game included. */
export const FOOD_AND_GAME = Object.freeze(["food", "hunt"]);

/** The sized, non-empty items of one reading a unit worth the fewest days first. */
function drawable(actor, kinds, holds) {
  const out = [];
  for (const item of actor?.items ?? []) {
    const provision = provisionOf(item);
    if (provision?.sized && kinds.includes(provision.kind) && provision.units > 0 && holds(provision) > EPSILON) out.push({ item, provision });
  }
  // `sort` is stable, so equal units keep the order the pack lists them in.
  return out.sort((a, b) => a.provision.perUnit - b.provision.perUnit);
}

/**
 * How a sized food stack stands holding `left` days: its quantity is the units
 * still holding any, and the days eaten off the top unit are the difference.
 * An empty stack holds no units and has eaten none.
 */
function foodAt(provision, left) {
  const units = left <= EPSILON ? 0 : Math.ceil(left / provision.perUnit - EPSILON);
  return { units, eaten: units === 0 ? 0 : tidy(units * provision.perUnit - left) };
}

/**
 * Write a sized food stack down or up to `left` days: the quantity to the
 * units still holding any and the `uses` flag to the days eaten off the top
 * unit. Only what differs is written, and an emptied stack stays in the pack.
 * The one write of a food stack's days, for the spend and for pooling.
 *
 * @param {object} item
 * @param {object} provision the item's `provisionOf` reading, sized
 * @param {number} left days the stack is to hold
 * @returns {Promise<{units: number, eaten: number}>} the stack's units and the days eaten of its top unit
 */
export async function setFoodDays(item, provision, left) {
  const { units, eaten } = foodAt(provision, left);
  const patch = {};
  if (units !== provision.units) patch[quantityOf(item).path] = units;
  if (eaten !== (Number(flagOf(item, "uses")) || 0)) patch[`flags.${MODULE_ID}.uses`] = eaten;
  if (Object.keys(patch).length) await item.update(patch);
  return { units, eaten };
}

/**
 * Spend `days` from one sized food item, held to what it holds: its units, and
 * the days eaten off the top one, drop as `spendFood` deals them. An unsized
 * item, or one asked for nothing, is left as it is.
 *
 * @param {object} item
 * @param {number} days
 * @param {object|null} [provision] the item's `provisionOf` reading, where the caller has it
 * @returns {Promise<{take: number, left: number, eaten: number}>} the days taken, the days now
 *   held, and the days of the top unit used (0 where the unit was finished)
 */
export async function spendFoodFrom(item, days, provision = provisionOf(item)) {
  const held = provision?.sized ? provision.days : 0;
  const take = Math.min(Math.max(0, Number(days) || 0), held);
  if (!(take > 0)) return { take: 0, left: held, eaten: provision?.sized ? foodAt(provision, held).eaten : 0 };
  const left = tidy(held - take);
  const { eaten } = await setFoodDays(item, provision, left);
  return { take, left, eaten };
}

/**
 * Spend `days` (fractional where a half portion is dealt) from an actor's sized
 * food, the unit worth the fewest days first, so a day's ration goes before a
 * week's. A multi-day unit keeps what is part-eaten as the days used in its
 * `uses` flag, and the stack's quantity drops when a unit is used up; an
 * emptied stack stays in the pack. An unsized item is never touched.
 *
 * @param {object} actor
 * @param {number} days
 * @param {{kinds?: string[]}} [options] the provision kinds drawn on, `food` only by default
 * @returns {Promise<{spent: number, short: number, from: Array<{item: object, name: string, days: number, perUnit: number, eaten: number, fresh: boolean}>}>}
 *   `spent` is the days taken, `short` what the pack could not give, and each
 *   `from` row an item drawn on: `eaten` is the days of its current unit used
 *   (0 where the unit was finished).
 */
export async function spendFood(actor, days, { kinds = FOOD_ONLY } = {}) {
  const asked = Math.max(0, Number(days) || 0);
  let owed = asked;
  const from = [];
  for (const { item, provision } of drawable(actor, kinds, (p) => p.days)) {
    if (owed <= EPSILON) break;
    const { take, eaten } = await spendFoodFrom(item, owed, provision);
    owed = tidy(owed - take);
    from.push({ item, name: item.name, days: take, perUnit: provision.perUnit, eaten, fresh: isFresh(item) });
  }
  return { spent: tidy(asked - owed), short: owed, from };
}

/**
 * Write a stack of found water down to `left` days: its quantity is the units
 * still holding any, as food's is, and a part-day is held as `provision.left`
 * over the last unit. A whole count leaves no `left` standing.
 */
async function drawFoundWater(item, provision, left) {
  const units = left <= EPSILON ? 0 : Math.ceil(left / provision.perUnit - EPSILON);
  const leftPath = `flags.${MODULE_ID}.provision.left`;
  const standing = figureOf(flagOf(item, "provision")?.left);
  const part = tidy(units * provision.perUnit - left) > EPSILON;
  const patch = {};
  if (units !== provision.units) patch[quantityOf(item).path] = units;
  if (part) {
    if (standing !== left) patch[leftPath] = left;
  } else if (standing !== null) patch[leftPath] = unset();
  if (Object.keys(patch).length) await item.update(patch);
}

/**
 * Draw `days` from one sized water item, held to what it holds: a vessel's
 * `provision.left` drops, found water's quantity does (`drawFoundWater`). The
 * write merges into the item's own `provision` flag, so a declared kind or size
 * is kept. An unsized item, or one asked for nothing, is left as it is.
 *
 * @param {object} item
 * @param {number} days
 * @param {object|null} [provision] the item's `provisionOf` reading, where the caller has it
 * @returns {Promise<{take: number, left: number}>} the days drawn and the days now held
 */
export async function drawWaterFrom(item, days, provision = provisionOf(item)) {
  const held = provision?.sized ? provision.left : 0;
  const take = Math.min(Math.max(0, Number(days) || 0), held);
  if (!(take > 0)) return { take: 0, left: held };
  const declared = flagOf(item, "provision");
  const left = Math.max(0, tidy(held - take));
  if (isFoundWater(item, provision)) await drawFoundWater(item, provision, left);
  else {
    await item.setFlag(MODULE_ID, "provision", {
      ...(declared && typeof declared === "object" ? declared : {}),
      left,
    });
  }
  return { take, left };
}

/**
 * Spend `days` from an actor's sized water, vessel by vessel in the pack's
 * order. A vessel's `provision.left` drops by what is drawn and never below
 * empty; an emptied vessel stays in the pack with its quantity unchanged. The
 * write merges into the item's own `provision` flag, so a declared kind or
 * size is kept. Found water is no vessel: its quantity drops by the days drawn
 * (`drawFoundWater`), and an emptied stack stays in the pack at none.
 *
 * @param {object} actor
 * @param {number} days
 * @returns {Promise<{spent: number, short: number, from: Array<{item: object, name: string, days: number}>}>}
 *   as `spendFood`, without the unit fields.
 */
export async function spendWater(actor, days) {
  const asked = Math.max(0, Number(days) || 0);
  let owed = asked;
  const from = [];
  for (const { item, provision } of drawable(actor, ["water"], (p) => p.left)) {
    if (owed <= EPSILON) break;
    const { take } = await drawWaterFrom(item, owed, provision);
    owed = tidy(owed - take);
    from.push({ item, name: item.name, days: take });
  }
  return { spent: tidy(asked - owed), short: owed, from };
}

/**
 * One draw as a row keeps it: what was drawn, whose it was, and for food whether it was fresh.
 * @param {unknown} drawn
 * @param {unknown} owner
 * @returns {{name: string, owner: string, days: number, fresh?: boolean}}
 */
function drawnFrom(drawn, owner) {
  const { name, days, fresh } = /** @type {{name: string, days: number, fresh?: boolean}} */ (drawn);
  return { name, owner: /** @type {{name?: string} | undefined} */ (owner)?.name ?? "", days, ...(fresh === undefined ? {} : { fresh }) };
}

/**
 * Spend one share of days for each of several actors: each share is drawn from
 * its own actor's pack first, then what is left owing from the rest of the
 * order's, in the order given. The shares are the pool dealt out, so the total
 * drawn is the total dealt.
 *
 * @param {object[]} actors the order, in member order
 * @param {number[]} shares days owed for each actor, by position
 * @param {(actor: object, days: number) => Promise<{spent: number, from: object[]}>} spend `spendFood` or `spendWater`, bound
 * @returns {Promise<Array<{days: number, short: number, from: Array<{name: string, owner: string, days: number, fresh?: boolean}>}>>}
 *   per actor, by position: the days drawn for it, what stayed owing, and the
 *   items it was drawn from, with whose pack each sat in.
 */
export async function spendShares(actors, shares, spend) {
  const rows = actors.map(() => ({ days: 0, short: 0, from: [] }));
  const owed = actors.map((_, i) => Math.max(0, Number(shares[i]) || 0));
  const draw = async (i, j) => {
    if (owed[i] <= EPSILON) return;
    const got = await spend(actors[j], owed[i]);
    owed[i] = tidy(owed[i] - got.spent);
    rows[i].days = tidy(rows[i].days + got.spent);
    for (const f of got.from) rows[i].from.push(drawnFrom(f, actors[j]));
  };
  for (let i = 0; i < actors.length; i++) await draw(i, i);
  for (let i = 0; i < actors.length; i++) {
    for (let j = 0; j < actors.length; j++) if (j !== i) await draw(i, j);
  }
  owed.forEach((n, i) => { rows[i].short = n; });
  return rows;
}

/**
 * Fill every sized vessel an actor carries. What is left is unset, which reads
 * as full and follows the stack's size, so a vessel added later reads full too.
 * A vessel with no size is skipped, since what full is for it is not known.
 * Found water is water already found and no vessel, so it is passed over and
 * counts in neither list.
 *
 * @returns {Promise<{filled: object[], skipped: object[]}>} the vessels filled and the unsized ones skipped
 */
export async function refillActor(actor) {
  const filled = [];
  const skipped = [];
  for (const item of actor?.items ?? []) {
    const provision = provisionOf(item);
    if (provision?.kind !== "water" || !(provision.units > 0) || isFoundWater(item, provision)) continue;
    if (!provision.sized) {
      skipped.push(item);
      continue;
    }
    if (figureOf(flagOf(item, "provision")?.left) !== null) {
      await item.update({ [`flags.${MODULE_ID}.provision.left`]: unset() });
    }
    filled.push(item);
  }
  return { filled, skipped };
}
