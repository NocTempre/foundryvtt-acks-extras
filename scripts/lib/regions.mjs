// @ts-check
/**
 * Scene Regions, read through core.
 *
 * The core Region owns shape, levels, elevation, membership and area; this
 * file only asks it. A module behavior type (a district, an encounter zone, a
 * trap zone) is configuration on a Region, so every question a feature asks
 * about "the zone here" is one of the first six below, and none of them
 * computes a Region's geometry that core keeps:
 *
 * - `regionsUnder` — the Regions a token stands in, as core keeps them
 *   (`TokenDocument#regions`, a footprint test that honours levels).
 * - `behaviorsUnder` — the same Regions' behaviors of a type, every one.
 * - `regionsAt` — the Regions over a point, for a place no token stands on.
 * - `regionRings` — the solid outline of a Region.
 * - `regionDistance` — how far a path lies from a Region, for the trap sweep.
 * - `regionArea` — the area a Region covers.
 *
 * Three more answer other questions. `gridCellsOf` is for a Region whose
 * shapes ARE cells: the grid offsets its `grid` shapes claim, read as data, for
 * a feature that keeps one value per cell (a hex map's country) and enumerates
 * them. `attachedToken` names the token a Region is attached to.
 * `regionPathReach` asks core's segments which Regions a token's path went
 * into, for a move that crosses a Region and ends outside it.
 *
 * The finders answer `{region, behavior}` pairs in the scene's own region
 * order, so a caller that takes the first keeps the same "first zone" answer
 * wherever it asks from. `regionsUnder` and `regionsAt` answer a Region
 * carrying two live behaviors of the type once, with the first;
 * `behaviorsUnder` answers each. A behavior is live when it is not disabled and
 * its Region is not hidden: core turns every behavior of a hidden Region off,
 * so a hidden Region answers nothing from any finder.
 *
 * Foundry-free: every call goes through a document passed in.
 */
import { segmentDistance } from "./wall-geometry.mjs";
import { getPath } from "./dotted-path.mjs";

/** The fewest coordinates of a ring that encloses ground: three points. */
const MIN_RING_COORDS = 6;

/**
 * A Region behavior as the finders read it.
 * @typedef {object} BehaviorLike
 * @property {string} type
 * @property {boolean} [disabled]
 */

/**
 * A Region as the finders read it; a Region document answers to it.
 * @typedef {object} RegionLike
 * @property {boolean} [hidden]
 * @property {Iterable<BehaviorLike> | null} [behaviors]
 */

/**
 * The behavior type a Region's `behaviors` hold.
 * @template {RegionLike} R
 * @typedef {NonNullable<R["behaviors"]> extends Iterable<infer B> ? B : never} BehaviorOf
 */

/**
 * A token as the finders read it: the Regions it stands in, and its scene's.
 * @template {RegionLike} R
 * @typedef {object} StandingToken
 * @property {Set<R> | null} [regions]
 * @property {{regions?: Iterable<R> | null} | null} [parent]
 */

/** @typedef {{x: number, y: number}} Pixel */

/** @typedef {Iterable<{isHole: boolean, points?: number[]}> & {testPoint: (point: Pixel) => boolean, findClosestPoint: (point: Pixel) => Pixel | null}} PolygonTreeLike  A Region's polygon tree: its nodes, and core's point tests. */

/** @typedef {[number, number, number, number]} Segment  A segment of canvas pixels, `[x1, y1, x2, y2]`. */

/**
 * Whether a behavior of a Region acts: it is not disabled and its Region is not
 * hidden. Core's `RegionBehavior#active` is the same test; it is restated here
 * so the finders stay Foundry-free.
 * @param {RegionLike} region
 * @param {BehaviorLike} behavior
 * @returns {boolean}
 */
const live = (region, behavior) => !behavior.disabled && !region.hidden;

/**
 * Every live behavior of `type` on a Region, in the Region's own order.
 * @template {RegionLike} R
 * @param {R} region
 * @param {string} type
 * @yields {BehaviorOf<R>}
 * @returns {Generator<BehaviorOf<R>>}
 */
function* liveBehaviors(region, type) {
  for (const behavior of region.behaviors ?? []) {
    if (behavior.type === type && live(region, behavior)) yield /** @type {BehaviorOf<R>} */ (behavior);
  }
}

/**
 * The first live behavior of `type` on a Region, or undefined.
 * @template {RegionLike} R
 * @param {R} region
 * @param {string} type
 * @returns {BehaviorOf<R> | undefined}
 */
function behaviorOf(region, type) {
  const first = liveBehaviors(region, type).next();
  return first.done ? undefined : first.value;
}

/**
 * Whether a Region or a wall is on one of these Levels. One that names no Level
 * is on every one, and with no Level asked for nothing is left out.
 * @param {{levels?: Iterable<string> | null}} doc
 * @param {Iterable<string | null | undefined> | null | undefined} levels Level ids
 * @returns {boolean}
 */
export function onLevels({ levels: own }, levels) {
  const [mine, asked] = [[...(own ?? [])], [...(levels ?? [])].filter(Boolean)];
  return !mine.length || !asked.length || mine.some((id) => asked.includes(id));
}

/**
 * The Regions a token stands in that carry a live behavior of `type`.
 *
 * Membership is core's: `token.regions` tests the token's whole footprint at
 * its level, at the stored destination of every move. The moving client works
 * it out before the write and every client applies it before `updateToken`
 * fires, so a hook reads the destination's Regions even while its own client
 * draws the move. A Region made or reshaped under a standing token updates it
 * a moment later, in a write of its own. The answer is ordered by the scene's
 * Regions, since the Set is ordered by arrival.
 *
 * @template {RegionLike} R
 * @param {StandingToken<R> | null | undefined} token a token placed on a scene
 * @param {string} type the region behavior sub-type to look for
 * @returns {Array<{region: R, behavior: BehaviorOf<R>}>}
 */
export function regionsUnder(token, type) {
  const standing = token?.regions;
  if (!standing?.size) return [];
  /** @type {Array<{region: R, behavior: BehaviorOf<R>}>} */
  const out = [];
  for (const region of token?.parent?.regions ?? []) {
    if (!standing.has(region)) continue;
    const behavior = behaviorOf(region, type);
    if (behavior) out.push({ region, behavior });
  }
  return out;
}

/**
 * Every live behavior of `type` on the Regions a token stands in, one pair
 * per behavior: `regionsUnder` without its once-per-Region rule, for a feature
 * whose behaviors stack (each trap in a Region is its own). Ordered by the
 * scene's Regions and then by each Region's own behaviors; membership is
 * `regionsUnder`'s.
 *
 * @template {RegionLike} R
 * @param {StandingToken<R> | null | undefined} token a token placed on a scene
 * @param {string} type the region behavior sub-type to look for
 * @returns {Array<{region: R, behavior: BehaviorOf<R>}>}
 */
export function behaviorsUnder(token, type) {
  const standing = token?.regions;
  if (!standing?.size) return [];
  /** @type {Array<{region: R, behavior: BehaviorOf<R>}>} */
  const out = [];
  for (const region of token?.parent?.regions ?? []) {
    if (!standing.has(region)) continue;
    for (const behavior of liveBehaviors(region, type)) out.push({ region, behavior });
  }
  return out;
}

/**
 * The Regions over a point of a scene that carry a live behavior of `type`.
 *
 * `region.testPoint` applies the Region's own elevation range (the floor
 * inclusive, the ceiling only when the Region says so, and a flat Region at
 * its one elevation) and its shapes, holes and wall restriction included. A
 * `level` (a Level id) first drops the Regions that belong to other Levels;
 * a Region naming no Level belongs to every one, and so does every Region of
 * a scene with no Levels. With no `level` the Level test is skipped, since
 * core's `includedInLevel` takes an id or a Level and throws on neither.
 *
 * @template {RegionLike & {includedInLevel: (level: string) => boolean, testPoint: (point: {x: number, y: number, elevation: number}) => boolean}} R
 * @param {{regions?: Iterable<R> | null} | null | undefined} scene
 * @param {Pixel} point canvas pixels
 * @param {{elevation?: number, level?: string | undefined} | undefined} where the point's elevation
 *   (default 0, the scene's ground) and, where known, the Level it is on
 * @param {string} type the region behavior sub-type to look for
 * @returns {Array<{region: R, behavior: BehaviorOf<R>}>}
 */
export function regionsAt(scene, point, { elevation = 0, level } = {}, type) {
  /** @type {Array<{region: R, behavior: BehaviorOf<R>}>} */
  const out = [];
  for (const region of scene?.regions ?? []) {
    const behavior = behaviorOf(region, type);
    if (!behavior) continue;
    if (level && !region.includedInLevel(level)) continue;
    if (region.testPoint({ x: point.x, y: point.y, elevation })) out.push({ region, behavior });
  }
  return out;
}

/**
 * A Region's solid outlines as closed rings of `[x, y, x, y, …]` canvas pixels.
 *
 * Read off core's `polygonTree`, the Region's shapes already combined (curves
 * tessellated, a `grid` shape's cells merged into their outer boundary, a
 * hole cut out, the wall restriction applied). Holes are left out. An island
 * standing inside a hole is solid again and is a ring of its own.
 *
 * @param {{polygonTree?: Iterable<{isHole: boolean, points?: number[]}> | null} | null | undefined} region
 * @returns {number[][]} one ring per solid node; empty for a Region with no
 *   geometry
 */
export function regionRings(region) {
  /** @type {number[][]} */
  const rings = [];
  for (const node of region?.polygonTree ?? []) {
    if (node.isHole) continue;
    const points = node.points ?? [];
    if (points.length >= MIN_RING_COORDS) rings.push([...points]);
  }
  return rings;
}

/**
 * The edge from point `i` to the next point of a ring, wrapping at its end.
 * @param {number[]} points `[x, y, x, y, …]`
 * @param {number} i the index of the edge's first point
 * @returns {Segment}
 */
function ringEdge(points, i) {
  const next = (i + 1) % (points.length / 2);
  return [points[i * 2] ?? 0, points[i * 2 + 1] ?? 0, points[next * 2] ?? 0, points[next * 2 + 1] ?? 0];
}

/**
 * How far a segment lies from the ground a Region covers, in canvas pixels; 0
 * where either end stands on it or the stretch between crosses it.
 *
 * Each end is asked of core's `polygonTree`: `testPoint` says whether it is
 * inside, and `findClosestPoint` gives the nearest point of the covered ground
 * (a hole's rim counts, so a point standing in a hole measures to the hole's
 * edge, not to the outer outline). Core has no segment-to-tree question, so a
 * moving segment adds the stretch between its ends: its closest approach to
 * every edge of every node, holes included, found with `segmentDistance`. A
 * zero-length segment, a standing party, is answered by core alone.
 *
 * The test is planar: the Region's elevation range and Levels are not applied,
 * which is what a distance sweep over a scene's traps measures.
 *
 * @param {{polygonTree?: PolygonTreeLike | null} | null | undefined} region
 * @param {Segment} seg canvas pixels
 * @returns {number} Infinity for a Region with no geometry
 */
export function regionDistance(region, seg) {
  const tree = region?.polygonTree;
  if (!tree) return Infinity;
  const [x1, y1, x2, y2] = seg;
  let best = Infinity;
  for (const p of [{ x: x1, y: y1 }, { x: x2, y: y2 }]) {
    if (tree.testPoint(p)) return 0;
    const near = tree.findClosestPoint(p);
    if (near) best = Math.min(best, Math.hypot(near.x - p.x, near.y - p.y));
  }
  if (x1 === x2 && y1 === y2) return best;
  for (const node of tree) {
    const pts = node.points ?? [];
    for (let i = 0; i < pts.length / 2; i++) {
      best = Math.min(best, segmentDistance(seg, ringEdge(pts, i)));
      if (best === 0) return 0;
    }
  }
  return best;
}

/**
 * The area a Region covers, in square canvas pixels: core's `region.area`, the
 * combined polygons' area less its holes. Shapes drawn over one another count
 * once, since core has merged them before measuring.
 *
 * @param {{area?: number} | null | undefined} region
 * @returns {number}
 */
export function regionArea(region) {
  return region?.area ?? 0;
}

/**
 * The token a Region is attached to, or null: read by id through the Region's
 * scene, whether `attachment.token` holds the id (the source, the server) or
 * the TokenDocument core's client prepares from it. A deleted token answers
 * null since the scene no longer holds it.
 *
 * @template T
 * @param {{
 *   attachment?: {token?: string | {id?: string | null} | null},
 *   _source?: object,
 *   parent?: {tokens?: {get: (id: string) => T | undefined}} | null,
 * } | null | undefined} region
 * @returns {T | null}
 */
export function attachedToken(region) {
  const ref = region?.attachment?.token;
  const stored = getPath(region?._source, "attachment.token");
  const id = typeof ref === "string" ? ref : (ref?.id ?? (typeof stored === "string" ? stored : null));
  return id ? (region?.parent?.tokens?.get(id) ?? null) : null;
}

/**
 * The grid offsets a Region claims: the union of its `grid` shapes' offsets, a
 * hole shape left out, each cell once in the order first met. Read off the
 * shapes' own data, so a cell a Judge added or removed with core's grid tool
 * is in the answer the moment the document says so; no polygon is built and
 * nothing is cached here (core keeps the offsets as a set of its own).
 *
 * @param {{shapes?: Iterable<{type: string, hole?: boolean, offsets?: Iterable<{i: number, j: number}>}> | null} | null | undefined} region
 * @returns {Array<{i: number, j: number}>}
 */
export function gridCellsOf(region) {
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {Array<{i: number, j: number}>} */
  const out = [];
  for (const shape of region?.shapes ?? []) {
    if (shape.type !== "grid" || shape.hole) continue;
    for (const { i, j } of shape.offsets ?? []) {
      const key = `${i}:${j}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ i, j });
    }
  }
  return out;
}

/**
 * The ENTER segment type, or undefined where the world exposes no segment types.
 * @returns {number | undefined}
 */
function enterSegment() {
  return worldConstants()?.REGION_MOVEMENT_SEGMENTS?.ENTER;
}

/**
 * Core's constants, or undefined where no world is loaded (an offline suite).
 * @returns {{REGION_MOVEMENT_SEGMENTS?: {ENTER?: number}} | undefined}
 */
function worldConstants() {
  return globalThis.CONST;
}

/**
 * Which Regions of a type a token's path went into, read through core's own
 * segments (`TokenDocument#segmentizeRegionMovementPath`), so a drag straight
 * through a Region is met though the token ends outside it.
 *
 * `touched` holds every Region with a live behavior of `type` that any
 * segment of the path lay in; `entered` those an ENTER segment crossed into;
 * `at` maps each of `entered` to the token position that segment ended on (the
 * token's own corner, as the waypoints are). A token with no such method, a
 * path of fewer than two waypoints and a scene with no Regions answer empty,
 * and so does a world that exposes no segment types.
 *
 * @template {RegionLike & {id: string}} R
 * @template W
 * @param {{
 *   segmentizeRegionMovementPath?: (region: R, waypoints: W[]) => {type: number, to: {x: number, y: number, elevation: number}}[],
 *   parent?: {regions?: Iterable<R> | null} | null,
 * } | null | undefined} token a token placed on a scene
 * @param {string} type the region behavior sub-type to look for
 * @param {W[]} waypoints `[movement.origin, ...movement.passed.waypoints]`
 * @returns {{touched: string[], entered: string[], at: Map<string, {x: number, y: number, elevation?: number}>}}
 */
export function regionPathReach(token, type, waypoints) {
  /** @type {{touched: string[], entered: string[], at: Map<string, {x: number, y: number, elevation?: number}>}} */
  const out = { touched: [], entered: [], at: new Map() };
  const enter = enterSegment();
  if (typeof token?.segmentizeRegionMovementPath !== "function" || enter === undefined) return out;
  if (waypoints.length < 2) return out;
  for (const region of token.parent?.regions ?? []) {
    if (!behaviorOf(region, type)) continue;
    const segments = token.segmentizeRegionMovementPath(region, waypoints);
    if (!segments.length) continue;
    out.touched.push(region.id);
    const crossing = segments.find((segment) => segment.type === enter);
    if (!crossing) continue;
    out.entered.push(region.id);
    out.at.set(region.id, { x: crossing.to.x, y: crossing.to.y, elevation: crossing.to.elevation });
  }
  return out;
}
