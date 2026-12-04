/**
 * The data of a document made to create another from it: what belongs to the
 * original (its id, folder, sort and ownership) is shed, so the copy takes
 * the place it is created in. Pure functions over plain data; the callers
 * take the data from `toObject()` and write the create. Module-internal: not
 * on the lib api.
 *
 * Core's `WorldCollection#fromCompendium` is the import a Judge's own drag
 * makes and is not used here: it is bound to the world collection, stamps the
 * importing user an owner, and keeps `_stats.compendiumSource`, which would
 * make a copy answer the places that look a pack document up by its world
 * copy (`worldPersonOf`, `mountActor`).
 */
import { MODULE_ID } from "./constants.mjs";

/**
 * `data` without the id, folder, sort and ownership of the document it was read
 * from, mutated in place and returned. `stats: true` also sheds `_stats`, the
 * source marks core's own import keeps.
 * @param {object} data a `toObject()` or a plain clone of one
 * @param {{stats?: boolean}} [options]
 * @returns {object}
 */
export function stripForCopy(data, { stats = false } = {}) {
  for (const key of ["_id", "folder", "sort", "ownership"]) delete data[key];
  if (stats) delete data._stats;
  return data;
}

/**
 * `data` as the world actor made from a library creature starts: stripped of
 * everything `stripForCopy` sheds plus `_stats`, and without the importer's
 * `cookbook` and `templatePart` marks, so removing the imports never takes the
 * copy and nothing reads it as the library's own row. Mutated in place and
 * returned.
 * @param {object} data an actor's `toObject()`
 * @returns {object}
 */
export function libraryCopyOf(data) {
  stripForCopy(data, { stats: true });
  if (data.flags?.[MODULE_ID]) {
    delete data.flags[MODULE_ID].cookbook;
    delete data.flags[MODULE_ID].templatePart;
  }
  return data;
}
