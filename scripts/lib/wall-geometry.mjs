// @ts-check
/**
 * Segments, and the graph a set of them draws.
 *
 * Walls in Foundry are unordered line segments. Three questions recur over a
 * drawn line: does a path CROSS it, does it ENCLOSE an area, and how far is it
 * ALONG the lines from here to there. The last is answered over a graph:
 * segments are joined into one, endpoints within a tolerance are one node, and a
 * point off the lines is attached by its nearest projection.
 *
 * Pure geometry: no Foundry, no canvas, no documents (the one read of a wall's
 * data is `movementWalls`, which takes it as an argument and reads core's
 * constants only where the host has them). A segment is
 * `[x1, y1, x2, y2]`, the shape a Wall's `c` already has, so callers pass walls
 * through without translating them. What a line MEANS — a barrier, a tripwire,
 * a paved street — belongs to whoever flagged it.
 */

/** Pixels within which two endpoints are one node, unless a caller names another. */
const DEFAULT_TOLERANCE = 8;

/** How many numbers a wall's `c` holds. */
const SEGMENT_LENGTH = 4;

/** A chain of more points than this can be a closed ring. */
const RING_POINTS_TO_CLOSE = 3;

/** @typedef {readonly [number, number, number, number]} Segment `[x1, y1, x2, y2]` */
/** @typedef {readonly [number, number, number, number, ...number[]]} LongSegment at least the four of a segment */
/** @typedef {{x: number, y: number}} Point */
/** @typedef {{minX: number, minY: number, maxX: number, maxY: number}} Rect */
/** @typedef {{c: Segment, dir: number}} MovementWall */

/**
 * A wall document, or its data, as far as this module reads it.
 * @typedef {object} WallLike
 * @property {ReadonlyArray<number>} [c]
 * @property {number | null} [move]
 * @property {number | null} [door]
 * @property {number | null} [ds]
 * @property {Iterable<string> | null} [levels]
 * @property {unknown} [dir]
 */

/**
 * Whether a value is the four coordinates of a segment.
 * @param {unknown} c
 * @returns {c is Segment}
 */
const isSegment = (c) => Array.isArray(c) && c.length === SEGMENT_LENGTH;

/**
 * Whether a value holds at least the four coordinates of a segment.
 * @param {unknown} c
 * @returns {c is LongSegment}
 */
const isLongSegment = (c) => Array.isArray(c) && c.length >= SEGMENT_LENGTH;

/* -------------------------------------------- */
/*  Points and segments                         */
/* -------------------------------------------- */

/**
 * The point on a segment closest to `(x, y)`, and how far off it is. Clamped to
 * the ends, so a point past one end projects onto that end.
 *
 * @param {number} x
 * @param {number} y
 * @param {Segment} seg `[x1, y1, x2, y2]`
 * @returns {{x: number, y: number, t: number, distance: number}} `t` is the
 *   fraction along the segment, so a caller can split it at the projection.
 */
export function nearestPointOnSegment(x, y, seg) {
  const [x1, y1, x2, y2] = seg;
  const dx = x2 - x1;
  const dy = y2 - y1;
  // A degenerate segment is a point: every projection lands on it, at t = 0.
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2)) : 0;
  const px = x1 + t * dx;
  const py = y1 + t * dy;
  return { x: px, y: py, t, distance: Math.hypot(x - px, y - py) };
}

/**
 * Distance from a point to a segment `[x1,y1,x2,y2]`, clamped to the segment's ends.
 * @param {number} x
 * @param {number} y
 * @param {Segment} seg
 * @returns {number}
 */
export function pointSegmentDistance(x, y, seg) {
  return nearestPointOnSegment(x, y, seg).distance;
}

/**
 * Where a movement path crosses a segment, or null: the crossing POINT, so a
 * caller can halt the mover where it happened.
 * @param {Point} from
 * @param {Point} to
 * @param {Segment} seg
 * @returns {{x: number, y: number, t: number} | null}
 */
export function segmentCrossing(from, to, seg) {
  const [x1, y1, x2, y2] = seg;
  const rx = to.x - from.x;
  const ry = to.y - from.y;
  const sx = x2 - x1;
  const sy = y2 - y1;
  const denom = rx * sy - ry * sx;
  if (!denom) return null; // parallel, including both degenerate
  const t = ((x1 - from.x) * sy - (y1 - from.y) * sx) / denom;
  const u = ((x1 - from.x) * ry - (y1 - from.y) * rx) / denom;
  // `t > 0`, not `t >= 0`: a mover STARTING on the line has not crossed it by stepping away.
  if (t <= 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: from.x + t * rx, y: from.y + t * ry, t };
}

/**
 * Whether a segment touches a closed axis-aligned rectangle: an end inside it,
 * a crossing of its edge, and a graze of its boundary all count, so a segment
 * lying along an edge touches it.
 *
 * @param {Segment} seg `[x1, y1, x2, y2]`
 * @param {Rect} rect
 * @returns {boolean}
 */
export function segmentTouchesRect(seg, rect) {
  const [x1, y1, x2, y2] = seg;
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  // Liang–Barsky: clip the parameter range against each of the four edges.
  /**
   * @param {number} p
   * @param {number} q
   * @returns {boolean}
   */
  const clip = (p, q) => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return clip(-dx, x1 - rect.minX) && clip(dx, rect.maxX - x1) && clip(-dy, y1 - rect.minY) && clip(dy, rect.maxY - y1);
}

/* -------------------------------------------- */
/*  Walls that stop a step                      */
/* -------------------------------------------- */

/**
 * The walls that stop a body walking on `level`, as `{c, dir}`: every wall
 * that restricts movement, but an open door, and only those standing on the
 * level (a wall naming no level stands on every one). Core's constants are
 * read at call time; the numbers beside them are v14's, for the offline suite.
 * @param {Iterable<WallLike | null | undefined> | null | undefined} walls wall documents, or their data
 * @param {string|null} [level] the mover's level id
 * @returns {MovementWall[]}
 */
export function movementWalls(walls, level = null) {
  const none = coreConstants().WALL_MOVEMENT_TYPES?.NONE ?? 0;
  const open = coreConstants().WALL_DOOR_STATES?.OPEN ?? 1;
  /** @type {MovementWall[]} */
  const out = [];
  for (const wall of walls ?? []) {
    const c = wall?.c;
    if (wall && isSegment(c) && stopsMovement(wall, none, open) && standsOn(wall, level)) {
      out.push({ c, dir: Number(wall.dir) || 0 });
    }
  }
  return out;
}

/**
 * Core's wall constants where the game is loaded, else nothing.
 * @returns {{WALL_MOVEMENT_TYPES?: {NONE?: number}, WALL_DOOR_STATES?: {OPEN?: number}}}
 */
function coreConstants() {
  return /** @type {{CONST?: {WALL_MOVEMENT_TYPES?: {NONE?: number}, WALL_DOOR_STATES?: {OPEN?: number}}}} */ (globalThis).CONST ?? {};
}

/**
 * Whether a wall restricts movement and is not an open door.
 * @param {WallLike} wall
 * @param {number} none  the movement type that restricts nothing
 * @param {number} open  the door state that is open
 * @returns {boolean}
 */
function stopsMovement(wall, none, open) {
  return (wall.move ?? none) !== none && !(wall.door && wall.ds === open);
}

/**
 * Whether a wall stands on a level: a wall naming no level stands on every one.
 * @param {WallLike} wall
 * @param {string | null} level
 * @returns {boolean}
 */
function standsOn(wall, level) {
  const levels = wall.levels ? [...wall.levels] : [];
  return !(levels.length && level && !levels.includes(level));
}

/**
 * Which side of a wall's line a point is on, as core names it: 0 on it, 1 left, 2 right.
 * @param {Segment} c
 * @param {Point} p
 * @returns {number}
 */
function sideOf(c, p) {
  const o = (c[1] - p.y) * (c[2] - p.x) - (c[0] - p.x) * (c[3] - p.y);
  if (o === 0) return 0;
  return o < 0 ? 1 : 2;
}

/**
 * Whether a straight step between two points crosses one of `walls`, decided
 * as core's movement collision decides it: a wall whose line runs through the
 * start is passed, and a one-way wall stops only a step from its shut side.
 * @param {MovementWall[]} walls from `movementWalls`
 * @param {Point} from
 * @param {Point} to
 * @returns {boolean}
 */
export function stepCrosses(walls, from, to) {
  for (const { c, dir } of walls) {
    if (!segmentCrossing(from, to, c)) continue;
    const side = sideOf(c, from);
    if (!side) continue;
    if (dir && side === dir) continue;
    return true;
  }
  return false;
}

/**
 * The walls that stop movement on `level` whose bounding box lies within `reach`
 * pixels of `near`, as `movementWalls` gives them.
 * @param {Iterable<WallLike | null | undefined> | null | undefined} walls
 * @param {{level?: string | null, near: Point, reach: number}} where
 * @returns {MovementWall[]}
 */
export function nearWalls(walls, { level = null, near, reach }) {
  /** @param {Segment} c */
  const inReach = (c) => Math.min(c[0], c[2]) <= near.x + reach && Math.max(c[0], c[2]) >= near.x - reach
    && Math.min(c[1], c[3]) <= near.y + reach && Math.max(c[1], c[3]) >= near.y - reach;
  return movementWalls(walls, level).filter((w) => inReach(w.c));
}

/**
 * The shortest distance between two segments.
 *
 * Crossing segments are zero apart; otherwise the closest approach is at one of
 * the four endpoints, which is what the four point tests cover.
 * @param {Segment} a
 * @param {Segment} b
 * @returns {number}
 */
export function segmentDistance(a, b) {
  if (segmentCrossing({ x: a[0], y: a[1] }, { x: a[2], y: a[3] }, b)) return 0;
  return Math.min(
    pointSegmentDistance(a[0], a[1], b),
    pointSegmentDistance(a[2], a[3], b),
    pointSegmentDistance(b[0], b[1], a),
    pointSegmentDistance(b[2], b[3], a),
  );
}

/**
 * Chain wall segments into the outline they draw.
 *
 * A Region needs a ring of points in order: the chaining walks from each segment
 * to whichever unused segment shares its endpoint, with endpoints compared
 * within a tolerance.
 *
 * @param {Array<{c: ReadonlyArray<number>}> | null | undefined} walls
 * @param {number} [tolerance] pixels within which two endpoints are the same
 * @returns {{points: number[], closed: boolean}} flat [x,y,x,y,…]
 */
export function chainWalls(walls, tolerance = DEFAULT_TOLERANCE) {
  /** @type {[Point, Point][]} */
  const segments = (walls ?? [])
    .map((w) => w.c)
    .filter(isLongSegment)
    .map((c) => [
      { x: c[0], y: c[1] },
      { x: c[2], y: c[3] },
    ]);
  const [firstSegment] = segments;
  if (!firstSegment) return { points: [], closed: false };

  /**
   * @param {Point} a
   * @param {Point} b
   * @returns {boolean}
   */
  const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) <= tolerance;

  /**
   * Grow a ring from one starting segment, consuming whatever connects.
   * @param {number} start
   * @param {[Point, Point]} startSegment
   * @returns {Point[]}
   */
  const ringFrom = (start, startSegment) => {
    const used = segments.map((_, i) => i === start);
    const ring = [...startSegment];
    let tail = startSegment[1];
    let advanced = true;
    while (advanced) {
      advanced = false;
      for (const [i, [a, b]] of segments.entries()) {
        const next = used[i] ? null : joinEnd(near, tail, a, b);
        if (!next) continue;
        ring.push(next);
        tail = next;
        used[i] = true;
        advanced = true;
        break;
      }
    }
    return ring;
  };

  // Try every segment as the start and keep the BIGGEST closed ring found, so a
  // stray extra wall in the selection cannot decide the answer is "not a shape".
  /** @type {Point[] | null} */
  let best = null;
  for (const [start, segment] of segments.entries()) {
    const ring = ringFrom(start, segment);
    const [head] = ring;
    const last = ring.at(-1);
    const closes = head !== undefined && last !== undefined && near(head, last);
    if (ring.length > RING_POINTS_TO_CLOSE && closes && (!best || ring.length > best.length)) {
      best = ring;
    }
  }

  // A closed ring repeats its first point at the end; a Region polygon does
  // not want the duplicate.
  if (best) return { points: best.slice(0, -1).flatMap((p) => [p.x, p.y]), closed: true };
  return { points: ringFrom(0, firstSegment).flatMap((p) => [p.x, p.y]), closed: false };
}

/**
 * The far end of a segment `a`-`b` whose other end meets `tail`, or null where neither does.
 * @param {(p: Point, q: Point) => boolean} near
 * @param {Point} tail
 * @param {Point} a
 * @param {Point} b
 * @returns {Point | null}
 */
function joinEnd(near, tail, a, b) {
  if (near(tail, a)) return b;
  return near(tail, b) ? a : null;
}

/* -------------------------------------------- */
/*  The graph a set of segments draws           */
/* -------------------------------------------- */

/**
 * Where two segments meet, or null — symmetric in its two arguments. Unlike
 * `segmentCrossing` it accepts `t = 0`, so a segment whose first endpoint sits
 * on another counts as a junction.
 * @param {Segment} p
 * @param {Segment} q
 * @returns {{x: number, y: number} | null}
 */
function segmentMeeting(p, q) {
  const [px1, py1, px2, py2] = p;
  const [qx1, qy1, qx2, qy2] = q;
  const rx = px2 - px1;
  const ry = py2 - py1;
  const sx = qx2 - qx1;
  const sy = qy2 - qy1;
  const denom = rx * sy - ry * sx;
  if (!denom) return null; // parallel, including both degenerate
  const t = ((qx1 - px1) * sy - (qy1 - py1) * sx) / denom;
  const u = ((qx1 - px1) * ry - (qy1 - py1) * rx) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: px1 + t * rx, y: py1 + t * ry };
}

/** @typedef {{c: ReadonlyArray<number>}} SegmentEntry */
/** @typedef {{x: number, y: number, edges: number[]}} GraphNode */
/** @typedef {{t: number, node: number}} Split where along a segment a node lies */

/**
 * @template M
 * @typedef {object} GraphEdge
 * @property {number} a
 * @property {number} b
 * @property {number} length
 * @property {Segment} seg
 * @property {M} meta
 */

/**
 * @template M
 * @typedef {object} Graph
 * @property {GraphNode[]} nodes
 * @property {GraphEdge<M>[]} edges
 * @property {number} tolerance
 */

/**
 * One kept segment: its ends as nodes, and the nodes found lying on it.
 * @template M
 * @typedef {object} Item
 * @property {number} index
 * @property {Segment} c
 * @property {number} a
 * @property {number} b
 * @property {M} meta
 * @property {Split[]} splits
 */

/** @typedef {Map<string, Item<unknown>[]>} SegmentGrid */

/** The coarse grid is at least this many cells across the drawing's extent. */
const COARSE_DIVISIONS = 64;

/** Distances within this of each other are the same to the search. */
const DISTANCE_EPSILON = 1e-9;

/**
 * The key of one grid cell.
 * @param {number} cx
 * @param {number} cy
 * @returns {string}
 */
const cellKey = (cx, cy) => `${cx}:${cy}`;

/**
 * Nodes found by position: endpoints within `tolerance` are one node.
 * @param {number} tolerance
 * @param {number} cell  width of a bucket
 * @returns {{nodes: GraphNode[], nodeAt: (x: number, y: number) => number}}
 */
function nodeIndex(tolerance, cell) {
  /** @type {GraphNode[]} */
  const nodes = [];
  /** @type {Map<string, {index: number, node: GraphNode}[]>} */
  const buckets = new Map();
  /**
   * @param {number} x
   * @param {number} y
   * @returns {number}
   */
  const nodeAt = (x, y) => {
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    /** @type {{n: number, d: number} | null} */
    let best = null;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        for (const { index, node } of buckets.get(cellKey(cx + ox, cy + oy)) ?? []) {
          const d = Math.hypot(node.x - x, node.y - y);
          if (d <= tolerance && (best == null || d < best.d)) best = { n: index, d };
        }
      }
    }
    if (best) return best.n;
    const index = nodes.length;
    const node = { x, y, edges: [] };
    nodes.push(node);
    const key = cellKey(cx, cy);
    const bucket = buckets.get(key) ?? [];
    bucket.push({ index, node });
    buckets.set(key, bucket);
    return index;
  };
  return { nodes, nodeAt };
}

/**
 * Whether a drawn entry is bare coordinates, not an object carrying them as `c`.
 * @param {unknown} entry
 * @returns {entry is ReadonlyArray<number>}
 */
const isCoords = (entry) => Array.isArray(entry);

/**
 * The segments worth keeping, and their ends registered as nodes; the bounds of what was kept.
 * @template {SegmentEntry} M
 * @param {ReadonlyArray<ReadonlyArray<number> | M | null | undefined> | null | undefined} segments
 * @param {(x: number, y: number) => number} nodeAt
 * @returns {{items: Item<M | Record<string, never>>[], bounds: Rect}}
 */
function collectItems(segments, nodeAt) {
  /** @type {Item<M | Record<string, never>>[]} */
  const items = [];
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const entry of segments ?? []) {
    const c = isCoords(entry) ? entry : entry?.c;
    if (!isLongSegment(c)) continue;
    const [x1, y1, x2, y2] = c;
    if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
    const a = nodeAt(x1, y1);
    const b = nodeAt(x2, y2);
    // A segment shorter than the tolerance has both ends merged into one node:
    // kept, it would be a self-loop. The merged node stays registered, so a stub
    // dropped on a street still cuts that street.
    if (a === b) continue;
    const meta = isCoords(entry) || !entry ? {} : entry;
    items.push({ index: items.length, c: [x1, y1, x2, y2], a, b, meta, splits: [] });
    bounds.minX = Math.min(bounds.minX, x1, x2);
    bounds.minY = Math.min(bounds.minY, y1, y2);
    bounds.maxX = Math.max(bounds.maxX, x1, x2);
    bounds.maxY = Math.max(bounds.maxY, y1, y2);
  }
  return { items, bounds };
}

/**
 * Register a segment in every cell its traversal covers, walked column by
 * column: within one column the cells it covers are one contiguous run. Each
 * run is widened by `cell` on every side, which absorbs the rounding of a
 * crossing that lands on a cell edge.
 *
 * Pass two rests on one invariant: two segments that cross share at least one
 * cell of this index. Sampled points along the line do not hold it. See
 * docs/battlemap/DECISIONS.md, "The road graph is planar, because a city is
 * not a chain".
 * @param {Segment} c
 * @param {{cell: number, coarse: number}} widths
 * @param {(key: string) => void} add
 */
function coverCells([x1, y1, x2, y2], { cell, coarse }, add) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const firstCol = Math.floor((Math.min(x1, x2) - cell) / coarse);
  const lastCol = Math.floor((Math.max(x1, x2) + cell) / coarse);
  for (let cx = firstCol; cx <= lastCol; cx++) {
    let ya;
    let yb;
    if (!dx) {
      ya = Math.min(y1, y2);
      yb = Math.max(y1, y2);
    } else {
      // The stretch of the line inside this column, clamped to the segment's
      // own ends so the padding column past each end reads that end's y.
      let t0 = (cx * coarse - cell - x1) / dx;
      let t1 = ((cx + 1) * coarse + cell - x1) / dx;
      if (t0 > t1) [t0, t1] = [t1, t0];
      t0 = Math.max(0, Math.min(1, t0));
      t1 = Math.max(0, Math.min(1, t1));
      ya = Math.min(y1 + t0 * dy, y1 + t1 * dy);
      yb = Math.max(y1 + t0 * dy, y1 + t1 * dy);
    }
    const firstRow = Math.floor((ya - cell) / coarse);
    const lastRow = Math.floor((yb + cell) / coarse);
    for (let cy = firstRow; cy <= lastRow; cy++) add(cellKey(cx, cy));
  }
}

/**
 * The coarse grid: each cell lists the items covering it, in item order.
 * @param {Item<unknown>[]} items
 * @param {number} cell
 * @param {number} coarse
 * @returns {SegmentGrid}
 */
function buildGrid(items, cell, coarse) {
  /** @type {SegmentGrid} */
  const grid = new Map();
  for (const item of items) {
    coverCells(item.c, { cell, coarse }, (key) => {
      const list = grid.get(key) ?? [];
      list.push(item);
      grid.set(key, list);
    });
  }
  return grid;
}

/**
 * Pass two: crossings, registered as nodes through `nodeAt`, so a crossing
 * that lands on an existing end (a T) resolves to that end. A cell lists its
 * items in item order, so each pair is met as `(lower, higher)`.
 * @param {SegmentGrid} grid
 * @param {number} count  how many items there are
 * @param {(x: number, y: number) => number} nodeAt
 */
function noteCrossings(grid, count, nodeAt) {
  /** @type {Set<number>} */
  const tested = new Set();
  for (const list of grid.values()) {
    for (const [p, first] of list.entries()) {
      for (const second of list.slice(p + 1)) {
        const pair = first.index * count + second.index;
        if (tested.has(pair)) continue;
        tested.add(pair);
        const hit = segmentMeeting(first.c, second.c);
        if (hit) nodeAt(hit.x, hit.y);
      }
    }
  }
}

/**
 * The items listed in the nine cells around one cell, column by column.
 * @param {SegmentGrid} grid
 * @param {number} cx
 * @param {number} cy
 * @returns {Item<unknown>[]}
 */
function itemsAround(grid, cx, cy) {
  /** @type {Item<unknown>[]} */
  const found = [];
  for (let ox = -1; ox <= 1; ox++) {
    for (let oy = -1; oy <= 1; oy++) found.push(...grid.get(cellKey(cx + ox, cy + oy)) ?? []);
  }
  return found;
}

/**
 * Pass three: which nodes lie ON which segment, walked from the nodes out.
 * Each item's `splits` collects where along it a node lies.
 * @param {object} scan
 * @param {GraphNode[]} scan.nodes
 * @param {SegmentGrid} scan.grid
 * @param {number} scan.coarse
 * @param {number} scan.tolerance
 */
function attachSplits({ nodes, grid, coarse, tolerance }) {
  for (const [n, node] of nodes.entries()) {
    const seen = new Set();
    for (const item of itemsAround(grid, Math.floor(node.x / coarse), Math.floor(node.y / coarse))) {
      if (seen.has(item)) continue;
      seen.add(item);
      const at = nearestPointOnSegment(node.x, node.y, item.c);
      if (at.distance <= tolerance) item.splits.push({ t: at.t, node: n });
    }
  }
}

/**
 * Pass four: cut each segment at its nodes, in order along it, and emit one
 * edge per span. Span ends are taken from the original line, not the node
 * coordinates, so the pieces stay collinear with the wall.
 * @template M
 * @param {Item<M>[]} items
 * @param {GraphNode[]} nodes  each given the edges that end on it
 * @returns {GraphEdge<M>[]}
 */
function emitEdges(items, nodes) {
  /** @type {GraphEdge<M>[]} */
  const edges = [];
  for (const it of items) {
    const [x1, y1, x2, y2] = it.c;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const along = [...it.splits, { t: 0, node: it.a }, { t: 1, node: it.b }].sort((p, q) => p.t - q.t);
    // One appearance per node, at the smallest `t` it was found at, so every
    // emitted span runs between two distinct nodes (not distinct positions).
    /** @type {Split[]} */
    const cut = [];
    const placed = new Set();
    for (const s of along) {
      if (placed.has(s.node)) continue;
      placed.add(s.node);
      cut.push(s);
    }
    for (const [k, to] of cut.entries()) {
      const from = cut[k - 1];
      if (!from) continue;
      const ax = x1 + from.t * dx;
      const ay = y1 + from.t * dy;
      const bx = x1 + to.t * dx;
      const by = y1 + to.t * dy;
      const index = edges.length;
      edges.push({ a: from.node, b: to.node, length: Math.hypot(bx - ax, by - ay), seg: [ax, ay, bx, by], meta: it.meta });
      nodes[from.node]?.edges.push(index);
      nodes[to.node]?.edges.push(index);
    }
  }
  return edges;
}

/**
 * Join segments into the PLANAR graph they draw: every place two of them touch
 * is a node, and a segment is emitted as one edge per span between consecutive
 * nodes on it.
 *
 * Two endpoints within `tolerance` are ONE node. A junction in the middle of a
 * line (a T, an X) is noded too: the ends are noded, then the crossings, then
 * each segment is cut at every node that lies on it. See
 * docs/battlemap/DECISIONS.md, "The road graph is planar, because a city is not
 * a chain".
 *
 * One drawn segment becomes SEVERAL edges, all sharing one `meta` object (the
 * one the caller passed in), so a consumer counts roads by `meta`, never by
 * edge index. A segment shorter than the tolerance is no edge, but its merged
 * endpoint is still a node and cuts whatever it lies on. A segment's spans may
 * fall short of its drawn length by at most the tolerance, where an end merges
 * into a node inside it. A span of zero length between two distinct nodes is
 * kept: it is the only thing joining them.
 *
 * Pass `{c, …}` objects and the rest rides along on each edge's `meta`.
 *
 * @template {SegmentEntry} M
 * @param {ReadonlyArray<ReadonlyArray<number> | M | null | undefined> | null | undefined} segments
 * @param {number} [tolerance] pixels within which two endpoints are one node
 * @returns {Graph<M | Record<string, never>>}
 */
export function joinSegments(segments, tolerance = DEFAULT_TOLERANCE) {
  // Endpoints are bucketed by a grid one tolerance wide, so finding the node a
  // point belongs to reads nine buckets, not every node.
  const cell = Math.max(tolerance, 1);
  const { nodes, nodeAt } = nodeIndex(tolerance, cell);

  // Pass one: the segments worth keeping, and their ends as nodes.
  const { items, bounds } = collectItems(segments, nodeAt);
  if (!items.length) return { nodes, edges: [], tolerance };

  // A second, coarser grid holding segments rather than points, for the two
  // passes that ask "what is near here". The cell is at least two tolerances
  // wide, so a point within a tolerance of a segment is found in the nine cells
  // around it, and it grows with the drawing's extent.
  const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, 1);
  const coarse = Math.max(2 * cell, span / COARSE_DIVISIONS);
  const grid = buildGrid(items, cell, coarse);

  noteCrossings(grid, items.length, nodeAt);
  attachSplits({ nodes, grid, coarse, tolerance });
  return { nodes, edges: emitEdges(items, nodes), tolerance };
}

/**
 * Cheapest distances from one or more starting nodes, over edge lengths.
 *
 * Several sources, because a point off the network enters it part-way along an
 * edge, from both ends of that edge at their own distances.
 *
 * @param {Graph<unknown>} graph from `joinSegments`
 * @param {ReadonlyArray<{node: number, dist: number}> | null | undefined} sources
 * @returns {{dist: Map<number, number>, via: Map<number, number>}} `via` is the
 *   edge each node was reached by, which is what rebuilds the route.
 */
export function reachFrom(graph, sources) {
  /** @type {Map<number, number>} */
  const dist = new Map();
  /** @type {Map<number, number>} */
  const via = new Map();
  /** @type {Set<number>} */
  const open = new Set();
  for (const s of sources ?? []) {
    if (!graph.nodes[s.node]) continue;
    const d = s.dist || 0;
    const known = dist.get(s.node);
    if (known === undefined || d < known) dist.set(s.node, d);
    open.add(s.node);
  }
  for (let at = cheapest(open, dist); at; at = cheapest(open, dist)) {
    open.delete(at.node);
    for (const e of graph.nodes[at.node]?.edges ?? []) {
      const edge = graph.edges[e];
      if (!edge) continue;
      const far = farEnd(edge, at.node);
      const d = at.dist + edge.length;
      const known = dist.get(far);
      if (known === undefined || d < known - DISTANCE_EPSILON) {
        dist.set(far, d);
        via.set(far, e);
        open.add(far);
      }
    }
  }
  return { dist, via };
}

/**
 * The unsettled node with the least distance (the earlier on a tie), or null when none is left.
 * A linear scan: a street network is small.
 * @param {Set<number>} open
 * @param {Map<number, number>} dist
 * @returns {{node: number, dist: number} | null}
 */
function cheapest(open, dist) {
  /** @type {{node: number, dist: number} | null} */
  let best = null;
  for (const node of open) {
    const d = dist.get(node) ?? Infinity;
    if (!best || d < best.dist) best = { node, dist: d };
  }
  return best;
}

/**
 * The node at the other end of an edge.
 * @param {{a: number, b: number}} edge
 * @param {number} at  one end of it
 * @returns {number}
 */
const farEnd = (edge, at) => (edge.a === at ? edge.b : edge.a);

/**
 * The cheapest walk between two nodes of the graph, or null when they are not
 * connected: two networks that do not meet have no walk between them.
 *
 * @param {Graph<unknown>} graph
 * @param {number} from
 * @param {number} to
 * @returns {{nodes: number[], edges: number[], length: number}|null}
 */
export function shortestPath(graph, from, to) {
  if (!graph.nodes[from] || !graph.nodes[to]) return null;
  if (from === to) return { nodes: [from], edges: [], length: 0 };
  const { dist, via } = reachFrom(graph, [{ node: from, dist: 0 }]);
  const length = dist.get(to);
  if (length === undefined) return null;

  const path = [to];
  const used = [];
  let at = to;
  // Walk the `via` chain back to the source; it cannot cycle, since every node
  // was reached from a strictly cheaper one.
  while (at !== from) {
    const e = via.get(at);
    const edge = e === undefined ? undefined : graph.edges[e];
    if (e === undefined || !edge) return null;
    used.unshift(e);
    at = farEnd(edge, at);
    path.unshift(at);
  }
  return { nodes: path, edges: used, length };
}

/**
 * The nearest place on the network to a point: which edge, where along it, and
 * how far off the lines the point is.
 *
 * @param {Graph<unknown>} graph
 * @param {Point} point
 * @returns {{edge: number, x: number, y: number, t: number, distance: number}|null}
 */
export function nearestOnGraph(graph, point) {
  /** @type {{edge: number, x: number, y: number, t: number, distance: number} | null} */
  let best = null;
  for (const [e, edge] of graph.edges.entries()) {
    const at = nearestPointOnSegment(point.x, point.y, edge.seg);
    if (!best || at.distance < best.distance) best = { edge: e, ...at };
  }
  return best;
}

/**
 * The bends of a walk along the network: where it joins the lines, each node it passes, where it leaves them.
 *
 * @param {Graph<unknown>} graph
 * @param {Point} from  on the first edge
 * @param {Point} to  on the last edge
 * @param {number[]} edges  in the order they are followed
 * @returns {Point[]}
 */
function bendsOf(graph, from, to, edges) {
  const bends = edges.slice(1).flatMap((e, i) => {
    const [before, next] = [graph.edges[edges[i] ?? -1], graph.edges[e]];
    const node = before && next && [before.a, before.b].find((n) => n === next.a || n === next.b);
    const at = node === undefined ? undefined : graph.nodes[node];
    return at ? [{ x: at.x, y: at.y }] : [];
  });
  return [{ x: from.x, y: from.y }, ...bends, { x: to.x, y: to.y }];
}

/**
 * How far it is ALONG the network from one point to another, and the bends of that walk.
 *
 * Neither end need be on the lines. Each is attached at its nearest projection
 * and the legs to those projections are reported separately (`offRoadFrom`,
 * `offRoadTo`): a caller pricing a road's surface wants `along` alone, and one
 * pricing a journey wants the sum.
 *
 * **Null when NEITHER end is within `reach`**; one end within reach is enough
 * (stepping onto the road, or off it). Null too when the two ends attach to
 * networks that do not meet.
 *
 * @param {Graph<unknown>} graph from `joinSegments`
 * @param {object} ends
 * @param {Point} ends.from
 * @param {Point} ends.to
 * @param {number} [ends.reach] how far off the lines still counts as on them
 * @returns {{along: number, offRoadFrom: number, offRoadTo: number,
 *   edges: number[], points: Point[]}|null}
 */
export function pathLengthAlong(graph, { from, to, reach = 0 }) {
  const a = nearestOnGraph(graph, from);
  const b = nearestOnGraph(graph, to);
  if (!a || !b) return null;
  if (a.distance > reach && b.distance > reach) return null;

  const edgeA = graph.edges[a.edge];
  const edgeB = graph.edges[b.edge];
  if (!edgeA || !edgeB) return null;
  /**
   * @param {number} along
   * @param {number[]} edges
   */
  const result = (along, edges) => ({
    along,
    offRoadFrom: a.distance,
    offRoadTo: b.distance,
    edges,
    points: bendsOf(graph, a, b, edges),
  });

  // Both ends part-way along the SAME edge: the walk between them never
  // reaches either node, so no search would find it.
  if (a.edge === b.edge) return result(Math.abs(a.t - b.t) * edgeA.length, [a.edge]);

  const { dist, via } = reachFrom(graph, [
    { node: edgeA.a, dist: a.t * edgeA.length },
    { node: edgeA.b, dist: (1 - a.t) * edgeA.length },
  ]);
  const exits = [
    { node: edgeB.a, tail: b.t * edgeB.length },
    { node: edgeB.b, tail: (1 - b.t) * edgeB.length },
  ].flatMap((e) => {
    const reached = dist.get(e.node);
    return reached === undefined ? [] : [{ node: e.node, total: reached + e.tail }];
  });
  const [firstExit, ...otherExits] = exits;
  if (!firstExit) return null;

  // Whichever end of the exit edge is cheaper to reach.
  const winner = otherExits.reduce((best, e) => (e.total < best.total ? e : best), firstExit);

  // The edges actually followed, entry and exit included.
  const edges = [b.edge];
  let at = winner.node;
  for (let e = via.get(at); e !== undefined; e = via.get(at)) {
    edges.unshift(e);
    const edge = graph.edges[e];
    if (!edge) break;
    at = farEnd(edge, at);
  }
  edges.unshift(a.edge);
  return result(winner.total, [...new Set(edges)]);
}
