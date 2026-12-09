/**
 * The seam for an ACKS book's own importer code: the one file that names the
 * `books/<id>/` folders.
 *
 * A book's print facts (a page, a locate phrase, coordinates, a branch on its
 * id) live in `books/<id>/`, and its `index.mjs` exports what it contributes:
 * `tableExtractions`, `{docId: {pages?, tables}}`, which `table-extractions.mjs` merges
 * after each doc's shared tables (`mergeBookTableExtractions`), and
 * `magicItemLists`, the list map `magic-item-binding.mjs` places a book's
 * item-generation lists by, and `axBands`, the book's AX page-band row, which
 * the compiler reads through `bandsOf` (`AX_BOOK_BANDS` keeps only the rows
 * that landed before a book had a folder), and `bookArt`, the book's art extraction
 * (`books/<id>/book-art.mjs`), which `book-art-binding.mjs` plans the book-art
 * step's pictures and crops from, and `classUpdates`, the reader of a book's list
 * of an additional proficiency per ACKS I class (`{id, problems,
 * read}`), which the compiler proves and `importing/edition-updates-run.mjs`
 * presses, and `powerIndex`, the same shape for a book's index of the powers each
 * class is given (the Judges Journal's Custom Power Index). A book is added by a static import below and a line
 * in `BOOK_CODE`; the gate (`tools/importer/check-silos.mjs`, `book-manifest`)
 * requires the imports and the folders to agree and each id to be in the
 * registry. A book's files never import another book's, nor `table-extractions.mjs`
 * (it imports this file). `BOOK_CODE`'s order is the merge order.
 *
 * Landed code for the other books waits in the shared files for the owner's
 * cleanup (docs/importer/DECISIONS.md, "An ACKS book's importer code lives in
 * its own folder, and the silo gate counts what is left").
 */
import * as ax2 from "./ax2/index.mjs";
import * as ax5 from "./ax5/index.mjs";
import * as axc2 from "./axc2/index.mjs";
import * as bta from "./bta/index.mjs";
import * as hfh from "./hfh/index.mjs";
import * as jj from "./jj/index.mjs";
import * as mm from "./mm/index.mjs";
import * as pc from "./pc/index.mjs";
import * as rr from "./rr/index.mjs";
import * as tt from "./tt/index.mjs";

/**
 * Each book's contribution by book id, in merge order:
 * `{<id>: {tableExtractions?, magicItemLists?, axBands?, bookArt?, classUpdates?, powerIndex?}}`.
 */
export const BOOK_CODE = Object.freeze({ jj, mm, rr, tt, bta, ax2, ax5, hfh, pc, axc2 });
