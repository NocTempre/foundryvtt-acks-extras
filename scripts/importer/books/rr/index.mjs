/**
 * The Revised Rulebook's contribution to the importer: what the seam
 * (`books/index.mjs`) collects. `tableRecipes` is merged after the shared table
 * recipes. A file here never imports another book's folder or
 * `table-recipes.mjs`.
 */
import { followersRecipes } from "./table-recipes-followers.mjs";
import { tableRecipes as formationRecipes } from "./table-recipes.mjs";
import { researchRecipes } from "./table-recipes-research.mjs";
import { throwsRecipes } from "./table-recipes-throws.mjs";
import { equipmentRecipes } from "./table-recipes-equipment.mjs";
import { conditionsRecipes } from "./table-recipes-conditions.mjs";
import { henchmenRecipes } from "./table-recipes-henchmen.mjs";
import { survivalRecipes } from "./table-recipes-survival.mjs";
import { abilitiesRecipes } from "./table-recipes-abilities.mjs";
import { generationRecipes } from "./table-recipes-generation.mjs";
import { influenceRecipes } from "./table-recipes-influence.mjs";

/** The formation, magic research, throws, equipment, conditions, wages, ability vocabulary, followers, survival, attribute generation, hit-point and influence documents' recipes, each under its own document id. */
export const tableRecipes = { ...formationRecipes, ...researchRecipes, ...throwsRecipes, ...equipmentRecipes, ...conditionsRecipes, ...henchmenRecipes, ...abilitiesRecipes, ...followersRecipes, ...survivalRecipes, ...generationRecipes, ...influenceRecipes };
