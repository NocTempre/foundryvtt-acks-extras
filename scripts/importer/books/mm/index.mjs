/**
 * The Monstrous Manual's contribution to the importer: what the seam
 * (`books/index.mjs`) collects. `tableExtractions` is merged after the shared table
 * extractions. A file here never imports another book's folder or
 * `table-extractions.mjs`.
 */
import { tableExtractions as monsterExtractions } from "./table-extractions.mjs";
import { harvestExtractions } from "./table-extractions-harvest.mjs";
import { influenceExtractions } from "./table-extractions-influence.mjs";

/** The monsters, harvest and influence documents' extractions, each under its own document id. */
export const tableExtractions = { ...monsterExtractions, ...harvestExtractions, ...influenceExtractions };
