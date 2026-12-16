// @ts-check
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

/** @typedef {{[key: string]: unknown, _id?: unknown, folder?: unknown, sort?: unknown, ownership?: unknown, _stats?: unknown, flags?: unknown}} CopyableData  A document's data, with the members a copy sheds. */

/**
 * `data` without the id, folder, sort and ownership of the document it was read
 * from, mutated in place and returned. `stats: true` also sheds `_stats`, the
 * source marks core's own import keeps.
 * @template {CopyableData} T
 * @param {T} data a `toObject()` or a plain clone of one
 * @param {{stats?: boolean}} [options]
 * @returns {T}
 */
export function stripForCopy(data, { stats = false } = {}) {
  delete data._id;
  delete data.folder;
  delete data.sort;
  delete data.ownership;
  if (stats) delete data._stats;
  return data;
}

/**
 * Whether a value is an object whose properties can be removed.
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === "object" && value !== null;
}

/**
 * `data` as the world actor made from a library creature starts: stripped of
 * everything `stripForCopy` sheds plus `_stats`, and without the importer's
 * `cookbook` and `templatePart` marks, so removing the imports never takes the
 * copy and nothing reads it as the library's own row. Mutated in place and
 * returned.
 * @template {CopyableData} T
 * @param {T} data an actor's `toObject()`
 * @returns {T}
 */
export function libraryCopyOf(data) {
  stripForCopy(data, { stats: true });
  const flags = data.flags;
  const own = isRecord(flags) ? flags[MODULE_ID] : null;
  if (isRecord(own)) {
    delete own["cookbook"];
    delete own["templatePart"];
  }
  return data;
}
