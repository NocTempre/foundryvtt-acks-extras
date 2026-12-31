// @ts-check
/**
 * A drawn way cut into the steps the table's hours are counted by: hex by hex on a hex map, and about an hour's walk at
 * a time on any other, which has no hexes to enter. A step is where it puts the token's corner. Foundry-free.
 */
import { tokenCentre } from "../lib/token-centre.mjs";

/** @typedef {import("../lib/token-centre.mjs").Point} Point */
/** @typedef {{i: number, j: number}} Cell */
/**
 * The part of a scene's grid a way is cut by.
 * @typedef {object} RouteGrid
 * @property {boolean} [isGridless]
 * @property {boolean} [isHexagonal]
 * @property {(way: Point[]) => Cell[]} getDirectPath
 * @property {(cell: Cell) => Point} getCenterPoint
 */

/** Whole pixels, as a token's place is stored. */
const whole = (/** @type {Point} */ { x, y }) => ({ x: Math.round(x), y: Math.round(y) });

/** The corners a token passes from one point of the way to the next, one a cell; none inside one cell. */
function cellsBetween(/** @type {RouteGrid} */ grid, /** @type {Parameters<typeof tokenCentre>[0]} */ token, /** @type {Point} */ from, /** @type {Point} */ to) {
  const cells = grid.getDirectPath([tokenCentre(token, token.parent, from), tokenCentre(token, token.parent, to)]);
  const [first, ...rest] = cells;
  if (!first || rest.length === 0) return [];
  const origin = grid.getCenterPoint(first);
  return rest.map((cell, n) => {
    if (n === rest.length - 1) return to;
    const at = grid.getCenterPoint(cell);
    return { x: from.x + at.x - origin.x, y: from.y + at.y - origin.y };
  });
}

/** The points of a straight line, one an hour of walking. */
function hoursBetween(/** @type {Point} */ from, /** @type {Point} */ to, /** @type {number} */ hours) {
  const parts = Math.max(1, Math.ceil(hours));
  return Array.from({ length: parts }, (_, n) => ({ x: from.x + ((to.x - from.x) * (n + 1)) / parts, y: from.y + ((to.y - from.y) * (n + 1)) / parts }));
}

/**
 * Cut a way into its steps.
 * @param {Parameters<typeof tokenCentre>[0]} token
 * @param {Point} from the token's corner now
 * @param {Point[]} way the corners it was drawn through, the last where it ends
 * @param {(from: Point, to: Point) => number} hoursOf the hours a straight line takes
 * @returns {Point[]} empty where the way leads to no other cell
 */
export function stepsOf(token, from, way, hoursOf) {
  const grid = /** @type {RouteGrid} */ (/** @type {unknown} */ (token.parent?.grid));
  /** @type {Point[]} */
  const steps = [];
  let at = from;
  for (const to of way) {
    if (grid.isGridless) {
      if (to.x !== at.x || to.y !== at.y) steps.push(...hoursBetween(at, to, hoursOf(at, to)));
    } else {
      const cells = cellsBetween(grid, token, at, to);
      const each = grid.isHexagonal ? 1 : Math.max(1, Math.floor(cells.length / Math.max(1, hoursOf(at, to))));
      steps.push(...cells.filter((_, n) => (n + 1) % each === 0 || n === cells.length - 1));
      // A last nudge inside the cell a step ended in moves that step.
      if (cells.length === 0 && steps.length > 0) steps[steps.length - 1] = to;
    }
    at = to;
  }
  return steps.map(whole);
}
