// @ts-check
/**
 * Getting a domain's land and learning its worth (RR 337-341), Foundry-free:
 * what it costs to buy, how a new domain is classified, what a survey says of
 * it, and how far it may be improved. Every printed figure is read from the
 * imported `domain` tables handed in; one they lack is null and changes nothing.
 */
import { figureAt } from "./month-logic.mjs";
import { frontierOf } from "./realm-plan-logic.mjs";

/** @typedef {import("./month-logic.mjs").Tables} Tables */

/** The ways a ruler comes by a domain. */
export const LAND_WAYS = Object.freeze(/** @type {const} */ (["granted", "bought", "conquered", "settled"]));

/** Acres in a square mile, a measure and no book's figure. */
const ACRES = 640;

/**
 * What so many hexes cost to buy (RR 337).
 * @param {number} hexes
 * @param {Tables} tables
 * @returns {number | null}
 */
export function priceOf(hexes, tables) {
  const acre = figureAt(tables["landRules"], "price", "acreGp");
  const miles = figureAt(tables["landRules"], "price", "hexSqMiles");
  return acre === null || miles === null ? null : hexes * miles * ACRES * acre;
}

/**
 * The class of a newly settled domain whose farthest hex lies so many miles from a city or a large town (RR 338); "" with no table.
 * @param {number | null} miles null where no city is near
 * @param {Tables} tables
 * @returns {string}
 */
export function classByDistance(miles, tables) {
  const [civilized, borderlands] = ["civilized", "borderlands"].map((key) => figureAt(tables["landRules"], "nearness", key));
  return frontierOf(miles ?? Infinity, /** @type {never} */ ({ civilized, borderlands }));
}

/**
 * What a land surveyor must throw on this ground (RR 338), null where the page gives none for it.
 * @param {string | null} ground a travel ground
 * @param {Tables} tables
 * @returns {number | null}
 */
export const surveyTarget = (ground, tables) => (ground ? figureAt(tables["landSurvey"], ground) : null);

/**
 * How a tract may still be improved (RR 341).
 * @param {{landValue: number | null, improvement: number | null}} tract
 * @param {Tables} tables
 * @returns {{costGp: number, stepGp: number, left: number} | null} `left` is the gold per family it may still gain; null with no table
 */
export function improvementOf({ landValue, improvement }, tables) {
  const [costGp, stepGp, most, ceiling] = ["costGp", "stepGp", "mostGp", "ceilingGp"].map((key) => figureAt(tables["landRules"], "improve", key));
  if (typeof costGp !== "number" || typeof stepGp !== "number") return null;
  const made = improvement ?? 0;
  return { costGp, stepGp, left: Math.max(0, Math.min((most ?? Infinity) - made, (ceiling ?? Infinity) - (landValue ?? 0) - made)) };
}

/**
 * A false land value: the dice thrown again, moved off the truth where they agree with it.
 * @param {number} thrown
 * @param {number} truth
 * @returns {number}
 */
export const falseValue = (thrown, truth) => (thrown === truth ? thrown + (thrown > 1 ? -1 : 1) : thrown);

/** @typedef {{costGp: number | null, wornGp?: number | null}} Worth What of a structure its value is read from. */

/**
 * Take unpaid upkeep off the stronghold's worth (RR 342), the first structures first and none below nothing.
 * @template {Worth} T
 * @param {T[]} structures
 * @param {number} unpaid
 * @returns {T[]}
 */
export function wornBy(structures, unpaid) {
  let left = unpaid;
  return structures.map((row) => {
    const worn = row.wornGp ?? 0;
    const takes = Math.min(left, Math.max(0, (row.costGp ?? 0) - worn));
    left -= takes;
    return takes > 0 ? { ...row, wornGp: worn + takes } : row;
  });
}
