// @ts-check
/** Reading a route's drawn line: where along it a place stands, and its pieces. Pure geometry. */

/** @typedef {{x: number, y: number}} Point */

/** @type {(a: Point, b: Point) => number} */
const gap = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

/**
 * Each bend with the length of line before it.
 * @param {Point[]} points
 * @returns {{x: number, y: number, at: number}[]}
 */
function measured(points) {
  let at = 0;
  return points.map(({ x, y }, i) => {
    const before = points[i - 1];
    at += before ? gap(before, { x, y }) : 0;
    return { x, y, at };
  });
}

/** @type {(points: Point[]) => number} */
export const lineLength = (points) => measured(points).at(-1)?.at ?? 0;

/**
 * Where a place stands against a line: how far along it, and how far off.
 * @param {Point[]} points
 * @param {Point} place
 * @returns {{at: number, off: number}}
 */
export function alongLine(points, place) {
  const bends = measured(points);
  let best = { at: 0, off: bends[0] ? gap(bends[0], place) : Infinity };
  for (const [i, to] of bends.entries()) {
    const from = bends[i - 1];
    const long = from ? to.at - from.at : 0;
    if (!from || long === 0) continue;
    const t = Math.min(1, Math.max(0, ((place.x - from.x) * (to.x - from.x) + (place.y - from.y) * (to.y - from.y)) / long ** 2));
    const off = gap({ x: from.x + t * (to.x - from.x), y: from.y + t * (to.y - from.y) }, place);
    if (off < best.off) best = { at: from.at + t * long, off };
  }
  return best;
}

/**
 * The piece of a line between two lengths along it.
 * @param {Point[]} points
 * @param {number} from
 * @param {number} to
 * @returns {Point[]}
 */
export function pieceOf(points, from, to) {
  const bends = measured(points);
  return [pointAt(points, from), ...bends.filter(({ at }) => at > from && at < to).map(({ x, y }) => ({ x, y })), pointAt(points, to)];
}

/**
 * The point a length along a line.
 * @param {Point[]} points
 * @param {number} length
 * @returns {Point}
 */
export function pointAt(points, length) {
  const bends = measured(points);
  const next = bends.findIndex(({ at }) => at >= length);
  const to = bends[next === -1 ? bends.length - 1 : next] ?? { x: 0, y: 0, at: 0 };
  const from = bends[bends.indexOf(to) - 1];
  if (!from || to.at === from.at) return { x: to.x, y: to.y };
  const t = Math.min(1, (length - from.at) / (to.at - from.at));
  return { x: from.x + t * (to.x - from.x), y: from.y + t * (to.y - from.y) };
}

/**
 * A line cut at the places that stand on it, in the order they are met.
 * @template {{point: Point}} T
 * @param {Point[]} points
 * @param {T[]} places
 * @param {{off: number, end: number}} reach how far off the line still counts as on it, and how close to an end is the end itself
 * @returns {{place: T, at: number, off: number}[]} without those that stand at either end
 */
export function placesOn(points, places, { off: reach, end }) {
  const whole = lineLength(points);
  return places.map((place) => ({ place, ...alongLine(points, place.point) }))
    .filter(({ at, off }) => off <= reach && at > end && at < whole - end)
    .sort((a, b) => a.at - b.at).map(({ place, at, off }) => ({ place, at, off }));
}

/** Where along a line it is held against others. Its ends are left out: each market is joined to the road by a hop of its own. */
const PARTS = 10;
const SAMPLES = Object.freeze(Array.from({ length: PARTS - 1 }, (_, at) => (at + 1) / PARTS));

/** How far off another line, as a share of its own length, a line still runs along it. */
const ALONG = 0.02;

/** @type {(points: Point[], others: Point[][]) => boolean} whether a line runs along others the whole way */
export function liesAlong(points, others) {
  const whole = lineLength(points);
  return SAMPLES.every((share) => others.some((other) => alongLine(other, pointAt(points, whole * share)).off <= whole * ALONG));
}
