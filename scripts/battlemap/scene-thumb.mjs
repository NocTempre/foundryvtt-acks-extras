// @ts-check
/* global document */
/**
 * A scene's directory preview, drawn from its pictures one at a time and each
 * let go once drawn. Core's own `Scene#createThumbnail` loads every picture of
 * the scene at full size into the canvas's shared store, which keeps them, so
 * a book's maps previewed in a row fill the browser's memory.
 */

import { pictureAt } from "./map-covers.mjs";
import { activeLevel, backgroundSrc } from "./scene-image.mjs";

/** The size of core's own previews, in pixels, and how they are kept. */
const PREVIEW = Object.freeze({ width: 300, height: 100, type: "image/webp", quality: 0.8 });

/** The degrees of half a turn. */
const HALF_TURN = 180;

/** @typedef {{x: number, y: number, width: number, height: number, rotation: number, hidden: boolean, sort: number, levels?: Set<string>, texture: {src: string | null, anchorX: number, anchorY: number}}} TileLike */
/** @typedef {{tiles: Iterable<TileLike>, dimensions: {sceneX: number, sceneY: number, sceneWidth: number, sceneHeight: number}}} SceneLike */

/**
 * The preview of a scene: its background, then every tile that shows on the
 * same level, filling the preview from the scene's middle.
 * @param {SceneLike} scene
 * @returns {Promise<string | null>} a data URL, or null for a scene with no background
 */
export async function sceneThumb(scene) {
  /** @type {unknown} */
  const src = backgroundSrc(scene);
  if (typeof src !== "string" || !src) return null;
  const el = document.createElement("canvas");
  el.width = PREVIEW.width;
  el.height = PREVIEW.height;
  const pen = el.getContext("2d");
  if (!pen) return null;
  const { sceneX, sceneY, sceneWidth, sceneHeight } = scene.dimensions;
  const scale = Math.max(PREVIEW.width / sceneWidth, PREVIEW.height / sceneHeight);
  pen.imageSmoothingQuality = "high";
  pen.translate(PREVIEW.width / 2, PREVIEW.height / 2);
  pen.scale(scale, scale);
  pen.translate(-sceneX - sceneWidth / 2, -sceneY - sceneHeight / 2);
  await drawPicture(pen, src, { x: sceneX, y: sceneY, width: sceneWidth, height: sceneHeight });
  /** @type {unknown} */
  const onScreen = activeLevel(scene);
  const level = /** @type {{id: string} | null} */ (onScreen)?.id;
  const shown = [...scene.tiles].filter((tile) => !tile.hidden && tile.texture.src && (!level || !tile.levels?.size || tile.levels.has(level)));
  for (const { texture, x, y, width, height, rotation } of shown.toSorted((a, b) => a.sort - b.sort)) {
    await drawPicture(pen, String(texture.src), { x, y, width, height, rotation, anchorX: texture.anchorX, anchorY: texture.anchorY });
  }
  return el.toDataURL(PREVIEW.type, PREVIEW.quality);
}

/**
 * Draw one picture and let it go.
 * @param {CanvasRenderingContext2D} pen
 * @param {string} src
 * @param {{x: number, y: number, width: number, height: number, rotation?: number, anchorX?: number, anchorY?: number}} at
 */
async function drawPicture(pen, src, { x, y, width, height, rotation = 0, anchorX = 0, anchorY = 0 }) {
  const picture = await pictureAt(src);
  try {
    pen.save();
    pen.translate(x, y);
    pen.rotate((rotation * Math.PI) / HALF_TURN);
    pen.drawImage(picture, -anchorX * width, -anchorY * height, width, height);
    pen.restore();
  } finally {
    picture.close();
  }
}
