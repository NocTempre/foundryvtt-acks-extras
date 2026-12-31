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
import { incursionExtractions } from "./table-extractions-incursions.mjs";
import { forayExtractions } from "./table-extractions-forays.mjs";
import { npcExtractions } from "./table-extractions-npcs.mjs";
import { buildingExtractions } from "./table-extractions-buildings.mjs";
import { realmExtractions } from "./table-extractions-realms.mjs";
import { townExtractions } from "./table-extractions-towns.mjs";
import { stockingExtractions } from "./table-extractions-stocking.mjs";
import { powerExtractions } from "./table-extractions-power.mjs";
import { vagaryExtractions } from "./table-extractions-vagaries.mjs";
import { POWER_INDEX_ID, problems, readPowerIndex } from "./power-index.mjs";
import { plainExtractions } from "./table-extractions-plain.mjs";
import { customMagicExtractions } from "./table-extractions-custom-magic.mjs";
import { BUILT_TYPES, OWN_WORDS } from "./spell-builds.mjs";

export { axBands };

/** Where the Journal's list of monster venoms stands, which the equipment import presses. */
export { VENOM_GRID as venomGrid } from "./venom-grid.mjs";

/** The types the Journal prints worked builds for, and what a spell keeps as its own page has it (`spell-builds.mjs`). */
export const printedBuilds = { types: BUILT_TYPES, ownWords: OWN_WORDS };

/**
 * The Custom Power Index's reader: `id` the cookbook row that holds its
 * positions, `problems` what the compile proves, `read` the staging records of
 * an executed row (`power-index.mjs`).
 */
export const powerIndex = { id: POWER_INDEX_ID, problems, read: readPowerIndex };

/** The formation, weather, chargen, influence, equipment, incursions, vagaries, forays, npcs, stocking, buildings, realms, towns and power documents' extractions, each under its own document id. */
export const tableExtractions = { ...journalExtractions, ...influenceExtractions, ...equipmentExtractions, ...incursionExtractions, ...vagaryExtractions, ...forayExtractions, ...npcExtractions, ...stockingExtractions, ...buildingExtractions, ...realmExtractions, ...townExtractions, ...powerExtractions, ...plainExtractions, ...customMagicExtractions };

/** The art extraction (`book-art.mjs`): the pictures and page regions the book-art step imports. */
export const bookArt = BOOK_ART;

/**
 * The Journal prints an item entry's cost and value labels at the entry's end,
 * not on the line under its heading. The census seed (`tools/importer/census-rows.mjs`)
 * therefore marks an entry variant-led only where a label stands after other
 * words, and not for a heading line that holds none.
 */
export const itemLabelsAtEnd = true;
