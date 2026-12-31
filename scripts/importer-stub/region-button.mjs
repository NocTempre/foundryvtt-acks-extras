// @ts-check
/* global game, canvas, ui, Hooks, console */
/** The region map's picture button on the Token Controls. Its window is the importer's, loaded by the press. */
import { unswitched } from "../lib/automations.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { notifyFault } from "../lib/notify.mjs";
import { regionStampOf } from "../lib/region-maps.mjs";
import { makeLoc } from "../lib/util.mjs";
import { loadImporter } from "./loader.mjs";

const PICTURE_PREFIX = "ACKS-IMPORTER.regionPicture";
const loc = makeLoc(PICTURE_PREFIX);

/** @typedef {Parameters<typeof regionStampOf>[0] & {canUserModify?: (user: unknown, action: string) => boolean}} Region */

/**
 * Whether the button is drawn for the scene on this seat: the scene is a region
 * output and Foundry lets the user update it.
 * @param {Region | null | undefined} scene
 * @param {unknown} user
 * @returns {boolean}
 */
const mayShowPicture = (scene, user) => Boolean(regionStampOf(scene)) && Boolean(scene?.canUserModify?.(user, "update"));

/**
 * Whether an update's changes touch a scene's ownership, as a nested object or as dotted keys.
 * @param {{ownership?: unknown} | null | undefined} changes
 * @returns {boolean}
 */
const changesOwnership = (changes) => changes?.ownership !== undefined || Object.keys(changes ?? {}).some((key) => key.startsWith("ownership."));

/** Opens the window for the viewed scene. */
async function openPicture() {
  const { module } = await loadImporter();
  try {
    await module.openRegionPicture();
  } catch (error) {
    console.error(`${MODULE_ID} | region map picture`, error);
    notifyFault("error", `${MODULE_ID} | ${loc("failed", { label: loc("tool") })}`);
  }
}

/** Puts the button up. Called once, before the first controls are drawn. */
export function addRegionButton() {
  // Core prepares the controls on a canvas draw only, so a change of the viewed scene's ownership prepares them again.
  Hooks.on("updateScene", unswitched((/** @type {{id: string | null}} */ scene, /** @type {object} */ changes) => {
    if (scene.id === canvas.scene?.id && changesOwnership(changes) && regionStampOf(/** @type {Region} */ (/** @type {unknown} */ (scene)))) void ui.controls.render({ reset: true });
  }));
  // One handler only: a `button: true` tool is called on `onChange` and `onClick` alike.
  Hooks.on("getSceneControlButtons", (/** @type {unknown} */ given) => {
    const controls = /** @type {Record<string, {tools: Record<string, object>} | undefined>} */ (given);
    const tokens = controls["tokens"];
    if (!tokens) return;
    tokens.tools["acksRegionPicture"] = {
      name: "acksRegionPicture",
      title: loc("tool"),
      icon: "fa-solid fa-map",
      button: true,
      visible: mayShowPicture(/** @type {Region} */ (/** @type {unknown} */ (canvas.scene)), game.user),
      onChange: () => {
        // The loader told a failed load itself.
        openPicture().catch(() => null);
      },
    };
  });
}
