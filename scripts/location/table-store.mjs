/**
 * The `ruledata-import` provider (lib service contract, v2, see docs/lib/API.md):
 * a table with a codec (`lib/table-codecs.mjs`) is written as a RollTable of the
 * world's rules compendium and read from it when a reader asks
 * (`table-import.mjs`, `table-source.mjs`); every other table is persisted in the
 * `importedTables` setting. Both are mirrored into the lib tables registry on
 * every client as the document's WORLD layer.
 * Consumers call the contract and read the registry; nobody names this
 * feature. Everything here arrived via a GM's own-book import.
 */
import { MODULE_ID } from "./constants.mjs";
import { countMaterializedDocs as countMaterialized, removeMaterializedDocs as removeMaterialized } from "./table-docs.mjs";
import { worldLayer } from "../lib/table-codecs.mjs";
import { announceTablesWritten } from "../lib/tables.mjs";
import { decodedDoc, hydratedDocIds, onHydrated, presentDocIds, startTableSource } from "./table-source.mjs";
import { mayWriteTables, setTable as writeTable } from "./table-import.mjs";
import { notifyFault } from "../lib/notify.mjs";

const SETTING = "importedTables";

const lib = () => globalThis.acksExtras?.lib;

/** Layers this client has mirrored into the registry, as "docId:priority". */
let _registered = new Set();

/** The registry's WORLD priority. */
const WORLD = () => lib().tables.PRIORITY.WORLD;

/**
 * One document's WORLD layer: what the setting holds for it, with the tables
 * decoded from the rules compendium laid over (`worldLayer`). Null when neither holds it.
 */
function worldLayerOf(docId, entry) {
  return worldLayer(docId, entry?.doc ?? null, decodedDoc(docId));
}

/**
 * Mirror the persisted store and the tables decoded so far into the lib
 * registry; drop vanished layers. A WORLD entry of the setting and the tables
 * decoded from the compendium are one layer per document id.
 */
function syncRegistry(store) {
  const next = new Set();
  const worldEntries = new Map();
  for (const entry of Object.values(store ?? {})) {
    if (!entry?.doc?.id) continue;
    if (entry.priority === WORLD()) {
      worldEntries.set(entry.doc.id, entry);
      continue;
    }
    try {
      lib().tables.registerTable(entry.doc, { priority: entry.priority, source: entry.source ?? MODULE_ID });
      next.add(`${entry.doc.id}:${entry.priority}`);
    } catch (error) {
      console.error(`${MODULE_ID} | failed to register persisted table "${entry.doc.id}"`, error);
    }
  }
  for (const docId of new Set([...worldEntries.keys(), ...hydratedDocIds()])) {
    const entry = worldEntries.get(docId);
    try {
      lib().tables.registerTable(worldLayerOf(docId, entry), { priority: WORLD(), source: entry?.source ?? MODULE_ID });
      next.add(`${docId}:${WORLD()}`);
    } catch (error) {
      console.error(`${MODULE_ID} | failed to register table layer "${docId}"`, error);
    }
  }
  for (const key of _registered) {
    if (next.has(key)) continue;
    const cut = key.lastIndexOf(":");
    lib().tables.unregisterTable(key.slice(0, cut), { priority: Number(key.slice(cut + 1)) });
  }
  _registered = next;
  return next.size;
}

/**
 * Re-mirrors one document's WORLD layer after its decoded tables changed: the
 * source calls it on every client. The layer is dropped when neither the
 * setting nor a decoded table holds the document id any more.
 */
function refreshWorldLayer(docId) {
  const key = `${docId}:${WORLD()}`;
  try {
    const layer = worldLayerOf(docId, readStore()[key]);
    if (layer) {
      lib().tables.registerTable(layer, { priority: WORLD(), source: readStore()[key]?.source ?? MODULE_ID });
      _registered.add(key);
    } else if (_registered.delete(key)) {
      lib().tables.unregisterTable(docId, { priority: WORLD() });
    }
  } catch (error) {
    console.error(`${MODULE_ID} | failed to refresh table layer "${docId}"`, error);
  }
}

function readStore() {
  return foundry.utils.deepClone(game.settings.get(MODULE_ID, SETTING) ?? {});
}

/** Whether this user may write the store: the permission Foundry asks of a world-setting write, never the role. */
export const mayWriteStore = () => Boolean(game.user?.can?.("SETTINGS_MODIFY"));

/** Refuse a store write from a seat Foundry would refuse it. */
function assertMayWriteStore() {
  if (!mayWriteStore()) throw new Error(`${MODULE_ID}: needs the permission to modify world settings`);
}

/** Register the world-scope store; onChange keeps every client mirrored. */
export function registerStoreSetting() {
  game.settings.register(MODULE_ID, SETTING, {
    scope: "world",
    config: false,
    type: Object,
    default: {},
    onChange: (value) => syncRegistry(value),
  });
}

/**
 * Register the compendium as the registry's table source and mirror what the
 * setting holds (call once at init, and to reload, which forgets every table
 * decoded so far). Tables of the compendium reach the registry as readers ask
 * for them, and the source keeps each decoded document's layer current.
 */
export function registerPersisted() {
  onHydrated(refreshWorldLayer);
  startTableSource();
  return syncRegistry(readStore());
}

/**
 * The contract implementation. A write to the store asks the world-settings
 * permission; a table with a codec is written into the rules compendium, which
 * needs a Judge's seat and an unlocked pack; materializing and removing
 * documents stay a Judge's. Persistence triggers the setting's onChange, which
 * is what actually updates every registry; a table document's own writes reach
 * it through the source.
 */
export const ruledataImport = {
  /**
   * Persist and register one ruledata document. Its tables that have a codec
   * are written into the rules compendium (never into the setting, and dropped
   * from it where an earlier import put them there; a table the compendium
   * refuses is reported in `refused` and stored nowhere); the rest go to the
   * setting. A codec table the document does not list is left as it stands.
   * Contract v2: `decision` and `edits` carry a repair's word on a Judge's
   * edits to a table, as `decides` takes it, and the call answers with what it
   * wrote and held. `{wrote, unchanged, held, refused}` are table ids and held edits.
   * @returns {Promise<{wrote: string[], unchanged: string[], held: object[], refused: string[]}>}
   */
  async importDoc(doc, { priority, source, decision = null, edits = null } = {}) {
    assertMayWriteStore();
    if (!doc?.id) throw new Error(`${MODULE_ID}: imported document must carry an id`);
    const p = priority ?? lib().tables.PRIORITY.WORLD;
    let report = { wrote: [], unchanged: [], held: [], refused: [] };
    let rest = doc;
    let inDocuments = [];
    if (p === WORLD()) {
      const { splitCodecTables, writeCodecTables } = await import("./table-import.mjs");
      const split = splitCodecTables(doc);
      if (split.codec.length) {
        report = await writeCodecTables(doc, split.codec, { decision, edits });
        inDocuments = split.codec.filter((c) => !report.refused.includes(c.tableId)).map((c) => c.tableId);
        rest = split.rest;
      }
    }
    const store = readStore();
    const key = `${doc.id}:${p}`;
    // A table now held in documents loses its override: the registry reads an override over the WORLD layer, so one left standing would hide every edit made in the table's sheet.
    let dropped = dropOverrides(store, doc.id, inDocuments);
    if (rest !== doc && !Object.keys(rest.tables ?? {}).length && !rest.throws) {
      // Every table of the document has a codec: nothing is left for the setting, and an earlier import's copy goes.
      if (key in store) {
        delete store[key];
        dropped = true;
      }
      if (dropped) await game.settings.set(MODULE_ID, SETTING, store);
    } else {
      store[key] = { doc: rest, priority: p, source: source ?? null, importedAt: Date.now() };
      await game.settings.set(MODULE_ID, SETTING, store);
      // Read the write back and fail loudly if it did not land.
      // See docs/location/DECISIONS.md, "A write to the table store is verified, not assumed (2026-07-19)".
      const persisted = game.settings.get(MODULE_ID, SETTING);
      if (!persisted?.[key]) {
        notifyFault("error", `acks-extras | "${doc.id}" did not persist to world data — check the world's storage and re-import.`);
        throw new Error(`${MODULE_ID}: persist verification failed for "${doc.id}"`);
      }
    }
    // Imported tables become FOUNDRY documents too (prefilled RollTables /
    // JSON journal pages) — the audit-and-tweak surface. Best-effort; it also
    // deletes an earlier pass's projection of a table that now has a codec.
    try {
      const { materializeAll } = await import("./table-docs.mjs");
      await materializeAll();
    } catch (error) {
      console.warn(`${MODULE_ID} | auto-materialize after import failed`, error);
    }
    return report;
  },

  /**
   * Contract v1.1 (additive): materialize every imported table as a
   *  Foundry document; consumers (cookbook macros) call this by service.
   */
  async materializeDocs() {
    if (!game.user.isGM) throw new Error(`${MODULE_ID}: GM only`);
    const { materializeAll } = await import("./table-docs.mjs");
    return materializeAll();
  },

  /**
   * Contract v1.3 (additive): how many documents materialization has
   *  created — the figure a remove-all confirm shows before deleting. v1.4
   *  adds `{sidebar: true}`: only the sidebar's, for a caller that deletes the
   *  library's packs whole and wants what those take with them left out.
   */
  countMaterializedDocs(options = {}) {
    return countMaterialized(options);
  },

  /**
   * Contract v1.3 (additive): delete the materialized documents (tables,
   *  folders, journal), on the shelves and in the sidebar both. Documents
   *  only — the imported table DATA in the world store stays registered, and
   *  the next materialize rebuilds them.
   */
  async removeMaterializedDocs() {
    if (!game.user.isGM) throw new Error(`${MODULE_ID}: only a GM may remove rules-table documents`);
    return removeMaterialized();
  },

  /** Unpersist and unregister one document; at WORLD priority its codec tables are deleted from the rules compendium too. */
  async removeDoc(docId, { priority } = {}) {
    assertMayWriteStore();
    const p = priority ?? lib().tables.PRIORITY.WORLD;
    if (p === WORLD()) {
      const { removeCodecTables } = await import("./table-import.mjs");
      await removeCodecTables(docId);
    }
    const store = readStore();
    delete store[`${docId}:${p}`];
    await game.settings.set(MODULE_ID, SETTING, store);
  },

  listDocs() {
    const stored = Object.values(readStore()).map((e) => ({ id: e.doc?.id, priority: e.priority, source: e.source }));
    const held = new Set(stored.filter((e) => e.priority === WORLD()).map((e) => e.id));
    const inPack = presentDocIds().filter((id) => !held.has(id)).map((id) => ({ id, priority: WORLD(), source: MODULE_ID }));
    return [...stored, ...inPack].sort((a, b) => (a.id ?? "").localeCompare(b.id ?? "") || a.priority - b.priority);
  },

  /**
   * Contract v1.2 (additive): re-mirror the persisted WORLD store into the
   * in-memory registry, forget the tables decoded from the compendium (the next
   * read loads them again), and report what is present. Reloads from world data,
   * without the original book. Not GM-gated.
   * @returns {{layers:number, docs:string[]}}
   */
  reload() {
    const layers = registerPersisted();
    const docs = [...new Set([...Object.values(readStore()).map((e) => e?.doc?.id), ...presentDocIds()].filter(Boolean))];
    return { layers, docs };
  },

  /**
   * Additive: write one table as the Judge's own, in the rules
   * compendium: `data` is the table as the readers parse it, and it replaces
   * what the compendium holds (a row the data lacks is removed). A table nothing
   * imported is created with no book and no page; one the import wrote keeps its
   * stamp, and what differs from the import reads as the Judge's. Needs a GM who
   * owns the unlocked compendium (`mayWriteTables`). An override of the table
   * from before is dropped, which asks the world-settings permission.
   * `setTable(docId, tableId, data) → Promise<boolean>`, whether anything was written.
   */
  async setTable(docId, tableId, data) {
    const store = readStore();
    const shadowed = dropOverrides(store, docId, [tableId]);
    if (shadowed) assertMayWriteStore();
    const wrote = await writeTable(docId, tableId, data);
    if (shadowed) await game.settings.set(MODULE_ID, SETTING, store);
    return wrote;
  },

  /** Additive: whether this seat may write a table by `setTable`; a seat that may not keeps the Judge's offer instead. */
  mayWriteTables: () => mayWriteTables(),

  /**
   * Contract v1.5 (additive): set one table's override, a Judge's own figure
   * over an import. Needs the permission to modify world settings.
   * `setOverride(docId, tableId, data, meta = {}) → Promise<void>`
   */
  setOverride: (docId, tableId, data, meta = {}) => setOverride(docId, tableId, data, meta),
};

/* ------------------------- override layer (priority 30) ------------------------- */
/**
 * Tweaks live as PARTIAL docs at OVERRIDE priority in the same store —
 * one entry per docId holding only the overridden tables (the registry
 * layers per table, so the world import shows through underneath).
 * `_meta[tableKey]` records where each override came from (source uuid).
 */

const overrideKey = (docId) => `${docId}:${lib().tables.PRIORITY.OVERRIDE}`;

/** Take the named tables out of a document's override layer in `store` (dropping the layer when nothing is left); whether anything went. */
function dropOverrides(store, docId, tableIds) {
  const entry = store[overrideKey(docId)];
  const gone = tableIds.filter((id) => entry?.doc?.tables && id in entry.doc.tables);
  if (!gone.length) return false;
  for (const id of gone) {
    delete entry.doc.tables[id];
    delete entry.doc._meta?.[id];
  }
  if (!Object.keys(entry.doc.tables).length) delete store[overrideKey(docId)];
  return true;
}

/** Where one table's override came from (`_meta` of the override layer), or null. */
export function overrideMeta(docId, tableKey) {
  const entry = readStore()[overrideKey(docId)];
  return entry?.doc?._meta?.[tableKey] ?? null;
}

/** Does the override layer hold this table? */
export function hasOverride(docId, tableKey) {
  const entry = readStore()[overrideKey(docId)];
  return Boolean(entry?.doc?.tables && tableKey in entry.doc.tables);
}

/**
 * Set (or replace) one table's override. tableKey = tableId. The tables-written
 * subscribers (the figure keeper) are told once the setting has stored it, so a
 * Judge's edit recomputes what is stored from the table.
 */
export async function setOverride(docId, tableId, data, meta = {}) {
  assertMayWriteStore();
  const P = lib().tables.PRIORITY.OVERRIDE;
  const store = readStore();
  const entry = store[overrideKey(docId)] ?? { doc: { id: docId, tables: {}, _meta: {} }, priority: P, source: "override" };
  entry.doc.tables = { ...entry.doc.tables, [tableId]: data };
  entry.doc._meta = { ...entry.doc._meta, [tableId]: { ...meta, time: Date.now() } };
  store[overrideKey(docId)] = entry;
  await game.settings.set(MODULE_ID, SETTING, store);
  announceTablesWritten({ docId, tableIds: [tableId], userId: game.userId });
}

/** Remove one table's override; drops the layer when nothing is left. Told to the tables-written subscribers as `setOverride` is. */
export async function clearOverride(docId, tableId) {
  assertMayWriteStore();
  const store = readStore();
  const entry = store[overrideKey(docId)];
  if (!entry?.doc) return;
  delete entry.doc.tables?.[tableId];
  delete entry.doc._meta?.[tableId];
  if (!Object.keys(entry.doc.tables ?? {}).length) delete store[overrideKey(docId)];
  await game.settings.set(MODULE_ID, SETTING, store);
  announceTablesWritten({ docId, tableIds: [tableId], userId: game.userId });
}
