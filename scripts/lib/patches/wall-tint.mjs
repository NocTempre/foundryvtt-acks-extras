// @ts-check
/* global foundry */
/**
 * Core patch: the colour a plain wall is drawn in on the Walls layer.
 *
 * Core's `Wall#_getWallColor` answers one colour per wall category. The wrapper
 * asks the function `setWallTint` was given, for the `normal` category alone:
 * a door, a window, a terrain, an ethereal or an invisible wall keeps core's
 * colour, which says what kind it is. Core draws wall lines only while the
 * Walls layer is active, and shows that control to a GM alone.
 */
import { MODULE_ID } from "../constants.mjs";

/** The wrapped method's path, as libWrapper takes it. */
const TARGET = "foundry.canvas.placeables.Wall.prototype._getWallColor";
/** Core's category of a wall that is nothing more than one. */
const PLAIN = "normal";

/** @typedef {{document: WallDocument.Implementation & {getWallCategory: () => string}, _getWallColor?: () => number}} TintedWall a wall as the wrapper is called on it */
/** @typedef {(wall: WallDocument.Implementation) => number | null} WallTint the colour of a wall, null to keep core's */

/** @type {WallTint | null} */
let tint = null;

/**
 * Name the one function that colours plain walls.
 * @param {WallTint | null} fn
 */
export function setWallTint(fn) {
  tint = fn;
}

/**
 * WRAPPER form: core's colour, or the tint's on a plain wall.
 * @this {TintedWall}
 * @param {() => number} wrapped
 * @returns {number}
 */
function onWallColor(wrapped) {
  const color = wrapped();
  if (!tint || this.document.getWallCategory() !== PLAIN) return color;
  return tint(this.document) ?? color;
}

/** @typedef {{canvas?: {placeables?: {Wall?: {prototype?: TintedWall}}}}} CoreNamespace the parts of core's namespace this patch reads */

/** Install at `init`. The only owner of the wrapped method. */
export function installWallTintPatch() {
  const core = typeof foundry === "undefined" ? undefined : /** @type {CoreNamespace} */ (/** @type {unknown} */ (foundry));
  const proto = core?.canvas?.placeables?.Wall?.prototype;
  const original = proto?._getWallColor;
  if (typeof original !== "function") {
    console.warn(`${MODULE_ID} | no Wall#_getWallColor to wrap; every wall keeps core's colour.`);
    return;
  }
  if (globalThis.libWrapper?.register) {
    globalThis.libWrapper.register(MODULE_ID, TARGET, onWallColor, "WRAPPER");
  } else if (proto) {
    /** @this {TintedWall} */
    proto._getWallColor = function _getWallColor() {
      return onWallColor.call(this, () => original.call(this));
    };
  }
}
