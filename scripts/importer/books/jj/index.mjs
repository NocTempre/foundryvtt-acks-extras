/**
 * The Judges Journal's contribution to the importer: what the seam
 * (`books/index.mjs`) collects. `axBands` is the page-band row the compiler
 * reads the Journal's pages by (`bandsOf`); `bookArt` is the art extraction
 * the book-art step imports; `itemLabelsAtEnd` is a print fact
 * the census seed reads; `tableExtractions` is merged after the shared table
 * extractions. A file here never imports another book's folder or
 * `table-extractions.mjs`.
 */
import { axBands } from "./page-bands.mjs";
import { BOOK_ART } from "./book-art.mjs";
import { tableExtractions as journalExtractions } from "./table-extractions.mjs";
import { influenceExtractions } from "./table-extractions-influence.mjs";

export { axBands };

/** The formation, weather, chargen and influence documents' extractions, each under its own document id. */
export const tableExtractions = { ...journalExtractions, ...influenceExtractions };

/** The art extraction (`book-art.mjs`): the pictures and page regions the book-art step imports. */
export const bookArt = BOOK_ART;

/**
 * The Journal prints an item entry's cost and value labels at the entry's end,
 * not on the line under its heading. The census seed (`tools/importer/census-rows.mjs`)
 * therefore marks an entry variant-led only where a label stands after other
 * words, and not for a heading line that holds none.
 */
export const itemLabelsAtEnd = true;
