// @ts-check
/* global game, foundry */
/**
 * The `ruledata-import` provider (lib service contract, v3, see docs/lib/API.md).
 * A finished table is a RollTable of the world's rules compendium, its only
 * copy, read from it when a reader asks (`table-import.mjs`, `table-source.mjs`).
 * A raw table (`isRawTable`) is held in memory until the page reloads. Both are
 * mirrored into the lib tables registry as the document's WORLD layer.
 * Consumers call the contract and read the registry; nobody names this feature.
 */
import { MODULE_ID } from "./constants.mjs";
import { isRawTable, noteUnwritten, worldLayer } from "../lib/table-codecs.mjs";
import { PRIORITY } from "../lib/tables.mjs";
import { decodedDoc, hydratedDocIds, onHydrated, presentDocIds, startTableSource } from "./table-source.mjs";
import { mayWriteTables, removeCodecTables, removePageReads as removeRawDocuments, setTable, splitCodecTables, writeCodecTables, restoreAllTables } from "./table-import.mjs";
import { askHeldTables } from "./apps/held-tables.mjs";

/** @typedef {{id: string, tables?: Record<string, unknown>, cites?: Record<string, string>, subCites?: Record<string, Record<string, string>>, source?: {book?: string, pages?: string}}} RulesDoc */
/** @typedef {{wrote: string[], unchanged: string[], held: object[], refused: string[]}} ImportReport table ids by outcome, and the held edits */

/** The world setting an earlier release stored tables and overrides in. No release reads it now. */
const OLD_STORE = `${MODULE_ID}.importedTables`;

/** The shared registry, attached by lib before `init`. */
const registry = () => /** @type {{lib: {tables: typeof import("../lib/tables.mjs")}}} */ (/** @type {unknown} */ (globalThis.acksExtras)).lib.tables;

/** @type {Set<string>} The document ids whose WORLD layer this client has registered. */
const mirrored = new Set();

/** @type {Map<string, RulesDoc>} This session's page reads, by document id: never stored, and seen by this client alone. */
const reads = new Map();

/** The parts of a document that are keyed by table id. */
const TABLE_PARTS = /** @type {const} */ (["tables", "cites", "subCites"]);

/**
 * `doc` with only the tables `keep` answers true for, their pages with them.
 * @param {RulesDoc} doc
 * @param {(tableId: string) => boolean} keep
 * @returns {RulesDoc}
 */
function partOf(doc, keep) {
  /** @type {Record<string, unknown>} */
  const parts = {};
  for (const part of TABLE_PARTS) {
    if (doc[part]) parts[part] = Object.fromEntries(Object.entries(doc[part]).filter(([id]) => keep(id)));
  }
  return { ...doc, ...parts };
}

/**
 * Holds the raw tables of `doc`, which replace what was held for its document, and returns the document without them; a document with none is returned as it is and leaves the held reads alone.
 * @param {RulesDoc} doc
 * @returns {RulesDoc}
 */
function holdReads(doc) {
  const isRaw = (/** @type {string} */ id) => isRawTable(doc.id, id);
  if (!Object.keys(doc.tables ?? {}).some(isRaw)) return doc;
  const book = doc.source?.book;
  reads.set(doc.id, { ...foundry.utils.deepClone(partOf(doc, isRaw)), ...(book ? { source: { book } } : {}) });
  mirror(doc.id);
  return partOf(doc, (id) => !isRaw(id));
}

/**
 * Mirrors one document's WORLD layer into the registry: this session's page reads and the tables decoded from the
 * rules compendium. The layer is dropped when neither holds the document. The source calls it on every client.
 * @param {string} docId
 */
function mirror(docId) {
  try {
    const layer = worldLayer(docId, reads.get(docId) ?? null, decodedDoc(docId));
    if (layer) {
      registry().registerTable(layer, { priority: PRIORITY.WORLD, source: MODULE_ID });
      mirrored.add(docId);
    } else if (mirrored.delete(docId)) {
      registry().unregisterTable(docId, { priority: PRIORITY.WORLD });
    }
  } catch (error) {
    console.error(`${MODULE_ID} | failed to register table layer "${docId}"`, error);
  }
}

/** Makes the rules compendium the registry's table source; call once at `init`, and to forget every table decoded so far. */
export function startTableStore() {
  onHydrated(mirror);
  startTableSource();
  for (const docId of new Set([...mirrored, ...reads.keys(), ...hydratedDocIds()])) mirror(docId);
}

/**
 * Deletes the setting an earlier release stored tables in, overrides included.
 * @returns {Promise<void>}
 */
async function removeOldStore() {
  if (!game.user.can("SETTINGS_MODIFY")) return;
  const stored = /** @type {Iterable<{key: string, delete: () => Promise<unknown>}>} */ (/** @type {unknown} */ (game.settings.storage.get("world") ?? []));
  for (const setting of [...stored]) {
    if (setting.key === OLD_STORE) await setting.delete();
  }
}

/** The contract implementation. Every write is one of the rules compendium, which needs a Judge's seat and an unlocked pack. */
export const ruledataImport = {
  /**
   * Registers one ruledata document: its finished tables are written into the
   * rules compendium, its raw ones held in memory, where the document's earlier
   * ones go. `decision` and `edits` carry a repair's word on a Judge's edits to
   * a table, as `decides` takes it. A table with no stored form is refused.
   * @param {RulesDoc} doc
   * @param {{decision?: unknown, edits?: object[] | null}} [options]
   * @returns {Promise<ImportReport>}
   */
  async importDoc(doc, { decision = null, edits = null } = {}) {
    if (!doc?.id) throw new Error(`${MODULE_ID}: imported document must carry an id`);
    const { codec, rest } = splitCodecTables(holdReads(doc));
    /** @type {ImportReport} */
    const report = codec.length ? await writeCodecTables(doc, codec, { decision, edits }) : { wrote: [], unchanged: [], held: [], refused: [] };
    for (const tableId of Object.keys(/** @type {RulesDoc} */ (rest).tables ?? {})) {
      console.error(`${MODULE_ID} | ${doc.id}.${tableId} has no stored form, so it was not kept`);
      noteUnwritten(`${doc.id}.${tableId}`);
      report.refused.push(tableId);
    }
    return report;
  },

  /**
   * Deletes what an earlier release stored and nothing reads: the raw tables'
   * documents in the rules compendium (`table-import.mjs` `removePageReads`),
   * edited or not, and the setting. Does nothing where the rules tables may not be written.
   * @param {ReadonlySet<string>} keys `<docId>.<tableId>` of each raw table
   * @returns {Promise<number>} how many documents were deleted
   */
  async removePageReads(keys) {
    if (!mayWriteTables()) return 0;
    await removeOldStore();
    return removeRawDocuments(keys);
  },

  /**
   * Deletes one document's tables from the rules compendium, and forgets its page reads.
   * @param {string} docId
   */
  async removeDoc(docId) {
    await removeCodecTables(docId);
    if (reads.delete(docId)) mirror(docId);
  },

  /** The ids of the documents this client reads tables of. */
  listDocs: () => [...new Set([...reads.keys(), ...presentDocIds()])].toSorted((a, b) => a.localeCompare(b)),

  /** Forgets this session's page reads and the tables decoded from the compendium; the next read loads them again. */
  reload() {
    reads.clear();
    startTableStore();
  },

  /** Writes one table as the Judge's own (`table-import.mjs` `setTable`); needs `mayWriteTables`. */
  setTable: (/** @type {string} */ docId, /** @type {string} */ tableId, /** @type {object} */ data) => setTable(docId, tableId, data),

  /** Puts to the Judge the changes the imports since the last call left standing (`apps/held-tables.mjs`); resolves to the ids of the documents rewritten. */
  askHeld: askHeldTables,
  /** Has the imports that follow write over the Judge's changes, unasked, until it is turned off. */
  restoreAll: restoreAllTables,

  /** Whether this seat may write a table by `setTable`; a seat that may not keeps the Judge's offer instead. */
  mayWriteTables,
};
