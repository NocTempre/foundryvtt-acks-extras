// @ts-check
/**
 * How well one force finds another (RR 453): which of the page's modifiers a
 * force's circumstances call for, and what the roll comes to. Pure module: the
 * modifiers and the bands are the imported `campaigns` tables handed in.
 */

/** What a roll comes to, worst first, in the page's order. */
export const OUTCOMES = Object.freeze(["catastrophe", "failure", "marginal", "success", "major"]);

/** The printed modifiers in the page's order, headings left out, each by what it stands for. */
export const MODIFIER_IDS = Object.freeze([
  "size1", "size2", "size3", "size4", "size5", "size6",
  "sameHex", "nextHex", "sameRegion", "farRegion",
  "betterLeader", "worseLeader",
  "magicSight", "magicHide", "spy", "air", "ruse", "counterRuse",
  "scouts1", "scouts2", "scouts3", "screen1", "screen2", "screen3", "moreRiders", "fewerRiders",
  "openGround", "mixedGround", "closeGround", "knowsGround", "knownGround",
]);

/** @typedef {{id: string, group: string, name: string, value: number | null, each: boolean, min: number | null, max: number | null}} Modifier */
/** @typedef {{id: string, name: string, min: number | null, max: number | null}} Band */

/**
 * Does a figure stand in a band? One open below or above holds everything on that side.
 * @param {{min: number | null, max: number | null}} band
 * @param {number} n
 */
const within = ({ min, max }, n) => (min !== null || max !== null) && n >= (min ?? -Infinity) && n <= (max ?? Infinity);

/**
 * The ground row a terrain falls under: of those naming its first word, the one that also names the rest, else the first.
 * @param {readonly Modifier[]} modifiers
 * @param {string} terrain the terrain's own label, such as "Forest (taiga)"
 * @returns {string} the row's id, "" for none
 */
function groundOf(modifiers, terrain) {
  const [kind, ...rest] = terrain.toLowerCase().match(/[a-z]+/gu) ?? [];
  if (!kind) return "";
  const under = modifiers.filter((row) => row.id.endsWith("Ground") && !row.id.startsWith("know")).flatMap(({ id, name }) => {
    const said = name.toLowerCase().split(/,(?![^(]*\))/u).find((clause) => clause.includes(kind));
    return said ? [{ id, said }] : [];
  });
  return (under.find(({ said }) => rest.some((word) => said.includes(word))) ?? under[0])?.id ?? "";
}

/**
 * What each modifier is worth to an observing force: the opposing force's size,
 * the ground and the circumstances named, each at its printed worth.
 * @param {readonly Modifier[]} modifiers
 * @param {{opposing: number | null, holds: string[], terrain?: string}} force
 * @returns {Record<string, number>}
 */
export function appliedModifiers(modifiers, { opposing, holds, terrain = "" }) {
  const ground = groundOf(modifiers, terrain);
  const applies = (/** @type {Modifier} */ row) => (row.min !== null || row.max !== null ? opposing !== null && within(row, opposing) : row.id === ground || holds.includes(row.id));
  return Object.fromEntries(modifiers.filter((row) => row.value !== null && applies(row)).map((row) => [row.id, row.value ?? 0]));
}

/**
 * The band a total falls in, null where no band is known.
 * @param {readonly Band[]} bands
 * @param {number} total
 * @returns {Band | null}
 */
export const outcomeOf = (bands, total) => bands.find((band) => within(band, total)) ?? null;
