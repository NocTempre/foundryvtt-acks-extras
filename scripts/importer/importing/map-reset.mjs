// @ts-check
/* global Scene, game */
/**
 * A repair sets the book's own maps in the world back: which of them the Adventures are built without, and their turn at
 * the import's end.
 */
import { MODULE_ID } from "../constants.mjs";
import { isOwnMap } from "../adventure-binding.mjs";
import { heldMapOf, shelvedStamps } from "../../location/shelf-map.mjs";

/** The extraction ids of the maps being set back. */
const resetting = /** @type {Set<string>} */ (new Set());

/** @type {(map: Scene.Stored) => string} */
const claimOf = (map) => /** @type {{flags: Record<string, {cookbook?: {id?: string}}|undefined>}} */ (/** @type {unknown} */ (map)).flags[/** @type {string} */ (MODULE_ID)]?.cookbook?.id ?? "";

/**
 * The import's own maps of a repair's scope, as rows of what it deletes.
 * @param {(claim: string, map: object) => boolean} inScope
 * @returns {{type: "Scene", doc: Scene.Stored}[]}
 */
export const ownMaps = (inScope) =>
  game.scenes.filter((map) => isOwnMap(/** @type {Parameters<typeof isOwnMap>[0]} */ (/** @type {unknown} */ (map))) && inScope(claimOf(map), map)).map((doc) => ({ type: "Scene", doc }));

/**
 * The maps among what a repair deletes, taken off its list: they have their own turn (`resettingMaps`).
 * @param {Map<string, object[]>} gone
 * @returns {Scene.Stored[]}
 */
export function splitMaps(gone) {
  const maps = /** @type {Scene.Stored[]} */ (gone.get("Scene") ?? []);
  gone.delete("Scene");
  return maps;
}

/**
 * The world's map an Adventure is built over, or null where a repair is setting it back, so nothing of it is carried.
 * @param {unknown} id
 * @returns {Scene.Stored|null}
 */
export const mapInWorld = (id) => (resetting.has(String(id)) ? null : heldMapOf(id));

/**
 * Leave a map as it stands: it could not be drawn whole.
 * @param {unknown} id
 * @returns {boolean}
 */
export const leaveMap = (id) => resetting.delete(String(id));

/**
 * Runs a repair's import with the Adventures built as if the world held none of `maps`, the import's own. `reset`, for
 * the import's end, then deletes each one and takes it out of the new Adventure of an open book under the same id. A map
 * none of them carries whole, for want of its book's pictures or walls, stands as it was.
 * @param {Scene.Stored[]} maps
 * @param {{isOpen: (book: string) => boolean, takeOut: (book: string, ids: string[]) => Promise<unknown>}} books
 * @param {(reset: () => Promise<void>) => Promise<unknown>} run
 * @returns {Promise<unknown>}
 */
export async function resettingMaps(maps, { isOpen, takeOut }, run) {
  for (const map of maps) resetting.add(claimOf(map));
  try {
    return await run(async () => {
      const waiting = new Set(maps.filter((map) => resetting.has(claimOf(map))).map(({ id }) => id));
      if (waiting.size === 0) return;
      for (const [book, stamp] of await shelvedStamps()) {
        const ids = isOpen(book) ? (stamp.maps ?? []).flatMap(({ scene }) => (scene && waiting.delete(scene) ? [scene] : [])) : [];
        if (ids.length === 0) continue;
        await Scene.deleteDocuments(ids.filter((id) => game.scenes.has(id)));
        await takeOut(book, ids);
      }
    });
  } finally {
    resetting.clear();
  }
}
