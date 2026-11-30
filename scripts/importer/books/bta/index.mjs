/**
 * By This Axe's contribution to the importer: what the seam
 * (`books/index.mjs`) collects. `tableExtractions` is merged after the shared table
 * extractions; `classUpdates` is the class-update list's reader. A file here never
 * imports another book's folder or `table-extractions.mjs`.
 */
import { gnosisExtractions } from "./table-extractions.mjs";
import { CLASS_UPDATES_ID, fingerprint, problems, readClassUpdates } from "./class-updates.mjs";

/** The gnosis document's extractions, under its own document id. */
export const tableExtractions = { ...gnosisExtractions };

/**
 * The book's list of one additional proficiency per ACKS I class (p. 99):
 * `id` the cookbook row that holds its positions, `problems` and `fingerprint`
 * what the compile proves and ships, `read` the staging records of an executed
 * row (`class-updates.mjs`).
 */
export const classUpdates = { id: CLASS_UPDATES_ID, problems, fingerprint, read: readClassUpdates };
