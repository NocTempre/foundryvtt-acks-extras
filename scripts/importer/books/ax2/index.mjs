/**
 * The AX2 module's contribution to the importer: what the seam
 * (`books/index.mjs`) collects. `axBands` is the page-band row the compiler
 * reads the module's pages by (`bandsOf`). A file here never imports another
 * book's folder or `table-extractions.mjs`.
 */
import { axBands } from "./page-bands.mjs";

export { axBands };

/** The art extraction (`book-art.mjs`): the cover the book-art step imports. */
export { BOOK_ART as bookArt } from "./book-art.mjs";
