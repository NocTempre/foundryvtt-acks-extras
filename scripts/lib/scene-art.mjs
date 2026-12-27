// @ts-check
/* global game */
/**
 * The pictures a plain window wears: a scene from the Judge's own books, or
 * another the Judge names in the module's settings, and a thing's own picture.
 * With neither, a window draws without one.
 */
import { BOOK_ART_DOC, texturesUnder, treasureArt } from "./book-art.mjs";
import { LANG_PREFIX, MADE_WITH_IMG, MINTED_ITEM_IMG, MODULE_ID } from "./constants.mjs";
import { ensure } from "./tables.mjs";
import { askPicture } from "./ask.mjs";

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

/** What the kind of every general picture opens with. */
const GENERAL = "players-";

/**
 * The pictures of the imported books that show nobody and no place in particular.
 * @returns {{key: string, src: string}[]} `key` is the word that names the picture
 */
export const generalArt = () => texturesUnder(GENERAL).map(({ kind, src }) => ({ key: kind.slice(GENERAL.length), src }));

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

/** @typedef {{uuid: string, name: string, img?: string | null, system: object, update: (changes: object) => Promise<unknown>}} Abstract an actor that stands for no single body: a party, a place, a faction, a domain */

/**
 * The picture an actor's own `system.banner` names.
 * @param {{system: object}} actor
 * @returns {string}
 */
const bannerOf = ({ system }) => ("banner" in system && typeof system.banner === "string" ? system.banner : "");

/**
 * What `window-head.hbs` reads for an abstract actor: the thick bar, the scene across it, and beside
 * a scene the picture of whoever leads there, where the actor has none of its own. It is read off the
 * leader as it is drawn, never kept.
 * @param {{system: object, img?: string | null, type?: string}} actor
 * @param {{img?: string | null, type?: string} | null} [leader] as this seat may know them
 * @returns {{abstract: true, headScene: string, headPicture: string}}
 */
export const abstractHead = (actor, leader = null) => {
  const headScene = bannerOf(actor);
  return { abstract: true, headScene, headPicture: headScene && leader && !ownPicture(actor) ? ownPicture(leader) : "" };
};

/** Put the scene of an abstract actor, or of a fight, in its sheet's menu, for a seat that may edit it. Called once, at `init`. */
export function installHeadScene() {
  for (const hook of /** @type {const} */ (["getHeaderControlsActorSheetV2", "getHeaderControlsItemSheetV2"])) {
    Hooks.on(/** @type {"getHeaderControlsActorSheetV2"} */ (hook), (app, entries) => {
      const actor = /** @type {Abstract} */ (/** @type {unknown} */ (app.document));
      if (!("banner" in actor.system) || !app.isEditable) return;

      const list = /** @type {unknown[]} */ (/** @type {unknown} */ (entries));
      list.push({
        action: "acksExtrasHeadScene",
        icon: "fa-solid fa-panorama",
        label: `${LANG_PREFIX}.windowHead.scene`,
        onClick: async () => {
          const banner = await askPicture({ title: game.i18n.format(`${LANG_PREFIX}.windowHead.sceneTitle`, { name: actor.name }), label: game.i18n.localize(`${LANG_PREFIX}.windowHead.scene`), value: bannerOf(actor), hint: game.i18n.localize(`${LANG_PREFIX}.windowHead.sceneHint`) });
          if (banner !== null) await actor.update({ "system.banner": banner });
        },
      }, {
        action: "acksExtrasHeadPicture",
        icon: "fa-solid fa-image-portrait",
        label: `${LANG_PREFIX}.windowHead.picture`,
        onClick: async () => {
          const label = game.i18n.localize(`${LANG_PREFIX}.windowHead.picture`);
          const img = await askPicture({ title: game.i18n.format(`${LANG_PREFIX}.windowHead.pictureTitle`, { name: actor.name }), label, value: ownPicture(actor), hint: game.i18n.localize(`${LANG_PREFIX}.windowHead.pictureHint`) });
          if (img !== null) await actor.update({ img });
        },
      });
    });
  }
}

/** @typedef {{getDefaultArtwork?: (data: {type?: string | undefined}) => {img?: string | null} | null | undefined, DEFAULT_ICON?: string | null}} ArtClass */

/**
 * The pictures that mean "no picture of its own": the one the importer mints gear with, the one an abstract actor is made with, the system's default for the type and Foundry's.
 * @param {unknown} documentClass
 * @param {string | undefined} type
 * @returns {string[]}
 */
export function stockImgsOf(documentClass, type) {
  const klass = /** @type {ArtClass} */ (documentClass);
  return [MINTED_ITEM_IMG, new Map(Object.entries(MADE_WITH_IMG)).get(type ?? ""), klass.getDefaultArtwork?.({ type })?.img, klass.DEFAULT_ICON].flatMap((img) => (typeof img === "string" && img !== "" ? [img] : []));
}

/**
 * @param {{img?: string | null, type?: string, constructor: unknown}} doc
 * @returns {string} its own picture, "" where it wears a stock one
 */
export function ownPicture(doc) {
  const img = doc.img ?? "";
  return stockImgsOf(doc.constructor, doc.type).includes(img) ? "" : img;
}
