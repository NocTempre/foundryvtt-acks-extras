// @ts-check
/* global game */
/**
 * The pictures a plain window wears: a scene from the Judge's own books, or
 * another the Judge names in the module's settings, and a thing's own picture.
 * With neither, a window draws without one.
 */
import { BOOK_ART_DOC, treasureArt } from "./book-art.mjs";
import { LANG_PREFIX, MINTED_ITEM_IMG, MODULE_ID } from "./constants.mjs";
import { ensure } from "./tables.mjs";

/** The partial that draws a scene across the head of a window, from `scene` in its context. */
export const SCENE_TEMPLATE = `modules/${MODULE_ID}/templates/lib/scene.hbs`;

/** Each scene, by the setting that names another picture for it. */
const SCENE_SETTING = Object.freeze({ camp: "campPicture", market: "marketPicture" });

/** @typedef {keyof typeof SCENE_SETTING} Scene */

/** @returns {{register: (scope: string, key: string, data: object) => void, get: (scope: string, key: string) => unknown}} */
const store = () => /** @type {ReturnType<typeof store>} */ (/** @type {unknown} */ (game.settings));

/** Load the pictures the books' import cut, before a read of one. */
export const loadArt = () => ensure(BOOK_ART_DOC);

/**
 * @param {string} kind
 * @returns {string} an imported picture's path, "" where the import has none
 */
export const artOf = (kind) => treasureArt({ side: "texture", kind })?.src ?? "";

/** Register the settings that name another picture for a scene. */
export function registerSceneSettings() {
  const settings = store();
  settings.register(MODULE_ID, "campPicture", { name: `${LANG_PREFIX}.settings.campPicture.name`, hint: `${LANG_PREFIX}.settings.campPicture.hint`, scope: "world", config: true, type: String, filePicker: "image", default: "" });
  settings.register(MODULE_ID, "marketPicture", { name: `${LANG_PREFIX}.settings.marketPicture.name`, hint: `${LANG_PREFIX}.settings.marketPicture.hint`, scope: "world", config: true, type: String, filePicker: "image", default: "" });
}

/**
 * @param {Scene} scene
 * @returns {Promise<string>} the picture's path, "" for none
 */
export async function sceneOf(scene) {
  const named = store().get(MODULE_ID, SCENE_SETTING[scene]);
  if (typeof named === "string" && named) return named;
  await loadArt();
  return artOf(`scene-${scene}`);
}

/** @typedef {{getDefaultArtwork?: (data: {type?: string | undefined}) => {img?: string | null} | null | undefined, DEFAULT_ICON?: string | null}} ArtClass */

/**
 * The pictures that mean "no picture of its own": the one the importer mints gear with, the system's default for the type and Foundry's.
 * @param {unknown} documentClass
 * @param {string | undefined} type
 * @returns {string[]}
 */
export function stockImgsOf(documentClass, type) {
  const klass = /** @type {ArtClass} */ (documentClass);
  return [MINTED_ITEM_IMG, klass.getDefaultArtwork?.({ type })?.img, klass.DEFAULT_ICON].flatMap((img) => (typeof img === "string" && img !== "" ? [img] : []));
}

/**
 * @param {{img?: string | null, type?: string, constructor: unknown}} doc
 * @returns {string} its own picture, "" where it wears a stock one
 */
export function ownPicture(doc) {
  const img = doc.img ?? "";
  return stockImgsOf(doc.constructor, doc.type).includes(img) ? "" : img;
}
