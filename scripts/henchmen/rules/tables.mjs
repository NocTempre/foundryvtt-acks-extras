/**
 * Table access: thin wrappers over the lib subsystem's layered registry
 * (`globalThis.acksExtras.lib.tables`). This feature ships NO tables of its
 * own; book tables are imported per world through the importer (the
 * `ruledata-import` contract, into the registry at world priority). Pure
 * delegation, resolved at call time.
 */
import { ensure, optTable } from "../../lib/tables.mjs";
import { PEOPLE_TABLES, RARITY_TABLES } from "../constants.mjs";

const reg = () => globalThis.acksExtras.lib.tables;

/**
 * Loads the `rarity` and `people` tables a recruitment reads (candidate class,
 * level, identity, availability, the hire), so nothing it reads is missing when
 * the roll runs. Never rejects.
 * @returns {Promise<void>}
 */
export async function ensureRecruitTables() {
  await Promise.all([ensure("rarity", RARITY_TABLES), ensure("people", PEOPLE_TABLES)]);
}

/** @returns {object} the whole ruledata document (highest registry layer) */
export function getDoc(docId) {
  return reg().getDoc(docId);
}

/** @returns {object} one table of a ruledata document */
export function getTable(docId, tableId) {
  return reg().getTable(docId, tableId);
}

/** @returns {object} one throw definition of a ruledata document */
export function getThrowDef(docId, throwId) {
  return reg().getThrowDef(docId, throwId);
}

/** Bracket-table row lookup (null max = open-ended). */
export function bracketRow(rows, value, minKey = "min", maxKey = "max") {
  return reg().bracketRow(rows, value, minKey, maxKey);
}

/** The one die a band table's own edges reach (lib `bandDie`), or null where they reach none. */
export function bandDie(rows, minKey = "min", maxKey = "max") {
  return reg().bandDie(rows, minKey, maxKey);
}

/** True when a ruledata document is present in the registry. */
export function hasDoc(docId) {
  return !!globalThis.acksExtras?.lib?.tables?.hasDoc(docId);
}

/** The page a table was read from (lib `citeOf`), or null where none is recorded or no registry is attached. */
export function optCite(docId, tableId) {
  return globalThis.acksExtras?.lib?.tables?.citeOf?.(docId, tableId) ?? null;
}

/** The table, as `[document, table]`, holding the words printed for each result of a throw that names its results. */
const RESULT_TEXT = Object.freeze({
  reactionToHiring: ["influence", "hiringOfferText"],
  hirelingLoyalty: ["influence", "hirelingLoyaltyText"],
});

/**
 * The words the Judge's imported book prints for one result of a throw, or null
 * where the throw has no such table, the result is none, or the import did not
 * read it (a card then names the result alone).
 * @param {string} throwId a throw of the `throws` document
 * @param {string|null} outcome the result's key
 * @returns {string|null}
 */
export function optResultText(throwId, outcome) {
  const where = RESULT_TEXT[throwId];
  if (!where || !outcome) return null;
  return globalThis.acksExtras?.lib?.tables?.resultText?.(optTable(...where), outcome) ?? null;
}

/** Register a document directly (rarely needed; imports use ruledata-import). */
export function initTables(doc) {
  return reg().registerTable(doc);
}
