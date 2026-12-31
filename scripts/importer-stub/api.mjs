// @ts-check
/**
 * `acksExtras.importer` before the importer is loaded: every name of its api,
 * each of which loads it and passes the call on, so a macro or a button works
 * whether or not it is the first. What play may ask at any time is answered
 * here from the world's records. The importer's own api takes this one's place.
 */
import { openBookPage } from "../lib/book-links.mjs";
import { BOOKS } from "../lib/books.mjs";
import { bookReadable, readableRecords } from "../lib/shelf-records.mjs";
import { loadImporter } from "./loader.mjs";

/** The names of the importer's api that load it. */
export const LOADING_NAMES = Object.freeze([
  "connectBook", "connectBookUrl", "reconnectBooks", "applyStats", "bookStatus", "forgetBooks", "stageBook", "bookBytes",
  "cookbookImport", "cookbookImportIds", "cookbookImportMonsters", "cookbookRemoveImports", "cookbookImportAbilities", "cookbookImportAbilitiesDialog",
  "cookbookUpdateAbilities", "cookbookFillCompanions", "cookbookPruneAbilities", "importAbility", "cookbookDebug", "cookbookCount", "cookbookCite",
  "cookbookFamilyOf", "claimBook", "cookbookImportTables", "cookbookImportJournals", "cookbookImportPoiPlaces", "cookbookImportMarketProfiles",
  "cookbookImportFactions", "cookbookImportDomains", "cookbookImportRollTables", "cookbookImportScenes", "cookbookAudit", "lastAudit",
  "cookbookReimportShelf", "reimportableShelves", "cookbookReimportBook", "reimportableBooks", "cookbookReimportEntries", "rebuildOptions",
  "runRebuildPick", "cookbookImportAdventures", "bookCensus", "takeOutMaps", "restoreMissing", "clearUnused", "adventureShelf",
  "cookbookReimportAdventure", "adventureBooks", "cookbookImportAdventureItems", "cookbookImportBookArt", "cookbookImportMagicItems",
  "importMagicRows", "importBookDoors", "cookbookImportLinks", "importEverything", "reimportEverything", "importStep", "importEquipment", "importAllEquipment",
  "cookbookEquipmentIds", "importWeapons", "importArmor", "importClasses", "cookbookUpdateClasses", "importTemplatePackages", "importTraps",
  "importSpells", "importVariations", "importVehicles", "importMerchandise", "bookText", "bookTextTally", "readBookText", "gettingStarted",
]);

/** The calls that read a book, before which a Judge is offered the books this browser could not reopen by itself. */
const READS_BOOKS = /^(?:import(?!Ability$)|cookbook(?:Import|Update|Reimport)|reimportEverything$|runRebuildPick$|applyStats$)/u;

/**
 * Open the import manager, on its Books tab where this browser remembers books
 * it could not reopen without asking.
 * @param {{tab?: string | null, firstRun?: boolean, notice?: string}} [options]
 */
export async function openImportManager(options = {}) {
  const { api, pending } = await loadImporter();
  return api["openImportManager"]?.(pending.splice(0).length > 0 ? { ...options, tab: options.tab ?? "books" } : options);
}

/**
 * The books of the world this seat may read, by id.
 * @returns {string[]}
 */
function readableBooks() {
  return [...new Set(readableRecords())].filter((id) => Object.hasOwn(BOOKS, id)).sort((a, b) => a.localeCompare(b));
}

/**
 * @param {string} name
 * @returns {(...args: unknown[]) => Promise<unknown>}
 */
const loading = (name) => async (...args) => {
  const { api, pending } = await loadImporter();
  if (READS_BOOKS.test(name) && pending.splice(0).length > 0) await api["bookStatus"]?.();
  return api[name]?.(...args);
};

/** The api as it stands until the importer is loaded. */
export const standIn = {
  ...Object.fromEntries(LOADING_NAMES.map((name) => [name, loading(name)])),
  /** Loads the importer and reopens what this browser can, for a window that waits on one book. */
  load: loadImporter,
  openImportManager,
  openBookPage,
  /** Whether this seat can open the staged copy of a book. */
  bookOpen: bookReadable,
  openBookIds: readableBooks,
  BOOKS,
};
