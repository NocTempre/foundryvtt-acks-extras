/* global game, Hooks, ui */
/**
 * The hydrator: imported rules tables held as world RollTables, decoded into
 * the lib tables registry on every client.
 *
 * Every stamped table (`flags["acks-extras"].cookbook.id` beginning `table.`)
 * whose `<docId>.<tableId>` has a codec (`lib/table-codecs.mjs`) is decoded
 * through the codec's `fromDocs` and offered to the registry as a WORLD layer
 * (`table-store.mjs` merges it with what the `importedTables` setting still
 * holds for the document). It runs at `init` from `game.data.tables`, which
 * holds the world's tables from construction while `game.tables` is not built
 * yet, so the calendar's read at `i18nInit` finds its table. After that every
 * create, update and delete of a RollTable or a TableResult, which fires on
 * every client, re-hydrates the one affected document id, debounced per id.
 *
 * A reader that reads a blank for a column the module needs (the column was
 * removed or retyped, or a value no longer fits) is told to a Judge once per
 * table per session, and only once the world is ready.
 */
import { MODULE_ID } from "./constants.mjs";
import { decodeTable, parseTableId, stampedTableId } from "../lib/table-codecs.mjs";

/** docId → `{tables, cites, book}`: what the world's documents decode to. */
const decoded = new Map();

/** Called with a docId after its decoded layer changed. */
let listener = () => {};

/** The pending debounce timer of each docId. */
const timers = new Map();

/** Quiet time before a burst of document writes re-hydrates its id. */
const DEBOUNCE_MS = 30;

/** Registers the function told which docId was re-hydrated (the store mirrors it into the registry). */
export function onHydrated(fn) {
  listener = typeof fn === "function" ? fn : () => {};
}

/**
 * The world's stamped table documents as plain data. Before the collection is
 * built (`init`) that is `game.data.tables`; after, each document's source. A
 * table's stamp is read before it is cloned, so a call for one document id
 * clones only that document's tables.
 * @param {string|null} [docId] only this document's
 * @returns {object[]}
 */
export function worldTables(docId = null) {
  const live = globalThis.game?.tables;
  const all = live ? [...live] : (globalThis.game?.data?.tables ?? []);
  return all
    .filter((t) => {
      const id = stampedTableId(t);
      return !!id && (!docId || parseTableId(id)?.docId === docId);
    })
    .map((t) => t.toObject?.() ?? t);
}

/**
 * Every stamped codec table document of the world, as `{id, parsed, data}`.
 * @param {string|null} [docId] only this document's
 */
export function codecTables(docId = null) {
  const out = [];
  for (const data of worldTables(docId)) {
    const id = stampedTableId(data);
    const parsed = parseTableId(id);
    if (parsed) out.push({ id, parsed, data });
  }
  return out;
}

/** One document id's decoded tables from the world's documents, or null where it has none. */
function decodeDoc(docId) {
  const groups = new Map();
  for (const t of codecTables(docId)) {
    if (!groups.has(t.parsed.key)) groups.set(t.parsed.key, []);
    groups.get(t.parsed.key).push(t);
  }
  const tables = {};
  const cites = {};
  const unread = [];
  let book = null;
  for (const [key, members] of groups) {
    const main = members.find((m) => m.parsed.subKey == null);
    if (!main) continue;
    try {
      const read = decodeTable(key, members.map((m) => ({ subKey: m.parsed.subKey, doc: m.data })));
      if (!read) continue;
      tables[main.parsed.tableId] = read.table;
      const stamp = main.data.flags?.[MODULE_ID]?.cookbook ?? {};
      if (stamp.cite) cites[main.parsed.tableId] = stamp.cite;
      book ??= stamp.book ?? null;
      unread.push(...read.unread);
    } catch (err) {
      console.error(`${MODULE_ID} | could not read the table documents of "${key}"`, err);
    }
  }
  return Object.keys(tables).length ? { tables, cites, book, unread } : null;
}

/** Decodes the world's tables into the cache and registers the hydrator as the registry's table source; returns how many documents it holds. Call once at `init`. */
export function hydrateAll() {
  registerTableSource();
  decoded.clear();
  const ids = new Set(codecTables().map((t) => t.parsed.docId));
  for (const docId of ids) {
    const doc = decodeDoc(docId);
    if (doc) {
      decoded.set(docId, doc);
      tellUnread(doc.unread);
    }
  }
  return decoded.size;
}

/**
 * The registry's table source while storage is the world's RollTables: every
 * document is decoded into memory at `init` and re-decoded as its documents
 * change, so `present` answers from what was decoded and `ensure` has nothing
 * to load.
 */
export const tableSource = Object.freeze({
  present: (docId, tableId) => (tableId == null ? decoded.has(docId) : decoded.get(docId)?.tables?.[tableId] != null),
  ensure: () => Promise.resolve(),
});

/** Registers the hydrator as the registry's table source (`hydrateAll` does, at `init`, where the shared registry is attached). */
export function registerTableSource() {
  globalThis.acksExtras?.lib?.tables?.setTableSource?.(tableSource);
}

/** What one document id decodes to (`{tables, cites, book}`), or null. */
export const decodedDoc = (docId) => decoded.get(docId) ?? null;

/** Every document id the world's table documents supply. */
export const hydratedDocIds = () => [...decoded.keys()];

/**
 * Re-hydrates one document id now and tells the listener, which re-registers
 * or drops the layer.
 * @param {string} docId
 */
export function rehydrate(docId) {
  clearTimeout(timers.get(docId));
  timers.delete(docId);
  const doc = decodeDoc(docId);
  if (doc) {
    decoded.set(docId, doc);
    tellUnread(doc.unread);
  } else decoded.delete(docId);
  listener(docId);
}

/** Re-hydrates `docId` once its writes have gone quiet. */
export function scheduleRehydrate(docId) {
  clearTimeout(timers.get(docId));
  timers.set(docId, setTimeout(() => rehydrate(docId), DEBOUNCE_MS));
}

/** Runs the pending re-hydration of `docId` now, if one is waiting: a writer that reads the registry straight after its write calls this. */
export function flushRehydrate(docId) {
  if (timers.has(docId)) rehydrate(docId);
}

/** The document id a table or result document belongs to, or null for any other. */
function docIdOf(doc) {
  const table = doc?.documentName === "TableResult" || doc?.parent?.documentName === "RollTable" ? doc.parent : doc;
  const id = stampedTableId(table);
  return id ? (parseTableId(id)?.docId ?? null) : null;
}

/** Registers the hooks that keep the cache current on every client. Call once at `init`. */
export function installHydrationHooks() {
  for (const name of ["createRollTable", "updateRollTable", "deleteRollTable", "createTableResult", "updateTableResult", "deleteTableResult"]) {
    Hooks.on(name, (doc) => {
      const docId = docIdOf(doc);
      if (docId) scheduleRehydrate(docId);
    });
  }
}

/* ------------------------- telling a Judge what read blank ------------------------- */

/** Table names already told this session, and the notices waiting for `ready`. */
const told = new Set();
const queued = [];

/** Posts the queued notices, GM seats only, formatted now: at `init` the translations are not loaded yet. */
function flushNotices() {
  const waiting = queued.splice(0);
  if (!game.user?.isGM) return;
  for (const { table, columns } of waiting) ui.notifications?.warn(game.i18n.format("ACKS-LOCATION.tables.columnUnread", { table, columns }));
}

/**
 * Says once per table per session, on a GM seat, that a column the module reads
 * came back blank. At `init` the notice waits for `ready`.
 * @param {{name: string, key: string}[]} unread
 */
export function tellUnread(unread) {
  const byTable = new Map();
  for (const { name, key } of unread ?? []) {
    if (!byTable.has(name)) byTable.set(name, new Set());
    byTable.get(name).add(key);
  }
  for (const [name, keys] of byTable) {
    if (told.has(name)) continue;
    told.add(name);
    console.warn(`${MODULE_ID} | table "${name}": ${[...keys].join(", ")} read as blank`);
    queued.push({ table: name, columns: [...keys].join(", ") });
  }
  if (!queued.length) return;
  if (game.ready) flushNotices();
  else Hooks.once("ready", flushNotices);
}

/** Forgets what was told (a scratch check sees a notice again). */
export const forgetUnreadNotices = () => {
  told.clear();
  queued.length = 0;
};
