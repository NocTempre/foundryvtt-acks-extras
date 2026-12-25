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

import { citeOf, expectTables, optTable } from "./tables.mjs";

/** The registered document the special-component figures arrive in. */
export const HARVEST_DOC = "harvest";

/**
 * What a body is worth beside its special components (MM pp. 366-373):
 * `horns`, `feathers`, `furs` and `hides`, a row per creature the page lists;
 * `dressing`, what skinning and butchering yield; `goods`, what a pelt is made
 * into; and `peltScores`, what a creature's scores do to a pelt. `bodyRules` holds
 * the figures of the sentences.
 */
const BODY_TABLES = Object.freeze(["horns", "feathers", "furs", "hides", "dressing", "goods", "peltScores"]);

/**
 * Declare the harvest tables, so an import names them as missing until they
 * land. They are: `parts` and
 * `prerequisites`, rows keyed by the printed label, each `{label, ...}`;
 * `identify`, `appraise`, `harvesting` and `storage`, one record of figures and
 * name lists each, a field absent where its sentence did not read. A scene
 * search reads the first two and `harvesting` (`scene-search/harvest.mjs`); a read no entry loaded is refused.
 */
export function declareHarvestTables() {
  expectTables(HARVEST_DOC, ["parts", "prerequisites", "identify", "appraise", "harvesting", "storage", "horns", "feathers", "furs", "hides", "dressing", "goods", "peltScores", "bodyRules"]);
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

/**
 * One record of the document's figures, or null until it is imported.
 * @param {string} tableId
 * @returns {Record<string, unknown> | null}
 */
export const harvestFigures = (tableId) => /** @type {Record<string, unknown> | null} */ (optTable(HARVEST_DOC, tableId));

/**
 * The tables a body's worth is read from, each empty until it is imported.
 * @returns {import("./body-worth.mjs").BodyTables}
 */
export function bodyTables() {
  const rows = (/** @type {string} */ id) => harvestFigures(id)?.["rows"] ?? [];
  const lists = Object.fromEntries(BODY_TABLES.map((id) => [id, rows(id)]));
  return /** @type {import("./body-worth.mjs").BodyTables} */ (/** @type {unknown} */ ({ ...lists, bodyRules: harvestFigures("bodyRules") ?? {} }));
}
