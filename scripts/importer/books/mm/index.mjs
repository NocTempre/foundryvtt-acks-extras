/**
 * The Monstrous Manual's contribution to the importer: what the seam
 * (`books/index.mjs`) collects. `tableExtractions` is merged after the shared table
 * extractions. A file here never imports another book's folder or
 * `table-extractions.mjs`.
 */
import { tableExtractions as monsterExtractions } from "./table-extractions.mjs";
import { equipmentExtractions } from "./table-extractions-equipment.mjs";
import { harvestExtractions } from "./table-extractions-harvest.mjs";
import { bodyExtractions } from "./table-extractions-bodies.mjs";
import { creatureExtractions } from "./table-extractions-creatures.mjs";
import { influenceExtractions } from "./table-extractions-influence.mjs";
import { plainExtractions } from "./table-extractions-plain.mjs";

const { harvest } = harvestExtractions;

/** The monsters, equipment, harvest and influence documents' extractions, each under its own document id. */
export const tableExtractions = { ...monsterExtractions, ...equipmentExtractions, harvest: { ...harvest, tables: { ...harvest.tables, ...bodyExtractions } }, ...influenceExtractions, ...plainExtractions, ...creatureExtractions };
