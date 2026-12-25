// @ts-check
/** The pictures a book prints of its own places, people, creatures and things, each given to the document of that very subject. */
import { ownPicture } from "../../lib/scene-art.mjs";
import { bookPicture } from "./book-pictures.mjs";
import { rowsOfBook } from "./games.mjs";
import { importedActor, importedItem } from "./target.mjs";

/** @typedef {{documentName: string, name: string, img?: string | null, type?: string, constructor: unknown, system: {banner?: string}, update: (data: object) => Promise<unknown>}} Pictured */

/** @type {(id: string) => Promise<unknown>} */
const thingOf = importedItem;

/**
 * Give what a book pictures its picture: a place its scene, anyone and anything else their own. A picture held already stays.
 * @param {string} bookId
 */
export async function fillPictures(bookId) {
  for (const { portraits = {} } of Object.values(rowsOfBook(bookId))) {
    for (const [id, picture] of Object.entries(portraits)) {
      const held = /** @type {Pictured | null} */ (/** @type {unknown} */ (await importedActor(id, { copies: false }) ?? await thingOf(id)));
      if (!held) continue;
      const { banner } = held.system;
      if (banner || (banner === undefined && ownPicture(held))) continue;
      const src = await bookPicture(bookId, id.slice(bookId.length + 1), picture);
      if (!src) continue;
      if (banner === "") await held.update({ system: { banner: src } });
      else await held.update({ img: src, ...(held.documentName === "Actor" ? { "prototypeToken.texture.src": src } : {}) });
    }
  }
}
