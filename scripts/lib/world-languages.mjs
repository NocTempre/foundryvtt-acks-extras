// @ts-check
/**
 * The languages a world holds.
 */
import { libraryRows } from "./library.mjs";

/** The system's item type for a language. */
export const LANGUAGE_TYPE = "language";

/** The library's language index rows, read once its shelves' indexes have landed. */
export async function languageRows() {
  const isLanguage = (/** @type {*} */ row) => row.type === LANGUAGE_TYPE;
  let rows = libraryRows("Item", isLanguage);
  if (rows.pending) {
    await rows.pending;
    rows = libraryRows("Item", isLanguage);
  }
  return rows;
}

/**
 * Every language the library holds as an index row (`{uuid, name, …}`, never a
 * document), one per name, sorted by name. Waits for the shelves' indexes, so
 * the list is whole on a page that has not read them yet.
 *
 * @returns {Promise<{ uuid: string, name: string }[]>}
 */
export async function worldLanguages() {
  const seen = new Map();
  for (const row of await languageRows()) {
    const key = /** @type {*} */ (row.name).toLowerCase();
    if (!seen.has(key)) seen.set(key, row);
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}
