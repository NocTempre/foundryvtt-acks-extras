/**
 * Table access: thin wrappers over the lib subsystem's layered registry
 * (`globalThis.acksExtras.lib.tables`). This feature ships NO tables of its
 * own; book tables are imported per world through the importer (the
 * `ruledata-import` contract, into the registry at world priority). Pure
 * delegation, resolved at call time.
 */
import { ensure, optTable, present, state } from "../../lib/tables.mjs";
import { FOLLOWERS_TABLE_IDS, MORALE_TABLE_IDS, SLAVERY_TABLE_IDS, WAGES_TABLE_IDS } from "../../lib/henchmen-codecs.mjs";
import { PEOPLE_TABLES, RARITY_TABLES } from "../constants.mjs";

const reg = () => globalThis.acksExtras.lib.tables;

/**
 * Loads the `rarity` and `people` tables a recruitment reads (candidate class,
 * level, identity, availability, the hire), so nothing it reads is missing when
 * the roll runs. Never rejects.
 * @returns {Promise<void>}
 */
export async function ensureRecruitTables() {
  await Promise.all([ensure("rarity", RARITY_TABLES), ensure("people", PEOPLE_TABLES), ensureWageTables(), ensureSettlementTables(), ensureAvailabilityTables()]);
}

/** The `availability` tables the hiring market reads: the henchman, mercenary and specialist grids, the weekly search fee and the arrival shares. */
export const HIRELING_AVAILABILITY_TABLES = Object.freeze(["henchmanAvailability", "mercenaryAvailability", "specialistAvailability", "searchFees", "arrivalProse"]);

/**
 * Loads the `availability` tables the hiring market reads (`tableIds` narrows
 * it), so a roll, a posting's fee or a segment list sees them and not a blank.
 * The markets' own tables of the document load through `markets/engine/tables.mjs`.
 * Never rejects.
 * @param {string[]} [tableIds]
 * @returns {Promise<void>}
 */
export const ensureAvailabilityTables = (tableIds = HIRELING_AVAILABILITY_TABLES) => ensure("availability", tableIds);

/** Whether the figure `henchmanWage` falls back to is in hand: the wage ladder is held, or the availability grid it falls back to is. */
export const wageFallbackInHand = () => state("wages", "henchmanWageByLevel") === "held" || inHand("availability", ["henchmanAvailability"]);

/** Whether the tables the month roll reads are in hand: each held, or never imported (`inHand`). */
export const availabilityInHand = () => inHand("availability", HIRELING_AVAILABILITY_TABLES);

/** The `wages` tables only troops read: the Human Troops grids, the veteran, elite and gear figures, the manual of arms, the conscripts and the training. */
const TROOP_ONLY = Object.freeze(["humanTroops", "humanTroopsVeteran", "veteranShare", "eliteTroops", "eliteMarines", "commonGear", "manualOfArms", "conscriptShares", "conscriptPool", "troopTraining"]);

/** What a troop reader needs: those, and the mercenary wage and officer grids a service figure and a rank read beside them. */
export const TROOP_TABLES = Object.freeze([...TROOP_ONLY, "mercenaryWages", "mercenaryOfficers"]);

/** The `wages` tables that are not only the troops': the wage ladders, the limits, the morale and command figures, the shares, the officers. */
export const WAGE_TABLES = Object.freeze(WAGES_TABLE_IDS.filter((id) => !TROOP_ONLY.includes(id)));

/**
 * Loads the `wages` tables a wage, a limit, a share or a morale figure reads
 * (`tableIds` narrows it), so a decider that reads one sees it and not a blank.
 * Never rejects.
 * @param {string[]} [tableIds]
 * @returns {Promise<void>}
 */
export async function ensureWageTables(tableIds = WAGE_TABLES) {
  await ensure("wages", tableIds);
  await ensureWageFallback(tableIds);
}

/**
 * `henchmanWage` answers the availability grid's wage where the wage ladder is
 * not held, which reads blank while that grid is pending: a caller that loaded
 * the ladder and finds it not held loads the grid the fallback reads. A world
 * that holds the ladder loads nothing more.
 */
async function ensureWageFallback(tableIds) {
  if (tableIds.includes("henchmanWageByLevel") && state("wages", "henchmanWageByLevel") !== "held") await ensure("availability", ["henchmanAvailability"]);
}

/** Loads the `wages` tables a troop's row, kind, service figure, training or gear reads. Never rejects. */
export const ensureTroopTables = () => ensure("wages", TROOP_TABLES);

/** Loads every `wages` table a payday reads: the wage ladders and the troops' figures. Never rejects. */
export async function ensurePayTables() {
  await ensure("wages", WAGES_TABLE_IDS);
  await ensureWageFallback(WAGES_TABLE_IDS);
}

/** Loads the `followers` tables the follower roll reads. Never rejects. */
export const ensureFollowerTables = () => ensure("followers", FOLLOWERS_TABLE_IDS);

/** Loads the `slavery` tables. Never rejects. */
export const ensureSlaveryTables = () => ensure("slavery", SLAVERY_TABLE_IDS);

/** Loads the `settlement` table a location's market class is read from. Never rejects. */
export const ensureSettlementTables = () => ensure("settlement", ["marketClassByFamilies"]);

/** Loads the `morale` tables the obedience page and the insist penalty read. Never rejects. */
export const ensureMoraleTables = () => ensure("morale", MORALE_TABLE_IDS);

/**
 * Whether a writer may write from these tables of `docId`: each is held, or
 * nothing can supply it (the import never made it), which the feature answers
 * as its own blank. A table the compendium holds that did not load is neither,
 * so a writer that awaited `ensure` and still finds one skips (lib `held`,
 * "a writer never writes from a pending table").
 * @param {string} docId
 * @param {string[]} tableIds
 */
export const inHand = (docId, tableIds) => tableIds.every((id) => state(docId, id) === "held" || (state(docId, id) === "absent" && !present(docId, id)));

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
