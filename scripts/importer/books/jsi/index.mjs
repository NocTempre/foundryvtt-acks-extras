// @ts-check
/**
 * The Judges Screen Inserts' contribution to the importer: what the seam
 * (`books/index.mjs`) collects. `tableExtractions` reads every cell of the
 * pages, `bookArt` cuts the diagrams. A file here never imports another
 * book's folder or `table-extractions.mjs`.
 */
export { tableExtractions } from "./table-extractions.mjs";

/** The art extraction (`book-art.mjs`): the diagrams and the cover the book-art step imports. */
export { BOOK_ART as bookArt } from "./book-art.mjs";
