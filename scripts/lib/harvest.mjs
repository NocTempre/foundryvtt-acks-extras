// @ts-check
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

import { citeOf, expectTables } from "./tables.mjs";

/** The registered document the special-component figures arrive in. */
export const HARVEST_DOC = "harvest";

/**
 * Declare the harvest tables, so an import names them as missing until they
 * land. They are, in the order the Ruledata Browser shows them: `parts` and
 * `prerequisites`, rows keyed by the printed label, each `{label, ...}`;
 * `identify`, `appraise`, `harvesting` and `storage`, one record of figures and
 * name lists each, a field absent where its sentence did not read. Nothing
 * reads them yet, so the document refuses a read no entry loaded from the start.
 */
export function declareHarvestTables() {
  expectTables(HARVEST_DOC, ["parts", "prerequisites", "identify", "appraise", "harvesting", "storage"]);
}

/**
 * The page a harvest table was read from, or null when it is the Judge's own or
 * nothing is registered (`citeOf`).
 * @param {string} tableId
 * @returns {string | null}
 */
export function harvestCite(tableId) {
  return citeOf(HARVEST_DOC, tableId);
}
