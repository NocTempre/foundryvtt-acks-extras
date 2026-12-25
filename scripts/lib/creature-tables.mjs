// @ts-check
/** The tables a monster's figures move by, and those one is tamed and trained by, as the `creatures` document holds them (MM pp. 349-357). */
import { citeOf, expectTables, hasDoc, optTable } from "./tables.mjs";
import { CREATURES_DOC } from "./creature-growth.mjs";

/** Declare the tables, so an import that lacks them says so. */
export function declareCreatureTables() {
  expectTables(CREATURES_DOC, ["growthSizes", "growthAges", "ageAttacks", "creatureRules", "trainingRules", "roleRules", "trickRows", "raceTraining"]);
}

const table = (/** @type {string} */ id) => /** @type {{rows?: unknown[]} | null} */ (hasDoc(CREATURES_DOC) ? optTable(CREATURES_DOC, id) : null);

/**
 * The tables, or null until the book is imported.
 * @returns {import("./creature-growth.mjs").GrowthTables | null}
 */
export function growthTables() {
  const [creatureRules, sizes, ages, attacks] = ["creatureRules", "growthSizes", "growthAges", "ageAttacks"].map(table);
  if (!creatureRules) return null;
  return /** @type {import("./creature-growth.mjs").GrowthTables} */ (/** @type {unknown} */ ({ creatureRules, growthSizes: sizes?.rows ?? [], growthAges: ages?.rows ?? [], ageAttacks: attacks?.rows ?? [] }));
}

/**
 * What a creature is tamed and trained by, or null until the book is imported.
 * @returns {{rules: import("./creature-training.mjs").TrainingRules, roles: import("./creature-training.mjs").RoleRow[], races: import("./creature-training.mjs").RaceRow[], tricks: {id: string, label: string, text: string}[]} | null}
 */
export function trainingTables() {
  const [rules, roles, races, tricks] = ["trainingRules", "roleRules", "raceTraining", "trickRows"].map(table);
  if (!rules) return null;
  return /** @type {ReturnType<typeof trainingTables>} */ (/** @type {unknown} */ ({ rules, roles: roles?.rows ?? [], races: races?.rows ?? [], tricks: tricks?.rows ?? [] }));
}

/** The page the training was read from. */
export const trainingCite = () => (hasDoc(CREATURES_DOC) ? citeOf(CREATURES_DOC, "trainingRules") : null) ?? "MM pp. 354-357";

/** The page a table was read from. */
export const growthCite = () => (hasDoc(CREATURES_DOC) ? citeOf(CREATURES_DOC, "creatureRules") : null) ?? "MM pp. 349-353";
