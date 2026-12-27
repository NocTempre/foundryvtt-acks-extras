// @ts-check
/**
 * The OSR Catgirl's contribution to the importer: what the seam
 * (`books/index.mjs`) collects. `tableExtractions` is merged after the shared
 * table extractions. A file here never imports another book's folder or
 * `table-extractions.mjs`.
 */
import { classBuilderExtractions } from "./table-extractions.mjs";

/** The class builder document's extractions, under its own document id. */
export const tableExtractions = { ...classBuilderExtractions };
