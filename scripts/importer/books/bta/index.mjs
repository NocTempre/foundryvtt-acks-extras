/**
 * By This Axe's contribution to the importer: what the seam
 * (`books/index.mjs`) collects. `tableRecipes` is merged after the shared table
 * recipes. A file here never imports another book's folder or
 * `table-recipes.mjs`.
 */
import { gnosisRecipes } from "./table-recipes.mjs";

/** The gnosis document's recipes, under its own document id. */
export const tableRecipes = { ...gnosisRecipes };
