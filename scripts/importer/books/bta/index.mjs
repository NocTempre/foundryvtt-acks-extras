/**
 * By This Axe's contribution to the importer: what the seam
 * (`books/index.mjs`) collects. `tableExtractions` is merged after the shared table
 * extractions. A file here never imports another book's folder or
 * `table-extractions.mjs`.
 */
import { gnosisExtractions } from "./table-extractions.mjs";

/** The gnosis document's extractions, under its own document id. */
export const tableExtractions = { ...gnosisExtractions };
