// @ts-check
/* global game */
/**
 * The sewers of an underground map: one Region over its tunnels, carrying the
 * sludge a turn in them breathes. The tunnels are lines along their middles, in
 * page points, each piece laid as a strip. The figures fill themselves from the
 * imported table (`formation/sludge-place.mjs`), and a map that holds its
 * Region already keeps it as it stands. The Region states its visibility:
 * core's default draws a locked Region on no layer.
 */
import { SLUDGE_BEHAVIOR_TYPE } from "../../formation/constants.mjs";
import { noteLost } from "../blank-reads.mjs";
import { MODULE_ID } from "../constants.mjs";
import { REGION_VISIBILITY_LAYER } from "../scene-binding.mjs";
import { bookPicture } from "./book-pictures.mjs";
import { stripsOf } from "../transforms/tunnel-strips.mjs";

/** @typedef {{lines: number[][], width: number, picture: import("./book-pictures.mjs").StatedPicture}} StatedSludge */
/** @typedef {{toScene: (x: number, y: number) => number[]}} Placed */
/** @typedef {{regions: Iterable<{getFlag: (scope: string, key: string) => unknown}>, createEmbeddedDocuments: (type: string, data: object[]) => Promise<unknown>}} HeldMap */

/**
 * Lay a map's sludge, where it holds none.
 * @param {{bookId: string, id: string, name: string, stated: StatedSludge, scene: HeldMap, placed: Placed}} job
 * @returns {Promise<boolean>} whether a Region was made
 */
export async function laySludge({ bookId, id, name, stated, scene, placed }) {
  const held = [...scene.regions].some((region) => /** @type {{sludge?: string} | undefined} */ (region.getFlag(MODULE_ID, "cookbook"))?.sludge === id);
  if (held) return false;
  const picture = await bookPicture(bookId, "sludge", stated.picture);
  const shapes = stripsOf(stated.lines, stated.width).map((ring) => ({ type: "polygon", points: ring.flatMap(([x, y]) => placed.toScene(x, y).map((at) => Math.round(at))), hole: false }));
  await scene.createEmbeddedDocuments("Region", [{ name, visibility: REGION_VISIBILITY_LAYER, locked: true, shapes, behaviors: [{ type: SLUDGE_BEHAVIOR_TYPE, name, system: { picture } }], flags: { [MODULE_ID]: { cookbook: { sludge: id, book: bookId } } } }]);
  return true;
}

/** @typedef {{bookId: string, id: string, row: {scene: {sludge?: StatedSludge}}}} MapJob */

/**
 * Lay the sludge of every map a run brought in; one that fails is counted and the run goes on.
 * @param {unknown} jobs the `MapJob`s
 * @param {(id: string, stated: object) => {scene: HeldMap, frame: {placed: Placed}} | null} heldFrame
 * @param {{zones: number, zonesRefused: number}} counts
 */
export async function laySludges(jobs, heldFrame, counts) {
  for (const { bookId, id, row: { scene: { sludge }, scene: map } } of /** @type {MapJob[]} */ (jobs)) {
    const held = sludge ? heldFrame(id, map) : null;
    if (!sludge || !held) continue;
    try {
      const made = await laySludge({ bookId, id, name: game.i18n.localize("ACKS-FORMATION.sludge.name"), stated: sludge, scene: held.scene, placed: held.frame.placed });
      if (made) counts.zones++;
    } catch (error) {
      counts.zonesRefused++;
      noteLost(id);
      console.error(`${MODULE_ID} | the sludge of ${id} could not be laid`, error);
    }
  }
}
