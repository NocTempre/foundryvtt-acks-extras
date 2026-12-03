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
import { equipmentExtractions } from "./table-extractions-equipment.mjs";
import { POWER_INDEX_ID, fingerprint, problems, readPowerIndex } from "./power-index.mjs";

export { axBands };

/**
 * The Custom Power Index's reader: `id` the cookbook row that holds its
 * positions, `problems` and `fingerprint` what the compile proves and ships,
 * `read` the staging records of an executed row (`power-index.mjs`).
 */
export const powerIndex = { id: POWER_INDEX_ID, problems, fingerprint, read: readPowerIndex };

/** The formation, weather, chargen, influence and equipment documents' extractions, each under its own document id. */
export const tableExtractions = { ...journalExtractions, ...influenceExtractions, ...equipmentExtractions };

/** The art extraction (`book-art.mjs`): the pictures and page regions the book-art step imports. */
export const bookArt = BOOK_ART;

/**
 * The Journal prints an item entry's cost and value labels at the entry's end,
 * not on the line under its heading. The census seed (`tools/importer/census-rows.mjs`)
 * therefore marks an entry variant-led only where a label stands after other
 * words, and not for a heading line that holds none.
 */
export const itemLabelsAtEnd = true;
