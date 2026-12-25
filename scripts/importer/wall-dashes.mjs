// @ts-check
/**
 * Dashed lines: how a plan draws a wall it can only show through another room, a passage running under
 * a cave. A row names one point beside a line; the line is followed dash by dash both ways until it
 * meets a drawn wall. Every size is a share of the drawn cell.
 */

/** @typedef {[number, number]} Point */
/** @typedef {{lab: Int32Array, comps: {id: number, area: number, minx: number, miny: number, maxx: number, maxy: number}[]}} Pieces */
/** @typedef {{w: number, h: number, pitch: number}} Size */
/** @typedef {{id: number, ends: [Point, Point]}} Dash */

/** The shortest and the longest dash, and the most of its length one is wide. */
const DASH = Object.freeze({ short: 0.08, long: 0.8, stout: 0.75 });

/** How far from its point a line may lie, how far on the next dash may be, and how far on a drawn wall may be. */
const NEAR = 0.6;
const NEXT = 1;
const WALL = 1.2;

/** The cosine of the sharpest turn from one dash to the next, and what a sideways step costs against a straight one. */
const TURN = 0.2;
const SIDEWAYS = 1.5;

/** How far along itself a line is carried past its last dash where no wall is met, and into the wall it meets. */
const TAIL = 0.15;
const INTO = 0.35;

/**
 * @param {Point} a
 * @param {Point} b
 * @returns {number}
 */
const apart = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/**
 * The two ends of a small piece along its longest direction; null for one too large, too small or too round.
 * @param {Pieces} pieces
 * @param {Pieces["comps"][number]} c
 * @param {Size} size
 * @returns {Dash | null}
 */
function dashOf({ lab }, c, { w, pitch }) {
  const box = Math.hypot(c.maxx - c.minx, c.maxy - c.miny);
  if (box > DASH.long * pitch || box < DASH.short * pitch) return null;
  /** @type {Point[]} */
  const pts = [];
  for (let y = c.miny; y <= c.maxy; y++) for (let x = c.minx; x <= c.maxx; x++) if (lab[y * w + x] === c.id) pts.push([x, y]);
  const n = pts.length;
  const mx = pts.reduce((t, p) => t + p[0], 0) / n;
  const my = pts.reduce((t, p) => t + p[1], 0) / n;
  let [xx, xy, yy] = [0, 0, 0];
  for (const [x, y] of pts) {
    xx += (x - mx) ** 2;
    yy += (y - my) ** 2;
    xy += (x - mx) * (y - my);
  }
  const turn = Math.atan2(2 * xy, xx - yy) / 2;
  const [ux, uy] = [Math.cos(turn), Math.sin(turn)];
  const along = pts.map(([x, y]) => (x - mx) * ux + (y - my) * uy);
  const [lo, hi] = [Math.min(...along), Math.max(...along)];
  if (n > DASH.stout * (hi - lo) ** 2) return null;
  return { id: c.id, ends: [[mx + lo * ux, my + lo * uy], [mx + hi * ux, my + hi * uy]] };
}

/**
 * The dashed line nearest each point, as polylines in pixels; `missed` counts the points with none near.
 * @param {Pieces} pieces the plan's ink in connected pieces
 * @param {Size} size
 * @param {Point[]} points
 * @returns {{lines: Point[][], missed: number}}
 */
export function dashedLines(pieces, size, points) {
  if (!points.length) return { lines: [], missed: 0 };
  const { w, h, pitch } = size;
  const dashes = pieces.comps.flatMap((c) => dashOf(pieces, c, size) ?? []);
  const small = new Set(dashes.map((d) => d.id));
  const big = new Set(pieces.comps.filter((c) => !small.has(c.id) && Math.hypot(c.maxx - c.minx, c.maxy - c.miny) > DASH.long * pitch).map((c) => c.id));
  const lines = points.flatMap((at) => {
    const near = dashes.map((d) => ({ d, off: Math.min(...d.ends.map((e) => apart(at, e))) })).sort((a, b) => a.off - b.off)[0];
    if (!near || near.off > NEAR * pitch) return [];
    const used = new Set([near.d.id]);
    /** @type {(from: Point, to: Point) => Point[]} */
    const follow = (from, to) => {
      const l = apart(from, to) || 1;
      /** @type {Point} */
      const u = [(to[0] - from[0]) / l, (to[1] - from[1]) / l];
      const next = dashes.flatMap((d) => (used.has(d.id) ? [] : /** @type {[Point, Point][]} */ ([[d.ends[0], d.ends[1]], [d.ends[1], d.ends[0]]]).flatMap(([a, b]) => {
        const gap = apart(to, a);
        const on = ((a[0] - to[0]) * u[0] + (a[1] - to[1]) * u[1]);
        const way = ((b[0] - to[0]) * u[0] + (b[1] - to[1]) * u[1]) / (apart(to, b) || 1);
        return gap > NEXT * pitch || on < 0 || way < TURN ? [] : [{ d, a, b, cost: on + SIDEWAYS * Math.sqrt(Math.max(0, gap * gap - on * on)) }];
      }))).sort((a, b) => a.cost - b.cost)[0];
      const wall = wallAhead(to, u);
      if (wall && (!next || apart(to, wall) < apart(to, next.a))) {
        const far = apart(to, wall) || 1;
        return [wall, [wall[0] + (INTO * pitch * (wall[0] - to[0])) / far, wall[1] + (INTO * pitch * (wall[1] - to[1])) / far]];
      }
      if (!next) return [[to[0] + TAIL * pitch * u[0], to[1] + TAIL * pitch * u[1]]];
      used.add(next.d.id);
      return [next.a, next.b, ...follow(next.a, next.b)];
    };
    /** @type {(from: Point, u: Point) => Point | null} The drawn wall that costs least to reach, ahead of a line's end. */
    const wallAhead = (from, u) => {
      const far = WALL * pitch;
      /** @type {Point | null} */
      let best = null;
      let least = Infinity;
      for (let y = Math.max(0, Math.round(from[1] - far)); y <= Math.min(h - 1, from[1] + far); y++) {
        for (let x = Math.max(0, Math.round(from[0] - far)); x <= Math.min(w - 1, from[0] + far); x++) {
          const id = pieces.lab[y * w + x] ?? -1;
          if (id < 0 || !big.has(id)) continue;
          const gap = apart(from, [x, y]);
          const on = (x - from[0]) * u[0] + (y - from[1]) * u[1];
          const cost = on + SIDEWAYS * Math.sqrt(Math.max(0, gap * gap - on * on));
          if (gap > far || on < TURN * gap || cost >= least) continue;
          least = cost;
          best = [x, y];
        }
      }
      return best;
    };
    const [a, b] = near.d.ends;
    const on = follow(a, b);
    return [[...follow(b, a).reverse(), a, b, ...on]];
  });
  return { lines, missed: points.length - lines.length };
}
