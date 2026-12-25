/**
 * The Treasure Tome's contribution to the importer: what the seam
 * (`books/index.mjs`) collects. `tableExtractions` is merged after the shared table
 * extractions; `magicItemLists` is the list map `magic-item-binding.mjs` places the
 * Tome's item-generation lists by; `axBands` is the page-band row the
 * compiler reads the Tome's pages by (`bandsOf`); `bookArt` is the art
 * extraction the book-art step imports. A file here never imports
 * another book's folder or `table-extractions.mjs`.
 */
import { tableExtractions as treasureExtractions } from "./table-extractions.mjs";
import { itemDesignExtractions } from "./table-extractions-item-design.mjs";
import { ALSO_KEYS, MAGIC_ITEM_LISTS } from "./magic-item-lists.mjs";
import { axBands } from "./page-bands.mjs";
import { BOOK_ART } from "./book-art.mjs";

export { axBands };

/** The market, item generation and item design documents' extractions, each under its own document id. */
export const tableExtractions = { ...treasureExtractions, ...itemDesignExtractions };

/** The art extraction (`book-art.mjs`): the pictures and page regions the book-art step imports. */
export const bookArt = BOOK_ART;

/** The Tome's list map: `{lists, alsoKeys}`. */
export const magicItemLists = Object.freeze({ lists: MAGIC_ITEM_LISTS, alsoKeys: ALSO_KEYS });
