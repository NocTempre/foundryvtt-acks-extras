/**
 * The Monstrous Manual's contribution to the importer: what the seam
 * (`books/index.mjs`) collects. `tableRecipes` is merged after the shared table
 * recipes. A file here never imports another book's folder or
 * `table-recipes.mjs`.
 */
import { tableRecipes as monsterRecipes } from "./table-recipes.mjs";
import { harvestRecipes } from "./table-recipes-harvest.mjs";

/** The monsters and harvest documents' recipes, each under its own document id. */
export const tableRecipes = { ...monsterRecipes, ...harvestRecipes };
