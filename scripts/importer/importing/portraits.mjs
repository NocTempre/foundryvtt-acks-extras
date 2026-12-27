// @ts-check
/** The pictures a book prints of its own places, people, creatures and things, each given to the document of that very subject. */
import { ownPicture } from "../../lib/scene-art.mjs";
import { bookPicture } from "./book-pictures.mjs";
import { rowsOfBook } from "./games.mjs";
import { importedActor, importedItem } from "./target.mjs";

/** @typedef {{documentName: string, name: string, img?: string | null, type?: string, constructor: unknown, prototypeToken?: {texture: {src?: string | null}}, system: {banner?: string}, update: (data: object) => Promise<unknown>}} Pictured */

/** @typedef {import("./book-pictures.mjs").StatedPicture & {head?: object}} Portrait `head` is the crop a token wears; without one it wears the whole picture */

/** @type {(id: string) => Promise<unknown>} */
const thingOf = importedItem;

/**
 * What a document's token wears beside its picture: the head, where one is stated. A token's own picture stays.
 * @param {string} bookId
 * @param {string} stem the picture's own
 * @param {{held: Pictured, page: number, head?: object | undefined, src: string}} of
 * @returns {Promise<Record<string, string>>}
 */
async function tokenPicture(bookId, stem, { held, page, head, src }) {
  if (held.documentName !== "Actor" || ownPicture({ constructor: held.constructor, type: held.type ?? "", img: held.prototypeToken?.texture.src ?? "" })) return {};
  const cut = head ? await bookPicture(bookId, `${stem}-head`, { page, crop: head }) : "";
  return { "prototypeToken.texture.src": cut === "" ? src : cut };
}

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
      const { head, ...whole } = /** @type {Portrait} */ (picture);
      const stem = id.slice(bookId.length + 1);
      const src = await bookPicture(bookId, stem, whole);
      if (!src) continue;
      if (banner === "") await held.update({ system: { banner: src } });
      else await held.update({ img: src, ...(await tokenPicture(bookId, stem, { held, page: whole.page, head, src })) });
    }
  }
}
