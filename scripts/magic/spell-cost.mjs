// @ts-check
/**
 * What a spell of one's own costs and the level that comes to (JJ pp. 339-363).
 * Pure: the procedure only. Every cost, factor and the points to a level are the
 * rows' own figures, prefilled from the Judge's copy and edited on the sheet.
 */

/** The choices a spell is built from, in the book's order, each with the ending of its chart's id. */
export const BUILD_PARTS = Object.freeze({ effect: "Effects", target: "Targeting", duration: "Duration", range: "Range", save: "Save", source: "Source" });

/** @typedef {keyof typeof BUILD_PARTS} BuildPart */

/**
 * One chosen row.
 * @typedef {object} BuildRow
 * @property {string} key the row's own name in the build
 * @property {string} part a `BuildPart`
 * @property {string} label
 * @property {number | null} figure a cost, or a factor
 * @property {boolean} times an effect row that multiplies; every other part's row does
 * @property {string} piece what it does when the spell is cast (`spell-pieces.mjs`); blank leaves its words to the table
 * @property {string} numbers the numbers its words print, a comma between each
 * @property {string} kind the damage types, conditions or elements it names
 * @property {string} [from] the library's piece it was taken from, by its imported id or its uuid; blank on one typed
 * @property {Record<string, unknown>[]} [effects] effect rows of its own, where no piece says what it does
 * @property {string} to the one effect a multiplying row works on, by `key`; blank is all of them, and one that is gone is none
 */

/** @typedef {{school: string, rows: BuildRow[], bonus: number | null}} SpellBuild */

/**
 * What a build comes to; a figure that rests on a blank row is null.
 * @typedef {object} SpellPrice
 * @property {Map<string, number>} effects each effect's cost with the rows that work on it alone
 * @property {number | null} effectCost
 * @property {{part: BuildPart, factor: number}[]} factors each other part's factors on every effect together
 * @property {number | null} points
 * @property {number | null} level
 * @property {string[]} blank the rows with no figure
 * @property {BuildPart[]} missing the parts with nothing chosen
 */

/** A remainder that is as near the whole below as the one above. */
const HALF = 0.5;

/** The decimals a product is held to before it is rounded, past a float's own error. */
const PRECISION = 1e6;

/**
 * To the nearest whole; exactly half goes to the even one (JJ p. 341).
 * @param {number} value
 * @returns {number}
 */
export function roundEven(value) {
  const held = Math.round(value * PRECISION) / PRECISION;
  const low = Math.floor(held);
  if (held - low !== HALF) return Math.round(held);
  return low % 2 === 0 ? low : low + 1;
}

/**
 * @param {BuildRow[]} rows
 * @returns {number}
 */
const product = (rows) => rows.reduce((total, row) => total * (row.figure ?? 1), 1);

/**
 * The level a number of points buys, less those a breakthrough gave.
 * @param {number | null} points
 * @param {number | null} bonus
 * @param {number | null} perLevel the points one level spans
 * @returns {number | null}
 */
export function levelOfPoints(points, bonus, perLevel) {
  if (points === null || !perLevel) return null;
  return Math.max(1, Math.ceil((points - (bonus ?? 0)) / perLevel));
}

/** The effects of a build by key, its multiplying rows left out. */
const addedKeys = (/** @type {BuildRow[]} */ rows) => new Set(rows.filter((row) => row.part === "effect" && !row.times).map(({ key }) => key));
/**
 * The rows left behind by an effect that was taken off: they count for nothing until a hand picks another.
 * @param {BuildRow[]} rows
 * @returns {BuildRow[]}
 */
export function idleRows(rows) {
  const keys = addedKeys(rows);
  return rows.filter(({ part, times, to }) => to && !(part === "effect" && !times) && !keys.has(to));
}

/** The rows of a build that count. */
export const countedRows = (/** @type {BuildRow[]} */ rows) => {
  const idle = new Set(idleRows(rows));
  return rows.filter((row) => !idle.has(row));
};

/**
 * Price a build.
 * @param {SpellBuild} build
 * @param {number | null} perLevel
 * @returns {SpellPrice}
 */
export function priceBuild({ rows: all, bonus }, perLevel) {
  const rows = countedRows(all);
  const added = rows.filter((row) => row.part === "effect" && !row.times);
  const multiplying = rows.filter((row) => row.part !== "effect" || row.times);
  const named = new Set(added.map((row) => row.key));
  const shared = multiplying.filter(({ to }) => !named.has(to));
  const effects = new Map(added.map((row) => [row.key, (row.figure ?? 0) * product(multiplying.filter(({ to }) => to === row.key))]));
  const effectCost = added.length === 0 ? null : [...effects.values()].reduce((sum, cost) => sum + cost, 0) * product(shared.filter((row) => row.part === "effect"));
  const others = /** @type {BuildPart[]} */ (Object.keys(BUILD_PARTS)).filter((part) => part !== "effect");
  const factors = others.flatMap((part) => {
    const chosen = shared.filter((row) => row.part === part);
    return chosen.length === 0 ? [] : [{ part, factor: product(chosen) }];
  });
  const blank = rows.filter((row) => row.figure === null).map((row) => row.label);
  const priced = effectCost !== null && blank.length === 0;
  const points = priced ? roundEven(factors.reduce((total, { factor }) => total * factor, effectCost)) : null;
  const present = new Set(rows.map(({ part }) => part));
  return {
    effects,
    effectCost,
    factors,
    points,
    level: levelOfPoints(points, bonus, perLevel),
    blank,
    missing: [...(added.length === 0 ? [/** @type {const} */ ("effect")] : []), ...others.filter((part) => !present.has(part))],
  };
}
