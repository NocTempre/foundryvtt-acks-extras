// @ts-check
/** What a creature's cookbook entry states of its encounter recipe, read from the module's own file the first time it is asked for. */
import { MODULE_ID } from "./constants.mjs";

/** @typedef {import("./recipe-parts.mjs").PartCells} PartCells */
/** @typedef {Map<string, PartCells[]>} BookCells the stated cells of a book's entries, by entry id */

/** @type {Map<string, Promise<BookCells>>} */
const books = new Map();

/**
 * The stated cells of one book, everything else its file holds let go.
 * @param {string} book
 * @returns {Promise<BookCells>}
 */
async function readBook(book) {
  const file = await foundry.utils.fetchJsonWithTimeout(`modules/${MODULE_ID}/cookbook/${book}.json`);
  const entries = /** @type {{entries: Record<string, {recipeCells?: PartCells[]}>}} */ (file).entries;
  return new Map(Object.entries(entries).flatMap(([id, { recipeCells }]) => (recipeCells ? [[id, recipeCells]] : [])));
}

/**
 * The cells the entry a creature was read from states of its recipe; none for a creature no book names, or while
 * the file can't be reached, which the next call tries again.
 * @param {string | undefined} fullId the creature's cookbook id
 * @returns {Promise<PartCells[] | undefined>}
 */
export async function recipeCellsFor(fullId) {
  const [id = ""] = (fullId ?? "").split("#", 1);
  const [book = "", ...rest] = id.split(".");
  if (!rest.length) return undefined;
  const reading = books.get(book) ?? readBook(book);
  books.set(book, reading);
  try {
    return (await reading).get(id);
  } catch (error) {
    books.delete(book);
    console.warn(`${MODULE_ID} | the stated recipe of ${id} was not read`, error);
    return undefined;
  }
}
