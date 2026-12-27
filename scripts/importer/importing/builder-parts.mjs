// @ts-check
/**
 * The class builder's parts beside its category ladders, put together from the
 * raw tables of `books/jj/table-extractions.mjs` by the place a figure stands
 * in; a figure that did not read is null and its part is left out.
 */
import { MODULE_ID } from "../../lib/constants.mjs";
import { wordOf } from "../../lib/words.mjs";
import { slugLabel } from "../table-extract.mjs";
import { refForPrintedName } from "./abilities.mjs";

/** @typedef {Record<string, unknown>} Cells one row of a raw table */
/** @typedef {Record<string, Cells | undefined>} RawTables the raw tables of the builder document, by key */
/** @typedef {{count: number, atLevel: number}} Picks a count of picks at a class level */

/**
 * @param {unknown} v
 * @returns {number | null}
 */
const whole = (v) => (typeof v === "number" && Number.isInteger(v) ? v : null);

/**
 * A cell read as its words, "" where it read nothing or a figure.
 * @param {unknown} v
 * @returns {string}
 */
const words = (v) => (typeof v === "string" ? v : "");

/**
 * The rows a raw table read, in the page's order.
 * @param {Cells | undefined} table
 * @returns {[string, Cells][]}
 */
const rowsOf = (table) =>
  /** @type {[string, Cells][]} */ (Object.entries(table ?? {})).filter(([, row]) => !("__missing" in row));

/** The class level picks taken when the class is made stand at. */
const FIRST_LEVEL = 1;

/**
 * What a line of the trades gives, by where its figures stand: a count, the
 * level it opens at, then either more levels of the same count or a second
 * count with its own level.
 * @param {Cells} row
 * @returns {Picks[]}
 */
function gained(row) {
  const [count, first, next, second, third, last] = [row["gain0"], row["gain3"], row["gain4"], row["gain5"], row["gain6"], row["gain8"]].map(whole);
  if (typeof count !== "number" || typeof first !== "number") return [];
  const picks = [first, next, third].flatMap((level) => (typeof level === "number" ? [{ count, atLevel: level }] : []));
  return typeof second === "number" && typeof last === "number" ? [...picks, { count: second, atLevel: last }] : picks;
}

/**
 * The trades of picks at one level for picks at later ones (JJ 306).
 * @param {RawTables} raw
 * @returns {{key: string, spend: Picks, gain: Picks[]}[]}
 */
export function powerTrades(raw) {
  return rowsOf(raw["powerTradesRaw"]).flatMap(([key, row]) => {
    const count = whole(row["spend0"]);
    const gain = gained(row);
    return count === null || !gain.length ? [] : [{ key, spend: { count, atLevel: whole(row["spend3"]) ?? FIRST_LEVEL }, gain }];
  });
}

/**
 * The strongholds a custom class may take (JJ 298): the name and followers as
 * printed, the least it is worth, and the value of a category or of a race each asks for.
 * @param {RawTables} raw
 * @returns {{key: string, label: string, minimum: number | null, followers: string, needs: {of: string, from: number}[]}[]}
 */
export function strongholds(raw) {
  return rowsOf(raw["strongholdsRaw"]).map(([key, row]) => ({
    key,
    label: words(row["label"]),
    minimum: whole(row["minimum"]),
    followers: words(row["followers"]),
    needs: ["1", "2"].flatMap((nth) => {
      const least = whole(row[`from${nth}`]);
      const of = words(row[`need${nth}`]).toLowerCase();
      return of && least !== null ? [{ of, from: least }] : [];
    }),
  }));
}

/**
 * The budget's figures from these pages: the value a category counts from for
 * magic items and for key attributes, the stronghold that brings a power, what a
 * threshold is times the one before it (JJ 298), and the smallest hit die (JJ 302).
 * @param {RawTables} raw
 * @returns {{itemsFrom?: number, keysFrom?: number, xpGrowth?: number, leastDie?: number, strongholdPower?: {stronghold: string, atLevel: number}}}
 */
export function budgetParts(raw) {
  const itemsFrom = whole(raw["categoryAccess"]?.["itemsFrom"]);
  const keysFrom = whole(raw["categoryAccess"]?.["keysFrom"]);
  const atLevel = whole(raw["strongholdPower"]?.["atLevel"]);
  const xpGrowth = whole(raw["xpRules"]?.["growth"]);
  const leastDie = whole(raw["halflingLimits"]?.["dieLeast"]);
  const stronghold = slugLabel(raw["strongholdPower"]?.["stronghold"]);
  return {
    ...(itemsFrom === null ? {} : { itemsFrom }),
    ...(keysFrom === null ? {} : { keysFrom }),
    ...(xpGrowth === null ? {} : { xpGrowth }),
    ...(leastDie === null ? {} : { leastDie }),
    ...(atLevel === null || !stronghold ? {} : { strongholdPower: { stronghold, atLevel } }),
  };
}

/** The percent sign's base. */
const PERCENT = 100;

/**
 * The arcane values above the whole grid, which only a racial value stacked on
 * it reaches (JJ 301): each runs the grid's slots raised by its percent. They
 * are never bought, so they carry no cost.
 * @param {RawTables} raw
 * @returns {{value: number, cost: null, fraction: number}[]}
 */
export function arcanePastWhole(raw) {
  return Object.entries(raw["arcaneBoost"] ?? {}).flatMap(([key, percent]) => {
    const more = whole(percent);
    return more === null ? [] : [{ value: Number(key.slice(1)), cost: null, fraction: 1 + more / PERCENT }];
  });
}

/** The scores a people's floor over every attribute names. */
const EVERY_ATTRIBUTE = Object.freeze(["str", "int", "wis", "dex", "con", "cha"]);

/**
 * The race fields a people's own limits set (`<key>Limits`): attribute floors,
 * how many sizes its hit die moves, the build points a category may take, and
 * the category its racial value stands in for. A field its page does not state is absent.
 * @param {Cells | undefined} limits
 * @returns {{minimumAttributes?: {attr: string, min: number}[], hitDieSteps?: number, categoryLimits?: {category: string, max: number}[], stacksWith?: string}}
 */
function raceLimits(limits) {
  if (!limits) return {};
  const every = whole(limits["every"]);
  const floors = EVERY_ATTRIBUTE.flatMap((attr) => {
    const min = every ?? whole(limits[attr]);
    return min === null ? [] : [{ attr, min }];
  });
  const smaller = whole(limits["dieSmaller"]);
  const most = whole(limits["fightingMost"]);
  const word = (/** @type {string} */ key) => words(limits[key]).toLowerCase();
  const barred = [word("noPoints"), word("standsFor")].filter(Boolean).map((category) => ({ category, max: 0 }));
  const categoryLimits = [...(most === null ? [] : [{ category: "fighting", max: most }]), ...barred];
  return {
    ...(floors.length ? { minimumAttributes: floors } : {}),
    ...(smaller === null ? {} : { hitDieSteps: -smaller }),
    ...(categoryLimits.length ? { categoryLimits } : {}),
    ...(word("standsFor") ? { stacksWith: word("standsFor") } : {}),
  };
}

/** @typedef {{type?: string, uuid?: string, flags?: Record<string, {cookbook?: {id?: string}} | undefined>}} NamedItem an imported item, as a name answers to it */

/**
 * The ref a printed power name answers to: the world's ability of that name,
 * else the register's id; null for a name neither holds.
 * @param {string} name
 * @param {Map<string, NamedItem>} byName imported items by lower-cased name
 * @returns {string | null}
 */
function powerRef(name, byName) {
  const item = byName.get(name.toLowerCase());
  if (item?.type === "ability") return item.flags?.[MODULE_ID]?.cookbook?.id ?? `uuid:${item.uuid}`;
  return /** @type {string | null} */ (refForPrintedName(name));
}

/** The tables a people's ladder is read in where its page states a rung to a paragraph, `cost<n>` and `die<n>` to a rung. */
const RUNG_TABLES = Object.freeze(["Rungs", "RungsMore", "RungsLast"]);
/** The rungs a people's ladder can hold, as those tables number them. */
const RUNGS = Object.freeze(["0", "1", "2", "3", "4"]);

/**
 * A ladder stated in paragraphs, as the rows a ladder table reads: each rung under the people's word, with the sizes
 * it moves the hit die and the power its paragraph is imported as. Null where no paragraph was read.
 * @param {RawTables} raw
 * @param {string} key
 * @returns {Record<string, {label: string, cost: number | null, die: number | null, powers: string[]}> | null}
 */
export function statedLadder(raw, key) {
  const said = new Map(RUNG_TABLES.flatMap((table) => Object.entries(raw[`${key}${table}`] ?? {})));
  const rungs = RUNGS.filter((n) => said.has(`cost${n}`));
  const people = wordOf(`ACKS-IMPORTER.people.${key}`);
  return rungs.length ? Object.fromEntries(rungs.map((n) => [n, { label: `${people} ${n}`, cost: whole(said.get(`cost${n}`)), die: whole(said.get(`die${n}`)), powers: [`def.power.${key}${n}`] }])) : null;
}

/**
 * The race fields read off a people's own page: its ladder, the powers every
 * class of it has on the first rung, and its limits. A power no entry answers
 * to is named in that rung's note.
 * @param {RawTables} raw
 * @param {unknown} race the people as its own table reads
 * @param {unknown} items imported items by lower-cased name
 * @returns {{values: object[]} & ReturnType<typeof raceLimits>}
 */
export function raceFields(raw, race, items) {
  const { key, values } = /** @type {{key: string, values: {value: number, label: string, xpCost: number | null}[]}} */ (race);
  const stated = statedLadder(raw, key) ?? {};
  const byName = /** @type {Map<string, NamedItem>} */ (items);
  const listed = [`${key}Powers`, `${key}PowersMore`].flatMap((table) => /** @type {{label?: string}[] | undefined} */ (raw[table]?.["powers"]) ?? []);
  const names = listed.flatMap(({ label }) => label ?? []).filter(Boolean).map((name) => ({ name, ref: powerRef(name, byName) }));
  const base = { powers: names.flatMap(({ ref }) => ref ?? []), note: names.filter(({ ref }) => !ref).map(({ name }) => name).join(", ") };
  return {
    values: values.map(({ value, label, xpCost }) => {
      const { die = null, powers = [] } = stated[value] ?? {};
      return { value, label, xpCost, maxLevel: null, ...(die === null ? {} : { hitDieSteps: die }), ...(value === 0 ? { ...base, powers: [...base.powers, ...powers] } : { powers, note: "" }) };
    }),
    ...raceLimits(raw[`${key}Limits`]),
  };
}

/** The JJ races whose limits stand on a page `builder-binding.mjs` does not read. */
const LIMITED = Object.freeze(["people1"]);

/**
 * Put those races' limits on the Items the JJ's own import wrote.
 * @param {RawTables} raw
 * @param {(id: string) => Promise<{update: (changes: object) => Promise<unknown>} | null>} heldFor the world's document of a cookbook id
 * @returns {Promise<void>}
 */
export async function limitRaces(raw, heldFor) {
  for (const key of LIMITED) {
    const system = raceLimits(raw[`${key}Limits`]);
    if (Object.keys(system).length) await (await heldFor(`def.race.${key}`))?.update({ system });
  }
}
