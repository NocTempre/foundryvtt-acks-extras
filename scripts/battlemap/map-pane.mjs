// @ts-check
/**
 * A piece of a scene drawn inside a window: the scene's own picture in an SVG
 * whose units are the scene's pixels, so what a caller lays over it stands
 * where the canvas would show it.
 */
import { backgroundSrc } from "./scene-image.mjs";

/** @typedef {{x: number, y: number}} Point */
/** @typedef {{x: number, y: number, width: number, height: number}} Box */
/** @typedef {{sceneX: number, sceneY: number, sceneWidth: number, sceneHeight: number, size: number}} Dimensions */

/** @type {(scene: Scene) => Dimensions} */
export const paneDimensions = (scene) => /** @type {Dimensions} */ (/** @type {unknown} */ (scene.dimensions));

/**
 * What a pane draws of a scene.
 * @param {Scene} scene
 * @param {Box | null} [piece] the part shown, the whole scene where none is given
 * @param {{letters?: number}} [options] how many letters of its labels the pane is wide
 * @returns {{src: string, box: string, x: number, y: number, width: number, height: number, letter: number}} `src` is "" for a scene with no picture, `letter` a label's size in the scene's pixels
 */
export function mapPane(scene, piece = null, { letters = 30 } = {}) {
  const { sceneX: x, sceneY: y, sceneWidth: width, sceneHeight: height } = paneDimensions(scene);
  const shown = piece ?? { x, y, width, height };
  return {
    src: /** @type {string | null} */ (backgroundSrc(scene)) ?? "",
    box: [shown.x, shown.y, shown.width, shown.height].map(Math.round).join(" "),
    x, y, width, height, letter: Math.round(shown.width / letters),
  };
}

/**
 * The piece of a scene that frames some points with room round them, of one shape, cut to the scene where it is larger.
 * @param {Scene} scene
 * @param {Point[]} points
 * @param {{shape: number, least: number, margin?: number}} o `shape` is width against height, `least` the fewest grid cells it is high, `margin` the room as a share of the points' own spread
 * @returns {Box}
 */
export function boxAround(scene, points, { shape, least, margin = 0.35 }) {
  const { sceneX, sceneY, sceneWidth, sceneHeight, size } = paneDimensions(scene);
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  const [left, right, top, bottom] = points.length ? [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] : [sceneX, sceneX + sceneWidth, sceneY, sceneY + sceneHeight];
  const room = points.length ? 1 + margin : 1;
  const wide = Math.max((right - left) * room, (bottom - top) * room * shape, points.length ? least * size * shape : 0);
  const [width, height] = [Math.min(wide, sceneWidth), Math.min(wide / shape, sceneHeight)];
  const inside = (/** @type {number} */ middle, /** @type {number} */ span, /** @type {number} */ from, /** @type {number} */ whole) => Math.min(Math.max(middle - span / 2, from), from + whole - span);
  return { x: inside((left + right) / 2, width, sceneX, sceneWidth), y: inside((top + bottom) / 2, height, sceneY, sceneHeight), width, height };
}

/**
 * Where a press on a pane falls on its scene.
 * @param {MouseEvent} event
 * @returns {Point | null}
 */
export function pointOnMap(event) {
  const svg = /** @type {Element} */ (event.target).closest("svg");
  const matrix = svg?.getScreenCTM();
  if (!matrix) return null;
  const { a, b, c, d, e, f } = matrix.inverse();
  const { clientX: x, clientY: y } = event;
  return { x: Math.round(a * x + c * y + e), y: Math.round(b * x + d * y + f) };
}
