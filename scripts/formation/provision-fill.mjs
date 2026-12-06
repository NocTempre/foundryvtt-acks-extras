/* global game */
/**
 * Food's and water's stores of partial stacks, registered with
 * [lib/stack-fill.mjs](../lib/stack-fill.mjs). Both read what an item holds
 * through `provisionOf` and write through [provision-spend.mjs](./provision-spend.mjs),
 * the one place a ration's days or a vessel's draught leave an item, so a
 * hand-spent day and the Supplies press move the same fields.
 */
import { isGroupActor } from "../lib/group-logic.mjs";
import { getFormationForActor } from "./formation-model.mjs";
import { EPSILON, provisionOf, tidy } from "./provisions.mjs";
import { drawWaterFrom, fedPartOf, markFed, setFoodDays, spendFoodFrom } from "./provision-spend.mjs";

/** The kinds the food source claims: End day's own count of a meal (`FOOD_AND_GAME`), hunted game included. */
const EATEN = Object.freeze(["food", "hunt"]);

/** Where a provision's size came from, as the fill reader names its sources. */
const SIZE_FROM = Object.freeze({ declared: "hand", page: "import", name: "name", foraged: "foraged" });

/** The sized provision reading of an item when it is one of `kinds`, else null. */
const sizedOf = (item, kinds) => {
  const provision = provisionOf(item);
  return provision?.sized && kinds.includes(provision.kind) ? provision : null;
};

/** The page reference a ration's or a vessel's size is printed on, as the item sheet words it. */
const citeOf = (kind) => game.i18n.localize(`ACKS-EQUIPMENT.itemSheet.provision.cite.${kind === "water" ? "water" : "food"}`);

/**
 * What a provision stack holds in days: `left` against its units' worth. An
 * empty stack reads one unit wide, as an empty bundle of ammunition does.
 */
function readDays(provision, left) {
  const bundles = Math.max(1, provision.units);
  return {
    left,
    of: tidy(bundles * provision.perUnit),
    unit: "days",
    per: provision.perUnit,
    bundles,
    from: SIZE_FROM[provision.sizeSource] ?? "hand",
    cite: citeOf(provision.kind),
  };
}

/** The unsized reading of an item when it is one of `kinds`: a provision this store would count if it stated a size. */
const unsizedIn = (item, kinds) => {
  const provision = provisionOf(item);
  return provision && !provision.sized && kinds.includes(provision.kind) ? { cite: citeOf(provision.kind) } : null;
};

/**
 * A day eaten by hand is the member's meal for the formation's day, up to one:
 * the mark the Supplies press writes, so End day does not feed them again for
 * a day they ate. A member is found through the formation's own lookup
 * (`getFormationForActor`). A stack of bodies (a group actor) has no one
 * body's day to mark, and an actor in no formation has no day to count.
 */
async function countAsMeal(actor, days) {
  if (!actor || isGroupActor(actor) || !(days > EPSILON)) return;
  const formation = getFormationForActor(actor.id);
  if (!formation) return;
  await markFed(actor, formation, Math.min(1, fedPartOf(actor, formation) + days));
}

/**
 * The food source. It claims a sized ration, game included: End day counts both
 * as a meal, so a day eaten by hand of either is one. `left` is the days the
 * stack still holds (`provision.days`), `of` its units' worth. It pools: days
 * poured in raise the units and take the part-eaten mark off the top one. Days
 * moved to another row (`moved`) are no meal.
 * @type {import("../lib/stack-fill.mjs").FillSource}
 */
export const foodFillSource = Object.freeze({
  id: "food",
  claims: (item) => !!sizedOf(item, EATEN),
  read(item) {
    const provision = sizedOf(item, EATEN);
    return provision ? readDays(provision, provision.days) : null;
  },
  unsized: (item) => unsizedIn(item, EATEN),
  async spend(item, days, { moved = false } = {}) {
    const { take, left } = await spendFoodFrom(item, days);
    if (!moved) await countAsMeal(item.actor, take);
    return left;
  },
  async pool(item, days) {
    const provision = sizedOf(item, EATEN);
    if (!provision) return 0;
    const left = tidy(provision.days + Math.max(0, Number(days) || 0));
    await setFoodDays(item, provision, left);
    return left;
  },
});

/**
 * The water source. It claims a sized vessel or stack of found water; `left` is
 * `provision.left`. It never pools: a waterskin is refilled (`refillActor`),
 * not merged into another.
 * @type {import("../lib/stack-fill.mjs").FillSource}
 */
export const waterFillSource = Object.freeze({
  id: "water",
  claims: (item) => !!sizedOf(item, ["water"]),
  read(item) {
    const provision = sizedOf(item, ["water"]);
    return provision ? readDays(provision, provision.left) : null;
  },
  unsized: (item) => unsizedIn(item, ["water"]),
  async spend(item, days) {
    return (await drawWaterFrom(item, days)).left;
  },
  pool: null,
});
