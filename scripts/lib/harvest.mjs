/**
 * The chapter-level figures of the Monstrous Manual's special-component rules, as
 * the world's `harvest` document holds them: what ruins each kind of component,
 * what a monster type's harvester needs, how a component is identified and
 * valued, how long harvesting takes, and how a component is kept. The importer
 * reads them (`importer/harvest-binding.mjs`); this file declares the document
 * so an import names it as missing until it lands, and hands a table back with
 * its page.
 *
 * Nothing is defaulted: a world that has imported nothing answers null for every
 * table. Which monster has which components, and who may harvest what, are not
 * figures of this document.
 */

import { citeOf, expectTables, getDoc, hasDoc } from "./tables.mjs";

/** The registered document the special-component figures arrive in. */
export const HARVEST_DOC = "harvest";

/**
 * Its tables, in the order the Ruledata Browser shows them: `parts` and
 * `prerequisites` are rows keyed by the printed label, each `{label, ...}`;
 * `identify`, `appraise`, `harvesting` and `storage` are one record of figures
 * and name lists each, a field absent where its sentence did not read.
 */
export const HARVEST_TABLES = Object.freeze(["parts", "prerequisites", "identify", "appraise", "harvesting", "storage"]);

/** Declare the harvest tables, so an import names them as missing until they land. */
export function declareHarvestTables() {
  expectTables(HARVEST_DOC, HARVEST_TABLES);
}

/**
 * One harvest table as the world's registry gives it (the Judge's override over
 * the import), or null when it is not one of `HARVEST_TABLES` or nothing
 * registered holds it.
 */
export function harvestTable(tableId) {
  if (!HARVEST_TABLES.includes(tableId) || !hasDoc(HARVEST_DOC)) return null;
  return getDoc(HARVEST_DOC)?.tables?.[tableId] ?? null;
}

/**
 * The page a harvest table was read from, or null when it is the Judge's own or
 * nothing is registered (`citeOf`).
 */
export function harvestCite(tableId) {
  return citeOf(HARVEST_DOC, tableId);
}
