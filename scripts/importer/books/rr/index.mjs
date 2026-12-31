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
import { domainExtractions } from "./table-extractions-domain.mjs";
import { battleExtractions } from "./table-extractions-battles.mjs";
import { siegeExtractions } from "./table-extractions-sieges.mjs";
import { campaignExtractions } from "./table-extractions-campaigns.mjs";
import { creationExtractions } from "./table-extractions-creations.mjs";
import { itemDesignExtractions } from "./table-extractions-item-design.mjs";
import { hijinksExtractions } from "./table-extractions-hijinks.mjs";
import { fortuneExtractions } from "./table-extractions-fortunes.mjs";
import { senateExtractions } from "./table-extractions-senate.mjs";
import { survivalExtractions } from "./table-extractions-survival.mjs";
import { abilitiesExtractions } from "./table-extractions-abilities.mjs";
import { generationExtractions } from "./table-extractions-generation.mjs";
import { influenceExtractions } from "./table-extractions-influence.mjs";
import { woundsExtractions } from "./table-extractions-wounds.mjs";
import { devotionExtractions } from "./table-extractions-devotion.mjs";
import { disguiseExtractions } from "./table-extractions-disguise.mjs";
import { castersExtractions } from "./table-extractions-casters.mjs";
import { mercantileExtractions } from "./table-extractions-mercantile.mjs";
import { siteExtractions } from "./table-extractions-sites.mjs";
import { experienceExtractions } from "./table-extractions-experience.mjs";
import { plainExtractions } from "./table-extractions-plain.mjs";
import { voyagesExtractions } from "./table-extractions-voyages.mjs";

/** The formation, magic research, throws, equipment, conditions, wages, ability vocabulary, followers, domain, hijinks, senate, campaigns, battles, sieges, creations, experiments, item design, survival, attribute generation, hit-point, influence, wounds, congregation, disguise, spellcasting-services, construction site, experience, mercantile and voyages documents' extractions, each under its own document id. */
export const tableExtractions = { ...formationExtractions, ...researchExtractions, ...throwsExtractions, ...equipmentExtractions, ...conditionsExtractions, ...henchmenExtractions, ...abilitiesExtractions, ...followersExtractions, ...domainExtractions, ...hijinksExtractions, ...senateExtractions, ...fortuneExtractions, ...campaignExtractions, ...battleExtractions, ...siegeExtractions, ...creationExtractions, ...itemDesignExtractions, ...survivalExtractions, ...generationExtractions, ...influenceExtractions, ...woundsExtractions, ...devotionExtractions, ...disguiseExtractions, ...castersExtractions, ...siteExtractions, ...experienceExtractions, ...mercantileExtractions, ...plainExtractions, ...voyagesExtractions };

/** The poisons lists' grid recipe, which the equipment import presses. */
export { POISON_GRID as poisonGrid } from "./poison-grid.mjs";

/** The war machines' and the stabling's price grids, which the war gear's transform reads (`transforms/war-gear.mjs`). */
export * as warGearGrids from "./war-gear-grids.mjs";

/** The art extraction (`book-art.mjs`): the pictures the book-art step imports. */
export { BOOK_ART as bookArt } from "./book-art.mjs";
