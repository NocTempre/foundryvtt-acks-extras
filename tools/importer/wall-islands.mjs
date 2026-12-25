// @ts-check
/**
 * The islands a traced plan closes off, for `wall-fit.mjs`: the spaces no place stands in and no way
 * leads to, and the point a `drop: "island"` takes for one. All geometry is in page points.
 */
import { floodFree, inPoly, mapPlaces, nearOnSeg, REACH_STEP } from "./wall-key-lib.mjs";

/** @typedef {[number, number]} Point */
/** @typedef {{c: [number, number, number, number], door: number}} Wall */
/** @typedef {{x: number, y: number, w: number, h: number}} Box */
/** @typedef {{label: Int32Array, clear: Float32Array, cols: number, rows: number, x0: number, y0: number, step: number}} Flood */
/** @typedef {{n: number, sx: number, sy: number, inside: number, best: number, border: boolean}} Space */
/** @typedef {{area: number, at: Point, centre: Point, inside: number, inPlace: boolean}} Island its area in cells, the point of it farthest from a wall, its centroid, the share of it inside the fence, and whether the space around it holds a place */

/** How many flood steps from a place its free space is looked for, and how many cells from an island the space round it is. */
const PLACE_STEPS = 10;
const ROUND_CELLS = 6;

/** The rays cast from an island to find the space round it. */
const RAYS = 8;

/** Page points are written to a tenth. */
const TENTHS = 10;

/**
 * A node's middle.
 * @param {Flood} f
 * @param {number} n
 * @returns {Point}
 */
const nodeAt = (f, n) => [f.x0 + (2 * (n % f.cols) + 1) * (f.step / 2), f.y0 + (2 * Math.floor(n / f.cols) + 1) * (f.step / 2)];

/**
 * The space a point lies in, -1 on a wall and undefined off the map.
 * @param {Flood} f
 * @param {number} x
 * @param {number} y
 * @returns {number | undefined}
 */
function spaceAt(f, x, y) {
  const i = Math.floor((x - f.x0) / f.step);
  const j = Math.floor((y - f.y0) / f.step);
  return i < 0 || j < 0 || i >= f.cols || j >= f.rows ? undefined : f.label[j * f.cols + i];
}

/**
 * The first space met round a place, looked for in widening squares.
 * @param {Flood} f
 * @param {number[]} at
 * @returns {number} -1 for none
 */
function spaceNear(f, [x = 0, y = 0]) {
  for (let r = 0; r <= PLACE_STEPS; r++) {
    for (let j = -r; j <= r; j++) {
      for (let i = -r; i <= r; i++) {
        const space = spaceAt(f, x + i * f.step, y + j * f.step) ?? -1;
        if (space >= 0) return space;
      }
    }
  }
  return -1;
}

/**
 * Each space's size, middle, widest node and whether it touches the crop's border.
 * @param {Flood} f
 * @param {Point[] | null} fence
 * @returns {Map<number, Space>}
 */
function spacesOf(f, fence) {
  /** @type {Map<number, Space>} */
  const spaces = new Map();
  f.label.forEach((c, n) => {
    if (c < 0) return;
    const [x, y] = nodeAt(f, n);
    const q = spaces.get(c) ?? { n: 0, sx: 0, sy: 0, inside: 0, best: n, border: false };
    spaces.set(c, q);
    q.n++;
    q.sx += x;
    q.sy += y;
    if (!fence || inPoly(x, y, fence)) q.inside++;
    if (Number(f.clear[n]) > Number(f.clear[q.best])) q.best = n;
    q.border ||= n % f.cols === 0 || n % f.cols === f.cols - 1 || n < f.cols || n >= f.cols * (f.rows - 1);
  });
  return spaces;
}

/**
 * The space an island stands in: the one most rays from its widest point meet first.
 * @param {Flood} f
 * @param {number} island
 * @param {Point} at
 * @param {number} far
 * @returns {number | undefined}
 */
function spaceRound(f, island, [x, y], far) {
  /** @type {Map<number, number>} */
  const votes = new Map();
  for (let a = 0; a < RAYS; a++) {
    const turn = (2 * Math.PI * a) / RAYS;
    for (let d = f.step; d <= far; d += f.step) {
      const met = spaceAt(f, x + Math.cos(turn) * d, y + Math.sin(turn) * d);
      if (met === undefined) break;
      if (met >= 0 && met !== island) {
        votes.set(met, (votes.get(met) ?? 0) + 1);
        break;
      }
    }
  }
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/**
 * The spaces the walls close off that hold no place and do not reach the crop's border, with every door
 * open, largest first: a rock island or a floor island the trace outlines.
 * @param {Wall[]} walls
 * @param {{crop: Box, px: number, places: {id: string, at: Point}[], fence?: Point[] | null}} map `px` the drawn cell; without a `fence` every island is wholly inside
 * @returns {Island[]}
 */
export function enclosedSpaces(walls, { crop, px, places, fence = null }) {
  const f = floodFree(walls.filter((w) => !w.door), crop, REACH_STEP * px, px);
  const held = new Set(mapPlaces(places).map((p) => spaceNear(f, p.at)));
  return [...spacesOf(f, fence)].filter(([c, q]) => !q.border && !held.has(c)).map(([c, q]) => {
    const at = nodeAt(f, q.best);
    const round = spaceRound(f, c, at, ROUND_CELLS * px);
    /** @type {Point} */
    const centre = [q.sx / q.n, q.sy / q.n];
    return { area: q.n * REACH_STEP * REACH_STEP, at, centre, inside: q.inside / q.n, inPlace: round !== undefined && held.has(round) };
  }).sort((a, b) => b.area - a.area);
}

/**
 * The point a `drop: "island"` takes for an island the walls close off: inside it for contour and hatch
 * (the island is rock the point stands in), on its outline for stroke (the island is the ink of a loop).
 * @param {Wall[]} walls
 * @param {string} mode
 * @param {Island} island
 * @returns {Point | null}
 */
export function dropPoint(walls, mode, { at }) {
  const near = /** @type {{d: number, px: number, py: number}[]} */ (walls.filter((w) => !w.door).map((w) => nearOnSeg(...at, w.c)));
  near.sort((a, b) => a.d - b.d);
  const best = near[0];
  if (mode === "stroke" && !best) return null;
  const [x, y] = mode === "stroke" && best ? [best.px, best.py] : at;
  return [Math.round(x * TENTHS) / TENTHS, Math.round(y * TENTHS) / TENTHS];
}
