/**
 * The Revised Rulebook's contribution to the importer: what the seam
 * (`books/index.mjs`) collects. `tableExtractions` is merged after the shared table
 * extractions. A file here never imports another book's folder or
 * `table-extractions.mjs`.
 */
import { followersExtractions } from "./table-extractions-followers.mjs";
import { tableExtractions as formationExtractions } from "./table-extractions.mjs";
import { researchExtractions } from "./table-extractions-research.mjs";
import { throwsExtractions } from "./table-extractions-throws.mjs";
import { equipmentExtractions } from "./table-extractions-equipment.mjs";
import { conditionsExtractions } from "./table-extractions-conditions.mjs";
import { henchmenExtractions } from "./table-extractions-henchmen.mjs";
import { survivalExtractions } from "./table-extractions-survival.mjs";
import { abilitiesExtractions } from "./table-extractions-abilities.mjs";
import { generationExtractions } from "./table-extractions-generation.mjs";
import { influenceExtractions } from "./table-extractions-influence.mjs";
import { woundsExtractions } from "./table-extractions-wounds.mjs";
import { disguiseExtractions } from "./table-extractions-disguise.mjs";
import { castersExtractions } from "./table-extractions-casters.mjs";

/** The formation, magic research, throws, equipment, conditions, wages, ability vocabulary, followers, survival, attribute generation, hit-point, influence, wounds, disguise and spellcasting-services documents' extractions, each under its own document id. */
export const tableExtractions = { ...formationExtractions, ...researchExtractions, ...throwsExtractions, ...equipmentExtractions, ...conditionsExtractions, ...henchmenExtractions, ...abilitiesExtractions, ...followersExtractions, ...survivalExtractions, ...generationExtractions, ...influenceExtractions, ...woundsExtractions, ...disguiseExtractions, ...castersExtractions };
