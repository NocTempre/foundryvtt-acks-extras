// @ts-check
/**
 * How far a sound has to go through a plan: the shortest way from where it was
 * made, in feet, each corner it turns and each closed door it passes adding a
 * stated length. It goes in straight lines between open points, and a wall that
 * stops sound stops it. Pure: the scene is read by `ground.mjs`.
 */

/** @typedef {{x: number, y: number}} Point */
/** @typedef {{c: number[], door: boolean}} Barrier a stretch that stops sound, or a closed door it passes at a cost */
/** @typedef {{points: Point[], barriers: Barrier[], feetPerPixel: number, barrier: number, limit: number}} Plan `points` are where a sound may turn, `limit` the farthest worth knowing, in feet */

/**
 * Which side of a line a point is on: above zero, below it, or zero on it.
 * @param {number} ax
 * @param {number} ay
 * @param {number} bx
 * @param {number} by
 * @param {Point} p
 */
const side = (ax, ay, bx, by, { x, y }) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);

/**
 * Whether the line between two points meets a stretch; touching its end counts.
 * @param {Point} from
 * @param {Point} to
 * @param {readonly number[]} c
 */
function meets(from, to, c) {
  const [ax = 0, ay = 0, bx = 0, by = 0] = c;
  if (Math.max(ax, bx) < Math.min(from.x, to.x) || Math.min(ax, bx) > Math.max(from.x, to.x)) return false;
  if (Math.max(ay, by) < Math.min(from.y, to.y) || Math.min(ay, by) > Math.max(from.y, to.y)) return false;
  if (side(ax, ay, bx, by, from) * side(ax, ay, bx, by, to) > 0) return false;
  return side(from.x, from.y, to.x, to.y, { x: ax, y: ay }) * side(from.x, from.y, to.x, to.y, { x: bx, y: by }) <= 0;
}

/**
 * The closed doors a straight line passes, or Infinity where a wall stops it.
 * @param {Point} from
 * @param {Point} to
 * @param {Barrier[]} barriers
 */
export function doorsBetween(from, to, barriers) {
  let doors = 0;
  for (const { c, door } of barriers) {
    if (!meets(from, to, c)) continue;
    if (!door) return Infinity;
    doors += 1;
  }
  return doors;
}

/**
 * How far a sound goes to reach each point, in feet, Infinity for one past the limit.
 * @param {Point} spot
 * @param {Plan} plan
 * @returns {number[]}
 */
export function soundTo(spot, { points, barriers, feetPerPixel, barrier, limit }) {
  const best = points.map(() => Infinity);
  const open = new Set(points.keys());
  /** @type {(from: Point, so: number, turn: number) => void} */
  const spread = (from, so, turn) => {
    for (const i of open) {
      const to = /** @type {Point} */ (points[i]);
      const straight = so + turn + Math.hypot(to.x - from.x, to.y - from.y) * feetPerPixel;
      // The dear test, line by wall, is made only where the way could be the shorter.
      if (straight > limit || straight >= (best[i] ?? Infinity)) continue;
      const cost = straight + doorsBetween(from, to, barriers) * barrier;
      if (cost <= limit && cost < (best[i] ?? Infinity)) best[i] = cost;
    }
  };
  spread(spot, 0, 0);
  while (open.size) {
    let next = -1;
    for (const i of open) if (next < 0 || (best[i] ?? Infinity) < (best[next] ?? Infinity)) next = i;
    const so = best[next] ?? Infinity;
    if (!Number.isFinite(so)) break;
    open.delete(next);
    spread(/** @type {Point} */ (points[next]), so, barrier);
  }
  return best;
}
