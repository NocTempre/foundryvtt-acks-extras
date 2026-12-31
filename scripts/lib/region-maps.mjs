// @ts-check
/** Which imported scenes are a region map, whose picture a Judge may switch. */
import { MODULE_ID } from "./constants.mjs";

/**
 * The cookbook ids of a region's rows this transform names: the output, the
 * rows that are its pictures, and the zones laid over it.
 */
export const REGION_ENTRIES = Object.freeze([
  "ax1.regionMap", "ax3.regionMap", "ax1.zone3", "ax4.zone1", "ax5.zone1", "ax5.zone2", "ax6.zone1",
  "jj.region1Map", "jj.regionMap", "ax6.regionMap", "ax1.p76Map",
]);

/** The pictures of the region's output: rows that stand in no scene of their own. */
const PICTURES = Object.freeze(["ax1.regionMap", "ax3.regionMap", "jj.regionMap", "ax6.regionMap", "ax1.p76Map"]);

/** The zones laid over the region's output. */
const ZONES = Object.freeze(["ax1.zone3", "ax4.zone1", "ax5.zone1", "ax5.zone2", "ax6.zone1"]);

/**
 * How a cookbook id is served: `"output"` for the region's one scene,
 * `"picture"` for a row that is only a picture of it, `"zone"` for a zone laid
 * over it, null for every other id.
 * @param {unknown} id
 * @returns {"output"|"picture"|"zone"|null}
 */
export function regionRoute(id) {
  if (!REGION_ENTRIES.includes(String(id))) return null;
  if (ZONES.includes(String(id))) return "zone";
  return PICTURES.includes(String(id)) ? "picture" : "output";
}

/**
 * The region output a scene is, from the flag its build stamped, or null for a
 * scene that is none or whose stamp holds no scale.
 * @param {{getFlag?: (scope: string, key: string) => {id?: string, pixelsPerPoint?: number} | undefined} | null | undefined} scene
 * @returns {{id: string, pixelsPerPoint: number} | null}
 */
export function regionStampOf(scene) {
  const flag = scene?.getFlag?.(MODULE_ID, "cookbook");
  const pixelsPerPoint = Number(flag?.pixelsPerPoint);
  return flag?.id && regionRoute(flag.id) === "output" && pixelsPerPoint > 0 ? { id: flag.id, pixelsPerPoint } : null;
}
