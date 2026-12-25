// @ts-check
/**
 * AX6's contribution to the importer: what the seam (`books/index.mjs`)
 * collects. A file here never imports another book's folder.
 */

/** The art extraction (`book-art.mjs`): the cover the book-art step imports. */
export { BOOK_ART as bookArt } from "./book-art.mjs";
