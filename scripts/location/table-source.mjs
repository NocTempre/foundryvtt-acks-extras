/* global game, Hooks, ui */
/**
 * The registry's table source: imported rules tables held in the world's rules
 * compendium (`rulesPack`), decoded into the lib tables registry one table at a
 * time, when a reader asks.
 *
 * Every table document of the pack is stamped `table.<docId>.<tableId>[.<subKey>]`
 * (`flags["acks-extras"].cookbook.id`) and stored under `tableDocId` of that stamp,
 * so which tables exist is known from the pack's startup index alone: `present`
 * answers from it with no server call, as do `decoded` (whether this client has
 * decoded a table) and `tableIds` (the tables the index holds for a document).
 * `ensure` reads the stamp index once
 * (`shelfIndex`), selects the members of each wanted `<docId>.<tableId>` (the
 * index rows whose stamp parses to that key, so a nested table's id is never
 * taken for a member), loads just those documents by id (`loadIds`), decodes
 * them through the table's codec (`lib/table-codecs.mjs`) and offers the result
 * to the registry as a WORLD layer (`table-store.mjs` merges it with this
 * session's page reads of the document). Nothing loads the pack
 * at `ready`, and a read loads only its table's members; a load that names no
 * table loads the document's tables not decoded yet. The registry holds
 * plain JSON, never a Document, so the pack's idle eviction costs it nothing:
 * the next read of an evicted table loads it again.
 *
 * Staying current, on every client: a create, update or delete of a table or
 * result of a decoded table re-decodes that table, debounced; the pack's
 * `updateCompendium` hook checks each decoded table's member ids against the
 * pack's index, which catches the delete of a document this client never held
 * (core fires no document hook for it); a pack that is gone drops every layer.
 * A table decoded here keeps its old value until the new one lands. The same
 * hooks raise the pack-write signal for every table of the pack, decoded here or
 * not (`lib/tables.mjs` `onTablesWritten`), once per document and writer per quiet
 * burst, after the re-decodes; the importer joins it through `announceWrite`.
 * Core fires the update and create hooks on a client that never held the
 * document, and the delete hook only where it held it.
 *
 * A table a Judge put in place of an imported one (`lib/table-swaps.mjs`) is
 * decoded instead of it, under the imported table's key and members, and the
 * same hooks re-read it when it changes or goes.
 *
 * A reader that reads a blank for a column the module needs (the column was
 * removed or retyped, or a value no longer fits) is told to a Judge once per
 * table per session, and only once the world is ready.
 */
import { MODULE_ID } from "./constants.mjs";
import { codecDocId, codecIds, codecKeysOf, codecTableId, decodeTable, parseTableId, stampedTableId, tableDocId } from "../lib/table-codecs.mjs";
import { loadIds, RULES_PACK_ID, rulesPack, shelfIndex } from "../lib/library.mjs";
import { announceTablesWritten } from "../lib/tables.mjs";
import { notifyFault } from "../lib/notify.mjs";
import { keysSwappedTo, startTableSwaps, swappedTable } from "../lib/table-swaps.mjs";

/** docId → `{tables, cites, subCites, edited, book, members}`: what this client has decoded; `edited` holds the `decodeTable` mark of each table the Judge changed; `subCites` is `{tableId: {key: cite}}` for each sub-table, and each row of the main table, whose stamp names a page other than the table's; `members` maps a tableId to the document ids its decode read. */
const decoded = /** @type {Map<string, DecodedDoc>} */ (new Map());

/** @typedef {{tables: Record<string, unknown>, cites: Record<string, string>, subCites: Record<string, Record<string, string>>, edited: Record<string, import("../lib/table-codecs.mjs").Edited>, book: string | null, members: Map<string, string[]>}} DecodedDoc */

/** Called with a docId after its decoded layer changed. */
let listener = () => {};

/** Quiet time before a burst of document writes re-decodes what they touched. */
const DEBOUNCE_MS = 30;

/** Loads in flight, by `<docId>.<tableId>` (`<docId>.*` for a whole document): every caller that asks while one runs shares it. */
const flights = new Map();

/** Registers the function told which docId's decoded layer changed (the store mirrors it into the registry). */
export function onHydrated(fn) {
  listener = typeof fn === "function" ? fn : () => {};
}

/** The id of a codec key's main table document in the pack. */
const mainIdOf = (key) => tableDocId(`table.${key}`);

/** The codec keys of one document id. */
const keysOf = codecKeysOf;

/** Drops every decoded layer, as the registry's source for a pack that is gone. */
function dropAll() {
  const ids = [...decoded.keys()];
  decoded.clear();
  for (const docId of ids) listener(docId);
}

/**
 * The rules pack, or null. A pack that is gone while tables are decoded drops
 * their layers on the next touch, which is this call.
 */
function livePack() {
  const pack = rulesPack();
  if (!pack && decoded.size) queueMicrotask(dropAll);
  return pack;
}

/** Stamp ids no codec claims, already told this session. */
const unknown = new Set();

/**
 * Says once per table that the pack holds it and this version of the module has no way to read it: such a table otherwise reads as never imported.
 * @param {string} id the table's stamp id
 */
function tellUnknown(id) {
  if (unknown.has(id)) return;
  unknown.add(id);
  console.warn(`${MODULE_ID} | the rules compendium holds "${id}", which this version cannot read: it counts as not imported`);
}

/**
 * The index rows of the pack's stamped tables, grouped: codec key → sub-key
 * (`null` for the main table) → row. The stamp is on an index row only after
 * `shelfIndex`. Where two rows carry one stamp (a Judge's duplicate), the row
 * stored under the derived id (`tableDocId`) is the member.
 * @param {object} pack
 * @param {string|null} [docId] only this document's keys
 * @returns {Map<string, Map<string|null, object>>}
 */
function groupMembers(pack, docId = null) {
  const groups = new Map();
  for (const row of pack.index.values()) {
    const id = stampedTableId(row);
    const parsed = id ? parseTableId(id) : null;
    if (id && !parsed) tellUnknown(id);
    if (!parsed || (docId && parsed.docId !== docId)) continue;
    let subs = groups.get(parsed.key);
    if (!subs) groups.set(parsed.key, (subs = new Map()));
    const sub = parsed.subKey ?? null;
    if (!subs.has(sub) || row._id === tableDocId(id)) subs.set(sub, row);
  }
  return groups;
}

/** @typedef {{cite?: string, book?: string, sum?: unknown, part?: unknown, added?: boolean}} TableStamp */

/**
 * A table document of the rules compendium as stored data.
 * @typedef {{_id: string, name: string, formula: string, description?: string, flags?: Record<string, {cookbook?: TableStamp} | undefined>, results: import("../lib/table-codecs.mjs").ResultData[]}} TableData
 */

/**
 * A table document of the rules compendium as its writers and sheets use it.
 * @typedef {object} PackTable
 * @property {string} id
 * @property {string} uuid
 * @property {string} name
 * @property {{contents: {documentUuid?: string | null}[]}} results
 * @property {{mode: string, render: (options: {force: boolean}) => unknown}} sheet
 * @property {() => TableData} toObject
 * @property {(changes: object, options?: object) => Promise<unknown>} update
 * @property {(type: "TableResult", data: object[], options?: object) => Promise<unknown>} createEmbeddedDocuments
 * @property {(type: "TableResult", data: object[], options?: object) => Promise<unknown>} updateEmbeddedDocuments
 * @property {(type: "TableResult", ids: (string | undefined)[], options?: object) => Promise<unknown>} deleteEmbeddedDocuments
 */

/**
 * The loaded documents of one codec table: its main and sub-tables, found by
 * stamp in the pack's index (read once if it has not been) and loaded by id. A
 * table the pack does not hold answers an empty list.
 * @param {object} pack the rules pack
 * @param {string} key `<docId>.<tableId>`
 * @returns {Promise<{subKey: string|null, doc: PackTable, id: string}[]>} `doc` a live Document, `id` its stamp id
 */
export async function membersOf(pack, key) {
  if (!pack.indexed) await shelfIndex(pack);
  const subs = groupMembers(pack, codecDocId(key)).get(key) ?? new Map();
  const docs = await loadIds(pack, [...subs.values()].map((row) => row._id));
  const byId = new Map(docs.map((doc) => [doc.id, /** @type {PackTable} */ (/** @type {unknown} */ (doc))]));
  return [...subs].flatMap(([subKey, row]) => (byId.has(row._id) ? [{ subKey, doc: byId.get(row._id), id: stampedTableId(row) }] : []));
}

/**
 * The ids of every table document of one document id in the pack, sub-tables
 * included, read from the pack's stamp index (read once if it has not been)
 * without loading a document.
 * @param {object} pack the rules pack
 * @param {string} docId
 * @returns {Promise<string[]>}
 */
export async function idsHeld(pack, docId) {
  if (!pack.indexed) await shelfIndex(pack);
  return [...groupMembers(pack, docId).values()].flatMap((subs) => [...subs.values()].map((row) => row._id));
}

/**
 * The table ids the pack holds for one document id (a table and its sub-tables
 * count once), read from the stamp index without loading a document.
 * @param {object} pack the rules pack
 * @param {string} docId
 * @returns {Promise<string[]>}
 */
export async function tableIdsHeld(pack, docId) {
  if (!pack.indexed) await shelfIndex(pack);
  return [...groupMembers(pack, docId).keys()].map(codecTableId);
}

/**
 * The pages a table's parts were read from where they differ from the table's:
 * each sub-table's stamp, and each stamped row of the main table whose stamp
 * carries a `cite`, by sub-key or part.
 * @param {{subKey: string|null, doc: object}[]} docs the table's documents as data
 * @param {string|undefined} cite the main table's stamped page
 * @returns {Record<string, string>}
 */
function subCitesOf(docs, cite) {
  const out = {};
  for (const { subKey, doc } of docs) {
    if (subKey !== null) {
      const own = doc.flags?.[MODULE_ID]?.cookbook?.cite;
      if (own && own !== cite) out[subKey] = own;
      continue;
    }
    for (const result of doc.results ?? []) {
      const stamp = result.flags?.[MODULE_ID]?.cookbook;
      if (stamp?.cite && stamp.part !== undefined) out[String(stamp.part)] = stamp.cite;
    }
  }
  return out;
}

/**
 * Sets `tableId`'s slot of a per-table record, or empties it where `value` is falsy.
 * @param {Record<string, unknown>} record
 * @param {string} tableId
 * @param {unknown} value
 */
function setSlot(record, tableId, value) {
  if (value) record[tableId] = value;
  else delete record[tableId];
}

/**
 * Reads, decodes and registers `wanted` (`<docId>.<tableId>` keys), or when null
 * every key the pack holds for `docId` that this client has not decoded; a
 * document with nothing left to decode makes no call to the server.
 * @param {string} docId
 * @param {string[] | null} wanted
 */
async function run(docId, wanted) {
  const pack = livePack();
  if (!pack) return;
  if (!pack.indexed) await shelfIndex(pack);
  const groups = groupMembers(pack, docId);
  const own = new Set(keysOf(docId));
  const keys = wanted ?? [...groups.keys()].filter((key) => own.has(key) && !isDecoded(docId, codecTableId(key)));
  if (!keys.length) return;
  const ids = keys.flatMap((key) => [...(groups.get(key)?.values() ?? [])].map((row) => row._id));
  const byId = new Map((await loadIds(pack, ids)).map((doc) => [doc.id, doc]));
  const entry = decoded.get(docId) ?? { tables: {}, cites: {}, subCites: {}, edited: {}, book: null, members: new Map() };
  let changed = false;
  for (const key of keys) {
    const tableId = codecTableId(key);
    const subs = groups.get(key);
    if (!subs?.has(null)) {
      // The table has no main document in the pack: it is gone.
      if (entry.members.delete(tableId)) {
        for (const record of [entry.tables, entry.cites, entry.subCites, entry.edited]) setSlot(record, tableId, null);
        changed = true;
      }
      continue;
    }
    const docs = [...subs].flatMap(([subKey, row]) => (byId.has(row._id) ? [{ subKey, doc: byId.get(row._id).toObject() }] : []));
    // A member that did not load leaves the table as it stood: a partial decode would read as a smaller table.
    if (docs.length < subs.size) continue;
    try {
      const used = await Promise.all(docs.map(async ({ subKey, doc }) => ({ subKey, doc: (await swappedTable(subKey === null ? key : `${key}.${subKey}`)) ?? doc })));
      const main = /** @type {TableData} */ (used.find((d) => d.subKey === null).doc);
      const read = decodeTable(key, used);
      if (!read) continue;
      const stamp = main.flags?.[MODULE_ID]?.cookbook ?? {};
      entry.tables[tableId] = read.table;
      setSlot(entry.edited, tableId, read.edited);
      setSlot(entry.cites, tableId, stamp.cite);
      const own = subCitesOf(docs, stamp.cite);
      setSlot(entry.subCites, tableId, Object.keys(own).length ? own : null);
      entry.book ??= stamp.book ?? null;
      entry.members.set(tableId, docs.map((d) => d.doc._id));
      tellUnread(read.unread);
      changed = true;
    } catch (error) {
      console.error(`${MODULE_ID} | could not read the table documents of "${key}"`, error);
    }
  }
  if (entry.members.size) decoded.set(docId, entry);
  else decoded.delete(docId);
  if (changed) listener(docId);
}

/** Whether this client has decoded `tableId` of `docId`. */
const isDecoded = (docId, tableId) => decoded.get(docId)?.members.has(tableId) === true;

/**
 * The registry's table source (`lib/tables.mjs` `setTableSource`): `present`,
 * `decoded` and `tableIds` answer from the pack's startup index and what this
 * client has decoded, with no server call; `ensure` loads and decodes what was
 * asked.
 */
export const tableSource = Object.freeze({
  present(docId, tableId) {
    const pack = livePack();
    if (!pack) return false;
    if (tableId != null) return pack.index.has(mainIdOf(`${docId}.${tableId}`));
    return keysOf(docId).some((key) => pack.index.has(mainIdOf(key)));
  },
  decoded: isDecoded,
  tableIds(docId) {
    const pack = livePack();
    if (!pack) return [];
    return keysOf(docId).filter((key) => pack.index.has(mainIdOf(key))).map(codecTableId);
  },
  ensure(docId, tableIds) {
    const names = tableIds ? [...new Set(tableIds)].map((t) => `${docId}.${t}`) : [`${docId}.*`];
    const waits = [];
    const fresh = [];
    for (const name of names) {
      const running = flights.get(name);
      if (running) waits.push(running);
      else fresh.push(name);
    }
    if (fresh.length) {
      const load = run(docId, tableIds ? fresh : null).finally(() => {
        for (const name of fresh) if (flights.get(name) === load) flights.delete(name);
      });
      for (const name of fresh) flights.set(name, load);
      waits.push(load);
    }
    return Promise.all(waits).then(() => undefined);
  },
});

/** Registers this source with the registry and forgets what was decoded; call once at `init`, where the shared registry is attached. */
export function startTableSource() {
  decoded.clear();
  globalThis.acksExtras?.lib?.tables?.setTableSource?.(tableSource);
}

/** What one document id has decoded on this client (`{tables, cites, subCites, edited, book}`), or null. */
export const decodedDoc = (docId) => decoded.get(docId) ?? null;

/** Every document id with a table decoded on this client. */
export const hydratedDocIds = () => [...decoded.keys()];

/** Every document id the pack holds a table of, from its startup index alone. */
export function presentDocIds() {
  const pack = livePack();
  if (!pack) return [];
  return [...new Set(codecIds().filter((key) => pack.index.has(mainIdOf(key))).map(codecDocId))];
}

/**
 * Re-decodes the tables of one document id this client already decoded, now,
 * and tells the listener: a writer that reads the registry straight after its
 * write calls this. A table not decoded here stays unread until a reader asks.
 * @param {string} docId
 * @returns {Promise<void>}
 */
export async function redecode(docId) {
  dirty.delete(docId);
  const held = decoded.get(docId);
  if (held) await run(docId, [...held.members.keys()].map((tableId) => `${docId}.${tableId}`));
}

/* ------------------------- staying current ------------------------- */

/** docId → the tableIds a write touched, waiting for the debounce. */
const dirty = new Map();

/** Whether the pack's index is to be checked against the decoded tables' members. */
let verify = false;

/** The pending debounce timer. */
let timer = null;

/** `<docId>\0<userId>` → the write waiting to be announced: `{docId, userId, tableIds}`. Kept apart from `dirty`, which `redecode` clears. */
const written = new Map();

/** Records one document's write for the announcement the debounce ends with. */
function noteWrite(docId, tableIds, userId) {
  const key = `${docId}\0${userId ?? ""}`;
  if (!written.has(key)) written.set(key, { docId, userId: userId ?? null, tableIds: new Set() });
  for (const id of tableIds) written.get(key).tableIds.add(id);
  later();
}

/**
 * Raises the pack-write signal (`lib/tables.mjs` `onTablesWritten`) for a write
 * this client made or knows of outside the document hooks, which core fires for
 * a table document only where the client holds it. The importer calls it for
 * the tables it wrote or removed. It joins the burst the hooks started, so one
 * document is announced once per quiet period.
 * @param {string} docId
 * @param {string[]} tableIds
 * @param {string|null} [userId] defaults to this seat
 */
export function announceWrite(docId, tableIds, userId = game.user?.id ?? null) {
  if (tableIds?.length) noteWrite(docId, tableIds, userId);
}

/** Announces the writes the quiet burst gathered, after the re-decodes: a listener reads the registry as the write left it. */
function announceWrites() {
  const waiting = [...written.values()];
  written.clear();
  for (const { docId, userId, tableIds } of waiting) announceTablesWritten({ docId, tableIds, userId });
}

/** Re-decodes what the quiet burst touched, and re-reads a decoded table whose member left the pack. */
async function settle() {
  timer = null;
  const pack = rulesPack();
  if (!pack) {
    dropAll();
    announceWrites();
    return;
  }
  const jobs = new Map([...dirty].map(([docId, ids]) => [docId, new Set(ids)]));
  dirty.clear();
  if (verify) {
    verify = false;
    for (const [docId, entry] of decoded) {
      for (const [tableId, ids] of entry.members) {
        if (ids.every((id) => pack.index.has(id))) continue;
        if (!jobs.has(docId)) jobs.set(docId, new Set());
        jobs.get(docId).add(tableId);
      }
    }
  }
  const reads = [...jobs].map(([docId, ids]) =>
    run(docId, [...ids].map((tableId) => `${docId}.${tableId}`)).catch((error) => console.error(`${MODULE_ID} | re-reading "${docId}" failed`, error)),
  );
  await Promise.all(reads);
  announceWrites();
}

/** Starts (or restarts) the debounce. */
const later = () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    void settle();
  }, DEBOUNCE_MS);
};

/**
 * Reads again the tables another was put in place of, or taken out of, and announces them where the change was `saved`.
 * @param {string[]} keys
 * @param {boolean} saved false for a table put in for one press
 */
async function rereadSwapped(keys, saved) {
  for (const key of new Set(keys.flatMap((held) => parseTableId(held)?.key ?? []))) {
    const [docId, tableId] = [codecDocId(key), codecTableId(key)];
    if (isDecoded(docId, tableId)) await run(docId, [key]);
    if (saved) noteWrite(docId, [tableId], null);
  }
}

/**
 * A table put in place of a rules table changed or was deleted.
 * @param {string} uuid
 */
function notedSwap(uuid) {
  const keys = keysSwappedTo(uuid);
  if (keys.length) rereadSwapped(keys, true).catch(console.error);
}

/**
 * A table or result document of the pack changed. The write is announced for
 * every table, decoded here or not, and its table is re-decoded if this client
 * decoded it. The user is the hook's last argument.
 */
function noted(doc, ...args) {
  const table = /** @type {{uuid: string, pack: string | null, flags?: unknown} | null} */ (doc?.documentName === "TableResult" ? doc.parent : doc);
  if (table) notedSwap(table.uuid);
  if (table?.pack !== RULES_PACK_ID) return;
  const id = stampedTableId(table);
  const parsed = id ? parseTableId(id) : null;
  if (!parsed) return;
  const userId = typeof args.at(-1) === "string" ? args.at(-1) : null;
  noteWrite(parsed.docId, [parsed.tableId], userId);
  if (!decoded.get(parsed.docId)?.members.has(parsed.tableId)) return;
  if (!dirty.has(parsed.docId)) dirty.set(parsed.docId, new Set());
  dirty.get(parsed.docId).add(parsed.tableId);
  later();
}

/** Registers the hooks that keep the decoded tables current on every client. Call once at `init`. */
export function installSourceHooks() {
  startTableSwaps(rereadSwapped);
  for (const name of ["createRollTable", "updateRollTable", "deleteRollTable", "createTableResult", "updateTableResult", "deleteTableResult"]) {
    Hooks.on(name, noted);
  }
  // Core fires no document hook on a client that never held a deleted document; this hook fires for every change to the pack.
  Hooks.on("updateCompendium", (pack) => {
    if (pack?.collection !== RULES_PACK_ID) return;
    verify = true;
    later();
  });
  // A deleted pack fires no hook of its own; the sidebar's redraw on the deletion is the nearest sign, and any later read finds the pack gone as well.
  Hooks.on("renderCompendiumDirectory", () => {
    if (decoded.size && !rulesPack()) dropAll();
  });
}

/* ------------------------- telling a Judge what read blank ------------------------- */

/** Table names already told this session, and the notices waiting for `ready`. */
const told = new Set();
const queued = [];

/** Posts the queued tables as one notice, GM seats only, formatted now: at `init` the translations are not loaded yet. */
function flushNotices() {
  const waiting = queued.splice(0);
  if (!game.user?.isGM) return;
  if (!waiting.length) return;
  notifyFault("warn", game.i18n.format("ACKS-LOCATION.tables.columnUnread", { tables: waiting.map(({ table, columns }) => `${table} (${columns})`).join("; ") }));
}

/**
 * Says once per table per session, on a GM seat, that a column the module reads
 * came back blank. Before `ready` the notice waits for it.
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
