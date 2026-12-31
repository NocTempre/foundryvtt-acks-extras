// @ts-check
/**
 * Where a token's centre is: the ONE reading, for every surface that measures,
 * lights or maps from a token's middle (light, mapping, the turn clock, the
 * journey, a trap's crossing, a place's reach). Foundry-free.
 *
 * A token document with `getCenterPoint` answers for itself, which is what keeps
 * a hex scene right: a hex cell is not `grid.size` pixels on both axes, so a
 * footprint read as `width * grid.size` lands off the cell's middle. A document
 * without it (a plain `{x, y, width, height}`, a token kept as data) gets the
 * same footprint worked from the grid's own `sizeX` / `sizeY`, which a square
 * grid states as `size` on both.
 *
 * The centre is read as an OFFSET from the corner, so it can be asked of a
 * corner other than the document's own (where a move began or ended) and be
 * measured from the same part of the token at each end. With no corner given it
 * is the stored one (`settled`). `tokenCorner` is the
 * inverse for a caller holding a centre it must write back as a position.
 */

/** @typedef {{x: number, y: number}} Point */

/** @typedef {{grid?: {size?: number, sizeX?: number, sizeY?: number} | null}} SceneLike  A scene, or the part of one that holds its grid. */

/**
 * @typedef {object} TokenLike  A token document, or `{x, y, width, height}` data.
 * @property {number} x
 * @property {number} y
 * @property {number} [width]  in grid units; a cell when missing
 * @property {number} [height]  in grid units; a cell when missing
 * @property {SceneLike | null} [parent]
 * @property {{x?: unknown, y?: unknown}} [_source]  what is stored, which a move being drawn does not change
 * @property {() => {width: number, height: number} | null | undefined} [getSize]
 * @property {() => Point | null | undefined} [getCenterPoint]
 */

/**
 * A token as it is stored: where its last move put its corner, and how it faces.
 * While a client draws a move, or a turn, the document's own `x`, `y` and
 * `rotation` run through the animation, so a hook on the move reads the place
 * being left. Data without a source answers for itself.
 * @template {object} T
 * @param {T & {_source?: Pick<T, Extract<keyof T, "x" | "y" | "rotation">>}} doc
 * @returns {Pick<T, Extract<keyof T, "x" | "y" | "rotation">>}
 */
export const settled = (doc) => doc._source ?? doc;

/**
 * Where a token's last move put its top-left corner (`settled`), as a point of its own.
 * @param {unknown} doc  a token document, or its data
 * @returns {Point}
 */
export function storedPosition(doc) {
  const { x, y } = settled(/** @type {Point} */ (doc));
  return { x, y };
}

/**
 * The footprint of a token in pixels, one axis at a time, from the grid it stands on.
 * @param {TokenLike | null | undefined} doc
 * @param {SceneLike | null | undefined} scene
 * @returns {{w: number, h: number}}
 */
function footprint(doc, scene) {
  const grid = scene?.grid;

  const sizeX = (grid?.sizeX ?? grid?.size) || 0;

  const sizeY = (grid?.sizeY ?? grid?.size) || 0;
  return { w: ((doc?.width ?? 1) || 0) * sizeX, h: ((doc?.height ?? 1) || 0) * sizeY };
}

/**
 * A token's footprint in pixels, `{w, h}`: a document with `getSize` answers for
 * itself (core's own, which counts a hex token's cells as the grid lays them), a
 * plain object takes the grid's `sizeX` / `sizeY`.
 *
 * @param {TokenLike | null | undefined} doc    a token document, or `{width, height}` in grid units
 * @param {SceneLike | null | undefined} [scene]  the scene whose grid sizes the footprint (default `doc.parent`)
 * @returns {{w: number, h: number}}
 */
export function tokenSize(doc, scene = doc?.parent) {
  if (typeof doc?.getSize === "function") {
    const size = doc.getSize();
    if (size && Number.isFinite(size.width) && Number.isFinite(size.height)) return { w: size.width, h: size.height };
  }
  return footprint(doc, scene);
}

/**
 * The offset from a token's top-left corner to its centre, in pixels.
 *
 * @param {TokenLike | null | undefined} doc    a token document, or `{width, height}` in grid units
 * @param {SceneLike | null | undefined} [scene]  the scene whose grid sizes the footprint (default `doc.parent`)
 * @returns {{dx: number, dy: number}}
 */
export function centreOffset(doc, scene = doc?.parent) {
  if (typeof doc?.getCenterPoint === "function") {
    const c = doc.getCenterPoint();
    if (c && Number.isFinite(c.x) && Number.isFinite(c.y)) return { dx: c.x - doc.x, dy: c.y - doc.y };
  }
  const { w, h } = footprint(doc, scene);
  return { dx: w / 2, dy: h / 2 };
}

/**
 * A token's centre in scene pixels, with its corner at `at` (default: where it is
 * stored to stand).
 *
 * @param {TokenLike} doc
 * @param {SceneLike | null | undefined} [scene]  default `doc.parent`
 * @param {Point} [at]  the top-left corner to measure from
 * @returns {Point}
 */
export function tokenCentre(doc, scene = doc.parent, at = storedPosition(doc)) {
  const { dx, dy } = centreOffset(doc, scene);
  return { x: at.x + dx, y: at.y + dy };
}

/**
 * The top-left corner of a token whose centre is at `centre`: what to write to
 * `x` / `y` to put the token's middle there. The inverse of `tokenCentre`.
 *
 * @param {Point} centre
 * @param {TokenLike | null | undefined} doc
 * @param {SceneLike | null | undefined} [scene]  default `doc.parent`
 * @returns {Point}
 */
export function tokenCorner(centre, doc, scene = doc?.parent) {
  const { dx, dy } = centreOffset(doc, scene);
  return { x: centre.x - dx, y: centre.y - dy };
}

/**
 * Set a token down with its top-left corner at `to`, as a hand lifting it off the map does. Core walks a plain write of a
 * position, and the first wall or floor between, or a stair on the way, ends it there.
 *
 * @param {unknown} token a token document
 * @param {Point & {level?: string, elevation?: number}} to
 * @param {Record<string, unknown>} [options] marks for the update's hooks
 * @returns {Promise<Point>} where the token stands
 */
export async function setTokenDown(token, to, options = {}) {
  await /** @type {{move: (to: object, how: object) => Promise<boolean>}} */ (token).move({ ...to, action: "displace" }, { ...options, animate: false, autoRotate: false, showRuler: false, constrainOptions: { ignoreWalls: true, ignoreCost: true } });
  return storedPosition(token);
}
