// @ts-check
/**
 * One region of a book's page as a picture a tool draws, cut from the Judge's
 * own copy. Empty where the book is not open or the page gives none, so a tool
 * stands without its picture.
 */
import { pressCrop } from "../region-press.mjs";
import { ctx } from "./state.mjs";

/** @typedef {{page: number, crop?: object | undefined, box?: object | undefined, size?: object | undefined}} StatedPicture */
/** @typedef {{sessionDocs?: Map<string, {doc?: object}>, uploadBookPicture?: (doc: object, picture: object) => Promise<{path?: string}>, keepPicture?: (stem: string, make: () => Promise<object>) => Promise<{path?: string}>}} Session */

/**
 * @param {string} bookId
 * @param {string} tool the tool the picture is for, which its file is named after
 * @param {StatedPicture} picture
 * @returns {Promise<string>} the kept file's path
 */
export async function bookPicture(bookId, tool, { page, ...place }) {
  /** @type {unknown} */
  const held = ctx;
  const { sessionDocs, uploadBookPicture, keepPicture } = /** @type {Session} */ (held ?? {});
  const doc = sessionDocs?.get(bookId)?.doc;
  if (!doc || !uploadBookPicture) return "";
  const stem = `${bookId}-${tool}-${page}`;
  const { crop } = place;
  const { path } = await (crop && keepPicture ? keepPicture(stem, () => pressCrop(doc, page, /** @type {Parameters<typeof pressCrop>[2]} */ (crop))) : uploadBookPicture(doc, { stem, page, ...place })).catch(() => ({ path: "" }));
  return path ?? "";
}

/** @typedef {{system: {banner?: string, market?: {goods?: {treasureTax?: {picture?: string}}} | null}, update: (data: object) => Promise<unknown>}} MarketPlace */

/**
 * Give a market that taxes treasure its city's picture, on its tax and as the city's own scene, where it holds none.
 * @param {unknown} bookId
 * @param {unknown} held the market's place
 * @param {unknown} profile what its record states, a `treasureTax` picture among it
 */
export async function pictureMarket(bookId, held, profile) {
  const { treasureTax } = /** @type {{treasureTax?: StatedPicture | null}} */ (profile);
  const place = /** @type {MarketPlace} */ (held);
  if (!treasureTax || (place.system.banner && place.system.market?.goods?.treasureTax?.picture)) return;
  const picture = await bookPicture(String(bookId), "market", { page: treasureTax.page, crop: treasureTax.crop });
  if (!picture) return;
  await place.update({
    ...(!place.system.banner && { "system.banner": picture }),
    ...(!place.system.market?.goods?.treasureTax?.picture && { "system.market.goods.treasureTax.picture": picture }),
  });
}
