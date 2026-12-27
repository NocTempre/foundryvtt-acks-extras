/**
 * Feeding a marching order: the group half of survival.
 *
 * [lib/survival.mjs](../lib/survival.mjs) owns what going without DOES to one
 * body. This owns the party half: supply is pooled across the order and dealt
 * out, under the Judge's sharing policy (`even` or `triage`). Pure: it takes
 * counts and returns an allocation; reading packs and writing conditions belong
 * to the caller.
 */
import { containedIn, descriptionOf, stackCountOf } from "../lib/item-model.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { DAYS_PER_WEEK } from "../lib/world-time.mjs";
import { BARREL_PATTERN, MODULE_ID, RATION_PATTERN, WATER_PATTERN } from "./constants.mjs";

/** The kinds of provision an item can be. */
const PROVISION_KINDS = Object.freeze(["food", "water", "hunt"]);

/** Cookbook ids of the imported entries that are food, structure the importer stamps on what it makes. */
const FOOD_IDENTITIES = Object.freeze(["def.equip.rationsIron", "def.equip.rationsStandard"]);

/** Cookbook id of the imported vessel entry (a waterskin, or a wineskin by another name). */
export const VESSEL_IDENTITY = "def.equip.waterskinWineskin";

/** Cookbook id of the imported barrel, which holds water where nothing is packed in it. */
const BARREL_IDENTITY = "def.equip.barrel";

/** Whether something its owner carries is packed inside the item. */
const packed = (item) => [...(item.parent?.items ?? [])].some((i) => containedIn(i) === (item.id ?? item._id));

/** Whether an item its name alone tells of is an empty barrel. */
const barrelByName = (item, stamp, /** @type {string} */ name) => stamp === "" && BARREL_PATTERN.test(name) && !packed(item);

/** Whether an item is an imported barrel of water. */
const holdsWater = (item, stamp) => stamp === BARREL_IDENTITY && pageDays(item, "water") !== null && !packed(item);

/** The number words a name may state a duration's count in: the words of the language, not a page's figures. */
const COUNT_WORDS = Object.freeze({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 });

/**
 * The width below which two pooled figures are the same: a sum of fractions
 * (five fifths of a day) is compared to a need, floored and dealt with it, so
 * float dust never reads as a shortfall.
 */
export const EPSILON = 1e-9;

/** A pooled figure with its float dust rounded off, and never a negative zero. */
export const tidy = (n) => {
  const r = Math.round(Number(n) * 1e9) / 1e9;
  return r === 0 ? 0 : r;
};

/** One module flag, read through the document API or the raw flags a plain object carries. */
export const flagOf = (item, key) => item?.getFlag?.(MODULE_ID, key) ?? item?.flags?.[MODULE_ID]?.[key];

/** A vessel named for wine and not for water holds no water. */
const holdsOnlyWine = (name) => /wine/i.test(name) && !/water/i.test(name);

/** A figure as a finite number, or null for anything unset: `Number(null)` and `Number("")` are 0, which is a figure. */
export const figureOf = (raw) => {
  if (raw === null || raw === undefined || raw === "" || typeof raw === "boolean") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};

/** A size in days: a figure above nothing, or null. */
export const sizeFigure = (raw) => {
  const n = figureOf(raw);
  return n !== null && n > 0 ? n : null;
};

/**
 * The days a duration in an item's own name states: an optional whole count
 * (digits, or a number word one to twelve), then a whole word "week" or "day"
 * ("1 week's iron rations", "Rations (2 weeks)", "Rations (two weeks)", "Day
 * Rations"). A bare "week" is one week. Null when the name states none.
 */
function nameDays(name) {
  const m = /(?:\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*[- ]?\s*)?\b(weeks?|days?)\b/i.exec(name);
  if (!m) return null;
  const count = m[1] ? (/^\d+$/.test(m[1]) ? Number(m[1]) : COUNT_WORDS[m[1].toLowerCase()]) : 1;
  if (!(count > 0)) return null;
  return /^week/i.test(m[2]) ? count * DAYS_PER_WEEK : count;
}

/**
 * The size the import read off the page, in days a unit: a ration's stated
 * duration, or for a vessel one share of the vessels the page counts to a
 * person's day (`perDay`), else what it holds as a fraction of that day (both
 * read in one unit).
 */
export function pageDays(item, kind) {
  const read = flagOf(item, "cookbook")?.read;
  if (!read) return null;
  if (kind === "food") return sizeFigure(read.days);
  if (kind === "water") {
    const perDay = sizeFigure(read.perDay);
    if (perDay !== null) return 1 / perDay;
    const holds = sizeFigure(read.holds?.amount);
    const daily = sizeFigure(read.daily);
    return holds !== null && daily !== null ? holds / daily : null;
  }
  return null;
}

/**
 * What an item is as a provision, or null when it is none.
 *
 * The ONE reader of supply: the camp's forecast, the day's meal and the
 * Supplies press all ask it, so they can never disagree about what is carried.
 *
 * The KIND comes from the first step that answers:
 *
 * 1. `declared`: `flags["acks-extras"].provision = {kind, perUnit, left}`, a
 *    Judge's word, honoured on a good of any type since the item sheet offers
 *    the Provision fieldset wherever one stands. `kind: "none"` declares the
 *    item no provision and ends the search; a kind this reader does not know
 *    is ignored.
 * 2. `foraged`: the flag foraging writes.
 * 3. `imported`: the importer's identity on the item, `cookbook.id` for an
 *    entry made from its described row; a vessel whose printed description
 *    (`descriptionOf`), else its own name, says wine and not water is no water;
 *    a barrel is water where its page's size was read and nothing is packed in it.
 * 4. `name`: a hand-made item with no identity, by whole word only; a barrel
 *    with nothing packed in it.
 *
 * Steps 2 to 4 read goods of type `item` alone, the type the sheet offers the
 * fieldset to without a declaration, so a weapon or armour named like a ration
 * reads as no provision until a Judge declares it one.
 *
 * The SIZE, the days one unit holds, is read apart from the kind, from the
 * first step that answers: a declared `perUnit` (whatever gave the kind), a
 * foraged unit (one person-day), the page (`cookbook.read`: a ration's
 * duration, a vessel's holding over a person's day), a duration in the item's
 * own name. Where none answers the item is UNSIZED: `perUnit` and `days` are
 * null and no figure stands in, so the count leaves it out.
 *
 * A food unit part eaten (`flags["acks-extras"].uses`, days, which `spendFood`
 * keeps) holds that many days fewer, so the forecast and the spend agree. A
 * count at or past the unit's size is stale and leaves its last day.
 * Water is kept as what is left (`provision.left`, days across the stack),
 * clamped to what the stack holds and full where never set. A stack of found
 * water (`isFoundWater`) keeps its days as its quantity, and a `left` stands on
 * it only over a part-day.
 *
 * @returns {{kind: "food"|"water"|"hunt", units: number, perUnit: number|null,
 *   days: number|null, source: "declared"|"foraged"|"imported"|"name",
 *   sized: boolean, sizeSource: "declared"|"foraged"|"page"|"name"|null,
 *   left: number|null}|null}
 *   `units` is the stack count, `perUnit` the days one unit holds, `days` what
 *   the item still holds, `source` where the kind came from, `sizeSource`
 *   where the size did, `left` a water item's days now (null for the rest).
 */
export function provisionOf(item) {
  if (!item) return null;
  const name = String(item.name ?? "");

  let kind = null;
  let source = null;

  const declared = flagOf(item, "provision");
  if (declared?.kind === "none") return null;
  const foraged = flagOf(item, "foraged");
  const stamp = String(flagOf(item, "cookbook")?.id ?? "");
  const told = descriptionOf(item);

  if (PROVISION_KINDS.includes(declared?.kind)) {
    kind = declared.kind;
    source = "declared";
  } else if (item.type !== ITEM_TYPE.item) {
    return null;
  } else if (PROVISION_KINDS.includes(foraged)) {
    kind = foraged;
    source = "foraged";
  } else if (FOOD_IDENTITIES.includes(stamp)) {
    kind = "food";
    source = "imported";
  } else if ((stamp === VESSEL_IDENTITY && !holdsOnlyWine(told || name)) || holdsWater(item, stamp)) {
    kind = "water";
    source = "imported";
  } else if (RATION_PATTERN.test(name)) {
    kind = "food";
    source = "name";
  } else if ((WATER_PATTERN.test(name) || barrelByName(item, stamp, name)) && !holdsOnlyWine(told || name)) {
    kind = "water";
    source = "name";
  }
  if (!kind) return null;

  let perUnit = sizeFigure(declared?.perUnit);
  let sizeSource = perUnit !== null ? "declared" : null;
  if (perUnit === null && source === "foraged") {
    perUnit = 1;
    sizeSource = "foraged";
  }
  if (perUnit === null) {
    perUnit = pageDays(item, kind);
    if (perUnit !== null) sizeSource = "page";
  }
  if (perUnit === null) {
    perUnit = nameDays(name) ?? nameDays(told);
    if (perUnit !== null) sizeSource = "name";
  }

  const held = stackCountOf(item) ?? 0;
  const units = Number.isFinite(held) && held > 0 ? held : 0;
  if (perUnit === null) return { kind, units, perUnit: null, days: null, source, sized: false, sizeSource: null, left: null };

  if (kind === "water") {
    const full = tidy(units * perUnit);
    const stored = figureOf(declared?.left);
    const left = stored === null ? full : Math.min(Math.max(stored, 0), full);
    return { kind, units, perUnit, days: left, source, sized: true, sizeSource, left };
  }
  // Days eaten of the first unit. A figure inside the unit is kept as written,
  // so a part-day portion (what `spendFood` writes) may leave it holding less
  // than a day; one at or past the unit's size is a stale count, and never
  // takes the unit's last day away.
  const used = Math.max(0, Number(flagOf(item, "uses")) || 0);
  const eaten = used < perUnit ? used : Math.max(0, perUnit - 1);
  const days = units > 0 ? tidy(units * perUnit - eaten) : 0;
  return { kind, units, perUnit, days, source, sized: true, sizeSource, left: null };
}

/**
 * Is this item water already found: a stack foraging deposited that still
 * reads as water? Its quantity counts the days found, so it is no container
 * and nothing refills it; drinking lowers the quantity (`spendWater`).
 *
 * @param {object} item
 * @param {object|null} [provision] the item's `provisionOf` reading, where the caller has it
 */
export function isFoundWater(item, provision = provisionOf(item)) {
  return provision?.kind === "water" && flagOf(item, "foraged") === "water";
}

/**
 * Days of provision an actor carries, over the kinds named: `kind` is one of
 * `food`, `water`, `hunt` or a list of them (`foraged` is the older spelling
 * of the same option). Answers `provisionOf` item by item and sums the SIZED
 * items only; an unsized one adds nothing (`unsizedProvisions` names them).
 * The retired name `pattern` is no longer read.
 * @param {object | null} actor
 * @param {{kind?: string | string[] | null, foraged?: string | string[] | null}} [options]
 * @returns {number}
 */
export function daysCarried(actor, { kind = null, foraged = null } = {}) {
  const wanted = [].concat(kind ?? foraged ?? []);
  if (!wanted.length) return 0;
  let days = 0;
  for (const item of actor?.items ?? []) {
    const provision = provisionOf(item);
    if (provision?.sized && wanted.includes(provision.kind)) days += provision.days;
  }
  return tidy(days);
}

/**
 * The items an actor carries that read as the kinds named but have no size, so
 * `daysCarried` leaves them out: `[{item, kind}]`, only those still holding a
 * unit. `kind` is as for `daysCarried`.
 */
export function unsizedProvisions(actor, { kind = null, foraged = null } = {}) {
  const wanted = [].concat(kind ?? foraged ?? []);
  const out = [];
  if (!wanted.length) return out;
  for (const item of actor?.items ?? []) {
    const provision = provisionOf(item);
    if (provision && !provision.sized && provision.units > 0 && wanted.includes(provision.kind)) out.push({ item, kind: provision.kind });
  }
  return out;
}

/** How a shortfall is spread across the order. */
export const SHARE_POLICIES = Object.freeze({
  even: { label: "ACKS-FORMATION.provisions.policy.even" },
  triage: { label: "ACKS-FORMATION.provisions.policy.triage" },
});

/** The world setting naming the policy. */
export const SETTING_SHARE_POLICY = "provisionSharing";

/** The share of a full day's need a dealt level stands for; `scant` has none of its own (`dealProvisions`' `shares`). */
export const LEVEL_SHARE = Object.freeze({ full: 1, half: 0.5, none: 0 });

/**
 * The bodies each row of the order stands for, as `dealProvisions` and its
 * callers take them: a number is that many rows of one body each, a list is the
 * bodies of each row (a stack of several, a row of none). Whole, never negative.
 * @param {number | number[]} mouths
 * @returns {number[]}
 */
const bodiesOf = (mouths) => (Array.isArray(mouths)
  ? mouths.map((n) => Math.max(0, Math.floor(Number(n) || 0)))
  : new Array(Math.max(0, Math.floor(Number(mouths) || 0))).fill(1));

/**
 * The bodies a `bodiesOf` list adds to.
 * @param {number[]} rows
 */
const sumOf = (rows) => rows.reduce((n, b) => n + b, 0);

/**
 * Deal `supply` days of one provision across `mouths`: a number of single
 * bodies, or the bodies each row of the order stands for (`bodiesOf`).
 *
 * Returns a ration level per row in the order given, plus what the pool has
 * left. Levels are survival's own vocabulary, so the result feeds straight into
 * `advanceSurvival`. A pool within `EPSILON` of a need meets it, so five fifths
 * of a day are a whole day. A short pool is shared by the policy. `even` deals
 * every row the same full, half or nothing, the ladder's three levels.
 * `triage` goes down the rows in order and feeds each at its bodies times the
 * need: a row the pool covers takes full, one it cannot cover takes the level
 * its share reaches, rounded down to half or nothing (a single body takes full
 * or nothing), spends what that level stands for and passes the rest on.
 * `fed` is the bodies the levels stand for.
 *
 * With `scant`, water's dealing (RR 276 times a day of some water under half apart
 * from a day of none), a share under half is dealt as `scant` and spent, and a
 * triage row the pool cannot cover takes what is left of it, a single body included.
 * `shares` is the part of its need each row was dealt.
 *
 * @param {{mouths?: number | number[], supply?: unknown, policy?: string, need?: unknown, scant?: boolean}} [opts]
 * @returns {{levels: string[], shares: number[], remaining: number, short: boolean, fed?: number, level?: string}}
 */
export function dealProvisions({ mouths = 0, supply = 0, policy = "even", need = 1, scant = false } = {}) {
  const rows = bodiesOf(mouths);
  const total = sumOf(rows);
  const have = tidy(Math.max(0, Number(supply) || 0));
  const all = { levels: rows.map(() => "full"), shares: rows.map(() => 1) };
  if (!total) return { ...all, remaining: have, short: false };

  // `need` is what ONE body costs today.
  const per = Number(need) > 0 ? Number(need) : 1;
  const wanted = total * per;

  if (have >= wanted - EPSILON) {
    return { ...all, remaining: tidy(Math.max(0, have - wanted)), short: false };
  }

  /**
   * The level a part of a day's need reaches, and how much of that need it spends.
   * @param {number} part
   * @returns {[string, number]}
   */
  const cut = (part) => {
    if (part >= 1 - EPSILON) return ["full", 1];
    if (part >= 0.5 - EPSILON) return ["half", 0.5];
    return scant && part > EPSILON ? ["scant", part] : ["none", 0];
  };

  if (policy === "triage") {
    let pool = have;
    let fed = 0;
    /** @type {Array<[string, number]>} */
    const dealt = rows.map((bodies) => {
      const cost = bodies * per;
      let [level, share] = cut(cost > 0 ? pool / cost : 1);
      if (level === "half" && bodies === 1 && !scant) [level, share] = ["none", 0];
      pool = tidy(Math.max(0, pool - (cost * share)));
      fed += bodies * share;
      return [level, share];
    });
    return { levels: dealt.map(([level]) => level), shares: dealt.map(([, share]) => share), remaining: pool, short: true, fed };
  }

  // Even: everyone takes the same cut, rounded DOWN to a level the ladder recognises.
  const [level, share] = cut(have / total / per);
  return { levels: rows.map(() => level), shares: rows.map(() => share), remaining: tidy(Math.max(0, have - (wanted * share))), short: true, level };
}

/**
 * A day's provisioning for the whole order, both provisions at once.
 *
 * Food and water are dealt independently, each with its own pool and shortfall.
 * `mouths` and `foodMouths` are as `dealProvisions` takes them; `foodMouths` is
 * the rows dealt food (all, by default), the rest were fed already and take no
 * share of it. `food.levels` is then for those rows only, in order, while
 * `water.levels` is for all of them; `meals` pairs the two lists by position,
 * so it is by row only where every row is dealt food.
 */
export function provisionDay({ mouths = 0, foodMouths = mouths, food = 0, water = 0, policy = "even", waterNeed = 1 } = {}) {
  const f = dealProvisions({ mouths: foodMouths, supply: food, policy });
  const w = dealProvisions({ mouths, supply: water, policy, need: waterNeed, scant: true });
  return {
    meals: Array.from({ length: Math.max(f.levels.length, w.levels.length) }, (_, i) => ({
      food: f.levels[i] ?? "none", water: w.levels[i] ?? "none",
    })),
    food: f,
    water: w,
    short: f.short || w.short,
  };
}

/**
 * How many days the order's food and water cover, for the forecast: whole days,
 * a pool within `EPSILON` of a whole day counting as it. `mouths` is as
 * `dealProvisions` takes it; the figure the forecast carries back is the
 * bodies' total.
 */
export function provisionForecast({ mouths = 0, food = 0, water = 0, waterNeed = 1 } = {}) {
  const n = sumOf(bodiesOf(mouths));
  const per = Number(waterNeed) > 0 ? Number(waterNeed) : 1;
  return {
    mouths: n,
    foodDays: n > 0 ? Math.floor(Number(food) / n + EPSILON) : null,
    waterDays: n > 0 ? Math.floor(Number(water) / (n * per) + EPSILON) : null,
    waterNeed: per,
  };
}
