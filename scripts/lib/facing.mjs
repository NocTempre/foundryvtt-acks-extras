// @ts-check
/**
 * Which side of a combatant an attacker stands on: front, flank or rear (RR ch. 6,
 * "Facing, Field of View and Line of Sight", p. 289).
 *
 * A body is `{x, y, w, h}` in CELLS, the top-left corner and the extent, so the
 * caller divides pixels by the grid size and takes `w`/`h` from the token's width
 * and height. The rotation is Foundry's: degrees, zero facing south (+y), 90
 * west, 180 north, 270 east, which is also how core turns a token toward the way
 * it moved and how `formation-model.mjs` `HEADINGS` names its cardinals. A facing
 * snaps to the nearest eighth of a turn, a half step rounding up as formation's
 * `snapHeading` rounds it.
 *
 * The arcs are the book's two diagrams: facing an axis, the three squares ahead
 * (diagonals included) are front, the two at the sides flank and the three behind
 * rear; facing a diagonal, the three squares around the facing are front, the two
 * perpendicular flank and the three behind rear. A larger combatant's front and
 * rear widen by its frontage and its flanks lengthen by its depth. The same arcs
 * are read as angles about the facing, so an attacker beyond reach (a missile, a
 * long weapon) falls in the arc it lies in: front within 67.5 degrees of the
 * facing, rear within 67.5 degrees of its opposite, flank between.
 *
 * Only the arcs are here. What a side is worth is printed, and the caller passes
 * it in. Foundry-free: nothing reads `game`, `canvas` or `CONFIG`.
 */

/** tan 67.5 degrees: how far to the side a point may lie, per unit ahead, and still be in front. */
const ARC_SLOPE = 1 + Math.SQRT2;

/** Absorbs float noise in a bearing that lies exactly on an arc's edge on a gridless scene. */
const EDGE_EPSILON = 1e-9;

/** An attacker nearer than this, in cells, on both axes at once, is next to the target. */
const ADJACENT_BELOW = 1.5;

const S = Math.SQRT1_2;

/** Degrees between one facing step and the next. */
const STEP_DEGREES = 45;

/** Half a cell: a cell's centre lies this far in from its edge. */
const HALF_CELL = 0.5;

/**
 * A body in cells: the top-left corner and the extent.
 *
 * @typedef {{ x: number, y: number, w: number, h: number }} Body
 */

/**
 * The eight facings in the order the rotation runs through them, a step being
 * 45 degrees: the key, and the forward vector in canvas axes (x east, y south),
 * which for step k is `(-sin(45k), cos(45k))`. The diagonals share one constant
 * so a square's diagonal dots to exactly zero against the perpendicular one.
 */
const FACINGS = Object.freeze([
  Object.freeze({ key: "south", x: 0, y: 1 }),
  Object.freeze({ key: "southwest", x: -S, y: S }),
  Object.freeze({ key: "west", x: -1, y: 0 }),
  Object.freeze({ key: "northwest", x: -S, y: -S }),
  Object.freeze({ key: "north", x: 0, y: -1 }),
  Object.freeze({ key: "northeast", x: S, y: -S }),
  Object.freeze({ key: "east", x: 1, y: 0 }),
  Object.freeze({ key: "southeast", x: S, y: S }),
]);

/** The number of facing steps in a full turn. */
const STEP_COUNT = FACINGS.length;

/** The compass key of each facing step, in step order (`"south"`, `"southwest"`, ...). */
export const FACING_KEYS = Object.freeze(FACINGS.map((f) => f.key));

/**
 * A rotation snapped to its facing step, 0 to 7, each 45 degrees on from south.
 * Null where the rotation is not a finite number: no facing is guessed, since a
 * guess would preselect a bonus.
 *
 * @param {unknown} rotation degrees; anything but a finite number is null
 * @returns {number|null}
 */
export function facingStep(rotation) {
  if (typeof rotation !== "number" || !Number.isFinite(rotation)) return null;
  return (((Math.round(rotation / STEP_DEGREES) % STEP_COUNT) + STEP_COUNT) % STEP_COUNT);
}

/**
 * The unit vector a facing step looks along, in canvas axes, or null for a step
 * that is not 0 to 7.
 *
 * @param {number} step from `facingStep`
 * @returns {{x: number, y: number}|null}
 */
export function facingVector(step) {
  const facing = Number.isInteger(step) ? FACINGS[step] : undefined;
  return facing ? { x: facing.x, y: facing.y } : null;
}

/**
 * The span of cell centres a body covers on one axis; a body narrower than a cell is its centre.
 *
 * @param {number | undefined} origin
 * @param {number | undefined} size
 * @returns {[number, number] | null}
 */
function centres(origin, size) {
  if (origin === undefined || size === undefined || !Number.isFinite(origin) || !Number.isFinite(size) || size <= 0) return null;
  return size <= 1 ? [origin + size / 2, origin + size / 2] : [origin + HALF_CELL, origin + size - HALF_CELL];
}

/**
 * The gap between two spans, positive where `a` lies past `b`'s far end, negative before its near end, 0 on overlap.
 *
 * @param {[number, number]} a
 * @param {[number, number]} b
 * @returns {number}
 */
function gap(a, b) {
  if (a[0] > b[1]) return a[0] - b[1];
  if (a[1] < b[0]) return a[1] - b[0];
  return 0;
}

/**
 * The vector from the target's cell nearest the attacker to the attacker's cell
 * nearest the target, in cells. Null where either body is unreadable or the two
 * overlap; a vector with zero on an axis is level with the target on it.
 *
 * @param {Partial<Body> | null | undefined} attacker
 * @param {Partial<Body> | null | undefined} target
 * @returns {{ x: number, y: number } | null}
 */
function offset(attacker, target) {
  const ax = centres(attacker?.x, attacker?.w);
  const ay = centres(attacker?.y, attacker?.h);
  const tx = centres(target?.x, target?.w);
  const ty = centres(target?.y, target?.h);
  if (!ax || !ay || !tx || !ty) return null;
  const dx = gap(ax, tx);
  const dy = gap(ay, ty);
  return dx === 0 && dy === 0 ? null : { x: dx, y: dy };
}

/**
 * Whether the attacker is next to the target: the gap between their nearest
 * cells is under a cell and a half on both axes, so a diagonal neighbour is next
 * to it and a knight's move is not. Overlapping or unreadable bodies are not.
 *
 * @param {{attacker?: Partial<Body> | null, target?: Partial<Body> | null}} [bodies] `{x, y, w, h}` in cells
 * @returns {boolean}
 */
export function isAdjacent({ attacker, target } = {}) {
  const d = offset(attacker, target);
  return d !== null && Math.max(Math.abs(d.x), Math.abs(d.y)) < ADJACENT_BELOW;
}

/**
 * The side of the target the attacker stands on, given the way the target faces.
 *
 * Null where nothing can be said: a hex grid (no arcs are drawn on one), a
 * rotation that is not a finite number, a body with no size, or two bodies that
 * overlap. On a gridless scene an attacker exactly on an arc's edge reads as
 * front where the edge is front's, and as flank where it is rear's.
 *
 * @param {object} args
 * @param {Partial<Body> | null} [args.attacker] in cells
 * @param {Partial<Body> | null} [args.target] in cells
 * @param {number} [args.rotation] the target's rotation, degrees
 * @param {"square"|"gridless"|"hex"} [args.grid]
 * @returns {"front"|"flank"|"rear"|null}
 */
export function attackSide({ attacker, target, rotation, grid } = {}) {
  if (grid !== "square" && grid !== "gridless") return null;
  const step = facingStep(rotation);
  if (step === null) return null;
  const d = offset(attacker, target);
  if (!d) return null;
  const f = FACINGS[step];
  if (!f) return null;
  const ahead = d.x * f.x + d.y * f.y;
  const aside = Math.abs(d.x * f.y - d.y * f.x);
  const slack = grid === "gridless" ? EDGE_EPSILON : 0;
  if (ahead > 0 && aside <= ahead * ARC_SLOPE + slack) return "front";
  if (ahead < 0 && aside <= -ahead * ARC_SLOPE - slack) return "rear";
  return "flank";
}
