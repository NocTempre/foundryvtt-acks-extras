// @ts-check
/**
 * The scene itself as the layer around every zone, where it states anything:
 * `region` carries its name alone, and `scene` marks it. A city map's list is
 * read by the city's own order (`pickIncidentSource`), so it is no layer.
 */
import { encountersOf } from "../battlemap/scene-encounters.mjs";
import { sceneTravelSystem } from "../battlemap/scene-setup.mjs";

/** @typedef {import("./encounter-use.mjs").Holder & import("../battlemap/scene-encounters.mjs").FlagHolder} SceneHolder */

/**
 * @param {SceneHolder | null} scene
 * @returns {import("./encounter-use.mjs").Layer[]} one layer, or none
 */
export function sceneLayer(scene) {
  if (!scene || sceneTravelSystem(scene) === "settlement") return [];
  const fields = encountersOf(scene);
  return fields ? [{ area: Infinity, fields, region: { name: scene.name }, behavior: null, scene }] : [];
}
