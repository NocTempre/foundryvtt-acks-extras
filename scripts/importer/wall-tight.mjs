// @ts-check
/**
 * Light-tight walls: the last pass over a map's walls in scene pixels. Core stores whole pixels, so
 * a wall that stops on another's middle misses it by a fraction, and sight slips through. Here
 * every end is another wall's end, or stands clear of every wall by more than anybody squeezes through.
 */

/** @typedef {{c: number[], door: number, move?: number, levels?: string[]}} WallRow one wall in whole scene pixels */
/** @typedef {[number, number]} Point */

/** How far a wall's loose end is carried to the wall it stops short of, in cells. */
const TIGHT_REACH = 0.45;
/** The longest stub, in cells. */
const STUB = 0.45;
/** How far along a door a wall meeting its face slides to reach its jamb, in cells. */
const JAMB_REACH = 0.5;
/** How near its end a wall is met at that end, in cells. */
const AT_END = 0.05;
/** Rounds of closing: one end carried may cut the wall another is carried to. */
const ROUNDS = 6;

/** @type {(row: WallRow) => [number, number, number, number]} */
const lineOf = (row) => /** @type {[number, number, number, number]} */ (row.c);
/** @type {(row: WallRow) => [Point, Point]} */
const endsOf = (row) => {
  const [x0, y0, x1, y1] = lineOf(row);
  return [[x0, y0], [x1, y1]];
};
/** @type {(p: Point) => string} */
const keyOf = (p) => p.join(",");
/** @type {(p: Point, q: Point) => number} */
const apart = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** @type {(p: Point, row: WallRow) => Point} The nearest point of a wall. */
function nearestOn([x, y], row) {
  const [x0, y0, x1, y1] = lineOf(row);
  const [u, v] = [x1 - x0, y1 - y0];
  const t = Math.max(0, Math.min(1, ((x - x0) * u + (y - y0) * v) / (u * u + v * v || 1)));
  return [x0 + t * u, y0 + t * v];
}

/** @type {(from: Point, end: Point, row: WallRow) => Point|null} Where a wall run on past its end meets another. */
function runOn([ax, ay], [bx, by], row) {
  const [x0, y0, x1, y1] = lineOf(row);
  const [dx, dy, u, v] = [bx - ax, by - ay, x1 - x0, y1 - y0];
  const den = dx * v - dy * u;
  if (!den) return null;
  const s = ((x0 - bx) * dy - (y0 - by) * dx) / den;
  const t = ((x0 - bx) * v - (y0 - by) * u) / den;
  return s >= 0 && s <= 1 && t >= 0 ? [bx + t * dx, by + t * dy] : null;
}

/**
 * The ends no other wall of the same level shares.
 * @param {WallRow[]} rows
 * @returns {{row: WallRow, far: Point, end: Point}[]}
 */
function looseEnds(rows) {
  /** @type {Map<string, {row: WallRow, far: Point, end: Point}[]>} */
  const met = new Map();
  for (const row of rows) {
    const [a, b] = endsOf(row);
    for (const [end, far] of /** @type {[Point, Point][]} */ ([[a, b], [b, a]])) {
      const key = `${keyOf(end)}|${row.levels?.join() ?? ""}`;
      met.set(key, [...(met.get(key) ?? []), { row, far, end }]);
    }
  }
  return [...met.values()].flatMap((list) => (list.length === 1 ? list : []));
}

/** @type {(rows: WallRow[], loose: {row: WallRow, far: Point, end: Point}, reach: number) => {row: WallRow, at: Point}|null} The wall a loose end is carried to, and where: never one its own far end stands on. */
function carriedTo(rows, { row, far, end }, reach) {
  let best = null;
  let least = reach;
  for (const other of rows) {
    if (other === row || (other.levels?.join() ?? "") !== (row.levels?.join() ?? "")) continue;
    if (apart(nearestOn(far, other), far) < 1) continue;
    const near = nearestOn(end, other);
    const off = apart(near, end);
    if (off > least) continue;
    least = off;
    const on = runOn(far, end, other);
    best = { row: other, at: on && apart(on, end) <= reach ? on : near };
  }
  return best;
}

/**
 * Drop each stub: a short wall that hangs off a joint and stops, as a tick drawn against a wall leaves.
 * One that runs at some other wall stays, to be carried to it, but for one at a door's jamb that would
 * be carried to the other jamb: it would shut the door.
 * @template {WallRow} T
 * @param {T[]} rows
 * @param {number} cell
 * @returns {T[]}
 */
function dropStubs(rows, cell) {
  /** @type {Set<WallRow>} */
  const gone = new Set();
  for (const loose of looseEnds(rows)) {
    const { row, far, end } = loose;
    if (row.door || row.move !== undefined || apart(far, end) > STUB * cell) continue;
    const joined = rows.filter((other) => other !== row && !gone.has(other) && apart(nearestOn(far, other), far) < 1);
    const to = carriedTo(rows, loose, TIGHT_REACH * cell);
    const shuts = to && joined.some((other) => other.door && endsOf(other).some((jamb) => apart(jamb, far) >= 1 && apart(jamb, to.at) <= apart(far, end) + 1));
    if (joined.length > 1 && (!to || shuts)) gone.add(row);
  }
  return rows.filter((row) => !gone.has(row));
}

/**
 * Close every loose end within reach of another wall: it is carried there, and the wall it meets is
 * cut in two at that point, so both share a whole pixel. A door is never cut: what meets its face
 * goes to its nearer jamb, or through it where both jambs are far.
 * @template {WallRow} T
 * @param {T[]} rows
 * @param {number} cell pixels to the cell
 * @returns {T[]}
 */
export function tightWalls(rows, cell) {
  let walls = dropStubs(rows, cell).map((row) => ({ ...row, c: [...row.c] }));
  for (let round = 0; round < ROUNDS; round++) {
    let closed = 0;
    for (const loose of looseEnds(walls)) {
      const row = /** @type {T} */ (loose.row);
      const to = carriedTo(walls, loose, TIGHT_REACH * cell);
      if (!to || !walls.includes(row)) continue;
      const [a, b] = endsOf(to.row);
      const jamb = apart(a, to.at) <= apart(b, to.at) ? a : b;
      const [x, y] = to.at;
      /** @type {Point} */
      let at = [Math.round(x), Math.round(y)];
      if (apart(jamb, to.at) <= (to.row.door ? JAMB_REACH : AT_END) * cell) at = jamb;
      else if (to.row.door) {
        const long = apart(loose.far, at) || 1;
        at = [Math.round(x + (2 * (x - loose.far[0])) / long), Math.round(y + (2 * (y - loose.far[1])) / long)];
        if (keyOf(at) === keyOf(loose.end)) continue;
      } else {
        const hit = /** @type {T} */ (to.row);
        walls = walls.flatMap((w) => (w === hit ? [{ ...w, c: [...a, ...at] }, { ...w, c: [...at, ...b] }] : [w]));
      }
      const [x0, y0] = lineOf(row);
      row.c = x0 === loose.end[0] && y0 === loose.end[1] ? [...at, ...loose.far] : [...loose.far, ...at];
      closed++;
    }
    walls = walls.filter(({ c: [x0, y0, x1, y1] }) => x0 !== x1 || y0 !== y1);
    if (!closed) break;
  }
  return clearDoors(walls);
}

/**
 * Drop each wall that stands under a door, jamb to jamb: a wall cut where the door ends leaves one, and
 * the door would open onto it.
 * @template {WallRow} T
 * @param {T[]} rows
 * @returns {T[]}
 */
function clearDoors(rows) {
  /** @type {(row: WallRow) => string} */
  const run = (row) => `${endsOf(row).map(keyOf).sort((a, b) => a.localeCompare(b)).join()}|${row.levels?.join() ?? ""}`;
  const doors = new Set(rows.filter((row) => row.door).map(run));
  return rows.filter((row) => row.door || !doors.has(run(row)));
}

/**
 * Where light slips through: a loose end that stops short of a wall within reach, and a door whose
 * jamb stands on nothing.
 * @param {WallRow[]} rows
 * @param {number} cell pixels to the cell
 * @returns {Point[]}
 */
export function wallGaps(rows, cell) {
  return looseEnds(rows).filter((loose) => loose.row.door || carriedTo(rows, loose, TIGHT_REACH * cell)).map(({ end }) => end);
}
