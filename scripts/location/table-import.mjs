/* global game, CONST, RollTable, Folder, ui */
/**
 * The write half of the `ruledata-import` provider (v2): an imported table
 * that has a codec is written as a RollTable of the world's rules compendium
 * (`rulesPack`), its only copy.
 *
 * Folders inside the compendium: the document, then (only where the table has
 * sub-tables) the table. Each table document is created under `tableDocId` of
 * its stamp (`table.<docId>.<tableId>[.<subKey>]`, written through
 * `sourceStamp` with its book id (none where its page names several books), its page and the `sum` of its column set), so a
 * reader finds it by id and a result's link to a sub-table is that sub-table's
 * Compendium uuid; each result is stamped `{part, sum}`. A page is the table's
 * (`cites[tableId]`) unless the document's `subCites[tableId][key]` gives a
 * sub-table its own, or, in a table with no sub-table of that key, the row
 * whose part is the key (its stamp then carries `cite`, and `book` where the
 * book differs from the table's). A stamp is replaced whole where it changes,
 * so a key it no longer carries is gone. A re-import rewrites
 * what the Judge has not edited, holds what it has (`planRows`, `planColumns`)
 * and reports the held edits; a `take` decision overwrites them, which
 * `restoreTable` asks for one table. A table that
 * owes a source's book is left whole (`stands`). `removePageReads` deletes the
 * page-read documents an earlier release wrote. The switches
 * (`rolled`, `validate`), the table's name and its sheet
 * (`flags.core.sheetClass`, `AcksRuleTableSheet`) are written when a table is
 * made and never after: they are the Judge's. The compendium must be unlocked
 * and owned by the writing seat; otherwise nothing is written and the Judge is
 * told to unlock it. `setTable` is the Judge's own write of one table (no book, no
 * page, rows without a `sum`), the one way a figure a Judge types is stored.
 * A blank it writes (`data` null, or `addEntry`'s new row) keeps its `sum`, so
 * it is nobody's edit until a Judge fills it.
 */
import { MODULE_ID, IMPORT_WRITE, RULE_TABLE_SHEET } from "./constants.mjs";
import { ensureFolderIn, ensureRulesPack } from "../lib/library-target.mjs";
import { loadIds, rulesPack, shelfIndex } from "../lib/library.mjs";
import { STAMP_KEYS, folderStamp, sourceStamp } from "../lib/source-stamp.mjs";
import {
  codecFor, columnsDigest, columnsOf, columnsOfCodec, decodeTable, handStamped, isRawTable, noteStanding, noteUnwritten, parseTableId, planColumns, planHandRows, planHead, planRows, rowOf, rowSourcesMoved, sameColumn, sourcesOf, stampedTableId, stampedUpdate, tableDocId, tableStampId, toDocsOf, unfitRows,
} from "../lib/table-codecs.mjs";
import { ensure, getLayer, PRIORITY } from "../lib/tables.mjs";
import { replaced } from "../lib/util.mjs";
import { BOOK_ART_DOC } from "../lib/book-art.mjs";
import { sameValue } from "../lib/held-edits.mjs";
import { bookOfCite, booksOfCite, joinCites } from "../lib/cites.mjs";
import { asAdded, dieOf, grownRows, partOf, tailListOf } from "../lib/table-shapes.mjs";
import { tableLabel } from "./table-list.mjs";
import { announceWrite, idsHeld, membersOf, redecode, tableIdsHeld } from "./table-source.mjs";
import { notifyFault } from "../lib/notify.mjs";

/** @typedef {import("../lib/table-codecs.mjs").TableCodec} TableCodec */
/** @typedef {import("../lib/table-codecs.mjs").Column} Column */
/** @typedef {import("../lib/table-codecs.mjs").ResultData} ResultData */
/** @typedef {import("../lib/table-codecs.mjs").CodecDoc} CodecDoc */
/** @typedef {import("./table-source.mjs").PackTable} PackTable */
/** @typedef {import("./table-source.mjs").TableData} TableData */
/** @typedef {import("../lib/library.mjs").LibraryPack & {getUuid: (id: string) => string}} WritePack */
/** @typedef {{id: string, cites?: Record<string, string>, subCites?: Record<string, Record<string, string>>, source?: {pages?: string}}} RulesDoc */
/** @typedef {{tableId: string, table: object | null, codec: TableCodec}} TableEntry */
/** @typedef {{decision: unknown, claims: Map<string, Promise<unknown>>, pack: WritePack, byHand?: boolean, grown?: {before: object} | null, hold?: boolean}} WriteOptions */

/** The kind a table document's stamp names. */
const TABLE_KIND = "kind.tableExtraction";

/**
 * Splits a ruledata document into the tables that have a codec and the rest.
 * @param {{id: string, tables?: object}} doc
 * @returns {{codec: {tableId: string, table: object, codec: object}[], rest: object}} `rest` is the document without the codec tables (and without their cites and sub cites)
 */
export function splitCodecTables(doc) {
  const codec = [];
  const tables = {};
  for (const [tableId, table] of Object.entries(doc?.tables ?? {})) {
    const found = codecFor(`${doc.id}.${tableId}`);
    if (found) codec.push({ tableId, table, codec: found });
    else tables[tableId] = table;
  }
  if (!codec.length) return { codec, rest: doc };
  const kept = (map) => Object.fromEntries(Object.entries(map).filter(([k]) => k in tables));
  return { codec, rest: { ...doc, tables, ...(doc.cites ? { cites: kept(doc.cites) } : {}), ...(doc.subCites ? { subCites: kept(doc.subCites) } : {}) } };
}

/**
 * Whether the rules compendium is this seat's to write once unlocked: a GM, and
 * where the pack exists its OWNER (a pack not yet made is the GM's to make).
 */
export const mayOwnTables = () => {
  const user = game.user;
  if (!user?.isGM) return false;
  const pack = rulesPack();
  return !pack || pack.getUserLevel?.(user) === CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
};

/** Whether this seat may write the rules compendium now: `mayOwnTables` with the pack unlocked. */
export const mayWriteTables = () => mayOwnTables() && !rulesPack()?.locked;

/** @type {Set<string>} The tables (`<docId>.<tableId>`) whose next import writes over the Judge's changes. */
const restoring = new Set();

/** Whether every table an import reads is written over the Judge's changes. */
let restoringAll = false;

/** @type {(key: string) => boolean} */
const restores = (key) => restoringAll || restoring.has(key);

/**
 * Has every import that follows write what it reads over the Judge's changes, unasked, until it is turned off.
 * @param {boolean} on
 */
export const restoreAllTables = (on) => {
  restoringAll = on;
};

/**
 * The test of whether an import read an entry of the document, over the layer as it stands now. An importer hands back
 * a table it did not read as the layer holds it: that one is the Judge's own, and taking it would stamp their figures as the book's.
 * @param {string} docId
 * @returns {(entry: {tableId: string, table: unknown}) => boolean}
 */
function readsOf(docId) {
  const carried = getLayer(docId, PRIORITY.WORLD)?.tables;
  return ({ tableId, table }) => carried?.[tableId] !== table;
}

/** @typedef {{doc: RulesDoc, entry: TableEntry, edits: import("../lib/table-codecs.mjs").HeldEdit[]}} HeldTable a table as an import read it, and the Judge's changes it left standing */

/** @type {Map<string, HeldTable>} The tables whose changes the Judge has not been asked about, by `<docId>.<tableId>`. */
const unasked = new Map();

/**
 * Records what an import held of a table it `read`, in place of what an earlier one did. A caller that decides or collects
 * the changes itself, and a restore of one table, leave nothing to ask.
 * @param {HeldTable} table
 * @param {boolean} read
 * @param {{decision: unknown, edits: object[] | null}} caller
 */
function noteHeld(table, read, { decision, edits }) {
  if (!read) return;
  const key = `${table.doc.id}.${table.entry.tableId}`;
  if (decision === null && !edits && table.edits.length && !restoring.size) unasked.set(key, table);
  else unasked.delete(key);
}

/**
 * The tables an import left as the Judge changed them, since the last call; the record is emptied.
 * @returns {HeldTable[]}
 */
export function takeHeldTables() {
  const tables = [...unasked.values()];
  unasked.clear();
  return tables;
}

/**
 * Writes the import's values over the changes of `tables` that `take` names, by `editKey`. Every other change stays.
 * @param {HeldTable[]} tables as `takeHeldTables` answered
 * @param {Set<string>} take
 * @returns {Promise<string[]>} the ids of the documents written
 */
export async function takeHeldEdits(tables, take) {
  /** @type {Set<string>} */
  const wrote = new Set();
  for (const { doc, entry, edits } of tables) {
    if (edits.every((edit) => !take.has(edit.key))) continue;
    const report = await writeCodecTables(doc, [entry], { decision: { take } });
    if (report.wrote.length) wrote.add(doc.id);
  }
  return [...wrote];
}

/**
 * What stands for the importer now: its stand-in, whose `load` starts it, or once loaded its own api, which has none.
 * @returns {{load?: () => Promise<unknown>, cookbookImportBookArt?: (options: {books: string[]}) => Promise<unknown>, cookbookImportTables?: (docIds: string[], options: {phase: string}) => Promise<unknown>} | undefined}
 */
const importerNow = () => /** @type {{acksExtras?: {importer?: ReturnType<typeof importerNow>}}} */ (/** @type {unknown} */ (globalThis)).acksExtras?.importer;

/**
 * Reads one table's book again and writes its values over the Judge's changes; the document's other tables keep theirs.
 * Nothing is written where the book is not connected. A row the Judge added without a key of the book's stays.
 * @param {string} docId
 * @param {string} tableId
 * @returns {Promise<"restored" | "rowsKept" | "unread" | null>} null where the import refused to run, which it says itself
 */
export async function restoreTable(docId, tableId) {
  const key = `${docId}.${tableId}`;
  // The importer names a table's sources as it loads, so it is loaded before they are asked for.
  await importerNow()?.load?.();
  const docIds = [...new Set([docId, ...sourcesOf(docId, tableId).map((source) => source.docId)])];
  const importer = importerNow();
  // Each table of the art document is one book's pictures, which an importer of their own reads.
  const read = () => (docId === BOOK_ART_DOC ? importer?.cookbookImportBookArt?.({ books: [tableId] }) : importer?.cookbookImportTables?.(docIds, { phase: "read" }));
  restoring.add(key);
  try {
    if (!(await read())) return null;
  } finally {
    restoring.delete(key);
  }
  await ensure(docId, [tableId]);
  const mark = getLayer(docId, PRIORITY.WORLD)?.edited?.[tableId];
  if (!mark) return "restored";
  return mark.columns || mark.parts.length ? "unread" : "rowsKept";
}

/** How many new tables, sub-tables counted, are saved in one write; a table and its sub-tables are never parted. */
const TABLE_CHUNK = 50;

/**
 * Creates tables under the ids their data states, which the results of an index link to.
 * @param {{collection: string}} pack
 * @param {object[]} creates
 * @returns {Promise<{id: string}[]>}
 */
const createTables = (pack, creates) => RollTable.createDocuments(creates, { pack: pack.collection, keepId: true, [IMPORT_WRITE]: true });

/**
 * Writes the codec tables of one ruledata document into the rules compendium.
 * A seat or pack that may not write it refuses every table (`refused`) with a
 * notice, never a fallback copy.
 *
 * @param {object} doc the ruledata document (`{id, source, cites, subCites, tables}`)
 * @param {{tableId: string, table: object, codec: object}[]} entries `splitCodecTables(doc).codec`
 * @param {object} [options]
 * @param {unknown} [options.decision] the caller's word on held edits, as `decides` takes it
 * @param {object[]|null} [options.edits] receives each held edit, as a repair tally's `edits` does
 * @returns {Promise<{wrote: string[], unchanged: string[], held: object[], refused: string[]}>} table ids by outcome; `refused` also names a table left standing (`stands`)
 */
export async function writeCodecTables(doc, entries, { decision = null, edits = null } = {}) {
  if (!game.user?.isGM) throw new Error(`${MODULE_ID}: only a GM may write the rules tables, so ${doc.id} cannot be imported from here`);
  const report = { wrote: [], unchanged: [], held: [], refused: [] };
  const reads = readsOf(doc.id);
  const pack = await ensureRulesPack();
  if (!pack || !mayWriteTables()) {
    notifyFault("error", game.i18n.format(pack?.locked ? "ACKS-LOCATION.tables.packLocked" : "ACKS-LOCATION.tables.packMissing", { doc: doc.id }));
    report.refused.push(...entries.map((e) => e.tableId));
    return report;
  }
  // A stamp is on an index row only once the pack's index is read, and a table made before that would lack its own.
  if (!pack.indexed) await shelfIndex(pack);
  /** @type {Map<string, Promise<unknown>>} */
  const claims = new Map();
  /** @type {{entry: TableEntry, read: boolean, creates: {_id: string}[]}[]} New tables not saved yet. */
  let waiting = [];
  const settle = async (/** @type {TableEntry} */ entry, /** @type {boolean} */ read, /** @type {() => ReturnType<typeof writeOne>} */ write) => {
    try {
      const out = await write();
      if (out.creates) {
        waiting.push({ entry, read, creates: out.creates });
        return;
      }
      noteHeld({ doc, entry, edits: out.held }, read, { decision, edits });
      const outcome = out.changed ? "wrote" : "unchanged";
      report[out.standing ? "refused" : outcome].push(entry.tableId);
      report.held.push(...out.held);
    } catch (error) {
      console.error(`${MODULE_ID} | writing ${doc.id}.${entry.tableId} failed`, error);
      notifyFault("error", game.i18n.format("ACKS-LOCATION.tables.writeFailed", { table: `${doc.id}.${entry.tableId}`, reason: error?.message ?? String(error) }));
      report.refused.push(entry.tableId);
      noteUnwritten(`${doc.id}.${entry.tableId}`);
    }
  };
  // Saves the new tables in one write, each with its sub-tables; where that is refused, table by table, so one bad table loses no other.
  const saveWaiting = async () => {
    const rows = waiting;
    waiting = [];
    /** @type {Set<string> | null} */
    let ids = null;
    if (rows.length > 1) {
      try {
        const made = await createTables(pack, rows.flatMap(({ creates }) => creates));
        ids = new Set(made.map(({ id }) => id));
      } catch (error) {
        console.warn(`${MODULE_ID} | saving ${rows.length} tables of ${doc.id} at once failed, saving each alone`, error);
      }
    }
    for (const { entry, read, creates } of rows) {
      await settle(entry, read, async () => {
        const count = ids ? creates.filter(({ _id }) => ids.has(_id)).length : (await createTables(pack, creates)).length;
        if (count !== creates.length) throw new Error(`${count} of ${creates.length} table(s) of ${doc.id}.${entry.tableId} were created`);
        return { changed: true, held: [] };
      });
    }
  };
  for (const entry of entries) {
    const read = reads(entry);
    await settle(entry, read, () => writeOne(doc, entry, { decision: read && restores(`${doc.id}.${entry.tableId}`) ? "take" : decision, claims, pack, hold: true }));
    if (waiting.reduce((n, { creates }) => n + creates.length, 0) >= TABLE_CHUNK) await saveWaiting();
  }
  await saveWaiting();
  if (edits) edits.push(...report.held);
  await redecode(doc.id);
  // The pack-write signal for the tables this import changed, joined to the burst the document hooks raised.
  announceWrite(doc.id, report.wrote);
  return report;
}

/**
 * Writes one table as the Judge's own: `data` replaces what the
 * compendium holds, a new table carries no book or page, and rows are planned
 * by `planHandRows`. Never through `importDoc`, whose `sum` would read as imported.
 * @param {string} docId
 * @param {string} tableId
 * @param {object | null} data the table JSON; null writes a blank table
 * @param {{before: unknown} | null} [grown] the table `data` is one entry larger than: only what it adds is written
 * @returns {Promise<boolean>} whether anything was written
 */
export async function setTable(docId, tableId, data, grown = null) {
  const codec = codecFor(`${docId}.${tableId}`);
  if (!codec) throw new Error(`${MODULE_ID}: ${docId}.${tableId} has no table codec, so it cannot be written by hand`);
  if (!mayWriteTables()) throw new Error(`${MODULE_ID}: only a GM who owns the unlocked rules compendium may write ${docId}.${tableId}`);
  const pack = await ensureRulesPack();
  if (!pack) throw new Error(`${MODULE_ID}: the rules compendium could not be opened for ${docId}.${tableId}`);
  if (!pack.indexed) await shelfIndex(pack);
  const out = await writeOne({ id: docId }, { tableId, table: data, codec }, { decision: null, claims: new Map(), pack, byHand: true, grown });
  await redecode(docId);
  if (out.changed) announceWrite(docId, [tableId]);
  return out.changed;
}

/**
 * A table as the compendium's documents hold it now, or null where it has none.
 * @param {string} docId
 * @param {string} tableId
 * @returns {Promise<unknown>}
 */
export async function readTable(docId, tableId) {
  const pack = rulesPack();
  if (!pack) return null;
  const members = await membersOf(pack, `${docId}.${tableId}`);
  if (!members.length) return null;
  return decodeTable(`${docId}.${tableId}`, members.map((m) => ({ subKey: m.subKey, doc: m.doc.toObject() })))?.table ?? null;
}

/**
 * Adds one blank entry to a table, or to the sub-table `sub` names.
 * @param {string} docId
 * @param {string} tableId
 * @param {{key?: string, sub?: string | null}} [where]
 * @returns {Promise<boolean>} false where the table takes no entry under that key
 */
export async function addEntry(docId, tableId, { key = "", sub = null } = {}) {
  const codec = codecFor(`${docId}.${tableId}`);
  if (!codec?.grow) return false;
  const before = await readTable(docId, tableId);
  const table = codec.grow(before, key, sub);
  return table === null ? false : setTable(docId, tableId, /** @type {object} */ (table), { before });
}

/**
 * The identity keys a table or row stamp must state: a hand write names no book or page, and a page that names several books has no one book to state, which its stamp does not require.
 * @param {boolean} byHand
 * @param {string | undefined} cite
 * @returns {string[] | undefined} undefined where every identity key is required
 */
function statedKeys(byHand, cite) {
  if (byHand) return STAMP_KEYS.identity.filter((name) => name !== "book" && name !== "cite");
  return booksOfCite(cite).length > 1 ? STAMP_KEYS.identity.filter((name) => name !== "book") : undefined;
}

/** Whether a stored table's row of the same part as `r` leads to a document. */
const partLink = (stored, r) => Boolean(stored?.results.find((held) => partOf(held) === partOf(r))?.documentUuid);

/**
 * Whether the stored table stands over the incoming one: the stored stamp names the book of a source that is owed. A raw source is owed where this session read its document and did not get it. Any source is owed where the stored cite holds a page the incoming one lacks and no cite for that source names the book.
 * @param {{id: string, cites?: Record<string, string>}} doc the incoming document; a source in another document is cited from the world layer
 * @param {string} tableId
 * @param {string | undefined} was the stored table's cite
 * @param {string | undefined} cite the incoming table's cite
 * @returns {boolean}
 */
function stands(doc, tableId, was, cite) {
  if (!was) return false;
  const lacks = joinCites([cite, was]) !== joinCites([cite]);
  const named = booksOfCite(was);
  return sourcesOf(doc.id, tableId).some((source) => {
    if (!named.includes(source.book)) return false;
    // Raw tables reach the layer from page reads alone, so a document holding some and not this one was read without it.
    const held = getLayer(source.docId, PRIORITY.WORLD)?.tables ?? {};
    if (isRawTable(source.docId, source.tableId) && !(source.tableId in held) && Object.keys(held).some((id) => isRawTable(source.docId, id))) return true;
    if (!lacks) return false;
    const cites = source.docId === doc.id ? doc.cites : getLayer(source.docId, PRIORITY.WORLD)?.cites;
    return !booksOfCite(cites?.[source.tableId]).includes(source.book);
  });
}

/**
 * Writes into one stored table the results its grown form holds and it did not, and its die where the Judge left it. No stored row is rewritten.
 * @param {{key: string, live: PackTable, stored: TableData, old: CodecDoc["data"] | undefined, data: CodecDoc["data"], columns: Column[], listed: boolean, check: (results: ResultData[], columns: Column[]) => void}} grow
 * @returns {Promise<boolean>} whether anything was written
 */
async function addGrown({ key, live, stored, old, data, columns, listed, check }) {
  const added = grownRows({ stored: stored.results, before: old?.results ?? [], after: data.results ?? [], columns, listed });
  if (!added) throw new Error(`${key} already holds that entry`);
  if (!added.rows.length) return false;
  check(added.rows, columns.filter((c) => columnsOf(stored).some((o) => sameColumn(o, c))));
  // The die follows the table unless the Judge set their own.
  const formula = added.top ? dieOf(added.top) : data["formula"];
  if (stored.formula === old?.["formula"] && stored.formula !== formula) await live.update({ formula }, { [IMPORT_WRITE]: true });
  await live.createEmbeddedDocuments("TableResult", added.rows, { [IMPORT_WRITE]: true });
  return true;
}

/**
 * One codec table: create what is missing, rewrite what the Judge has not edited, hold what it has. With `byHand` the table is the Judge's own write instead: it names no book or page, a row it creates carries no `sum` (a blank's keeps it), a row it updates keeps its stored stamp, and the table's stamp, columns, name and words are left as they stand. With `grown` it only adds: no stored row or table is rewritten or removed. With `hold` a table the pack holds nothing of is not saved: its `creates` are returned for the caller to save.
 * @param {RulesDoc} doc
 * @param {TableEntry} entry
 * @param {WriteOptions} options
 * @returns {Promise<{changed: boolean, held: object[], creates?: {_id: string}[], standing?: boolean}>}
 */
async function writeOne(doc, { tableId, table, codec }, { decision, claims, pack, byHand = false, grown = null, hold = false }) {
  const key = `${doc.id}.${tableId}`;
  const members = await membersOf(pack, key);
  const existing = members.map((m) => ({ parsed: { subKey: m.subKey }, data: m.doc.toObject(), live: m.doc }));
  const bySub = new Map(existing.map((t) => [t.parsed.subKey ?? null, t.data]));
  const liveBySub = new Map(existing.map((t) => [t.parsed.subKey ?? null, t.live]));
  // A table the pack holds keeps its id; a new one is made under the id its stamp derives, which a re-import after a removal derives again.
  const idFor = (subKey) => bySub.get(subKey ?? null)?._id ?? tableDocId(tableStampId(doc.id, tableId, subKey ?? null));
  const uuidFor = (subKey) => pack.getUuid(idFor(subKey));
  // A row that leads to another table of the document names it by the id its stamp derives, whether or not it is imported yet.
  const leadFor = (other, subKey) => pack.getUuid(tableDocId(tableStampId(doc.id, other, subKey)));
  /** @type {string | undefined} */
  const cite = byHand ? undefined : (doc.cites?.[tableId] ?? doc.source?.pages);
  const incoming = /** @type {{id: string, cites?: Record<string, string>}} */ (doc);
  const finished = /** @type {string} */ (tableId);
  const main = /** @type {{name: string, flags?: Record<string, {cookbook?: {cite?: string}} | undefined>} | undefined} */ (/** @type {unknown} */ (bySub.get(null)));
  if (main && !byHand && stands(incoming, finished, main.flags?.[MODULE_ID]?.cookbook?.cite, cite)) {
    noteStanding(main.name);
    return { changed: false, held: [], standing: true };
  }
  // The stamp's book is a registry id, never the document's source label; a cite naming several books, or none, leaves it out.
  const book = bookOfCite(cite) ?? undefined;
  // A document without `subCites` comes from a writer that read no list's pages (a re-read of the document's other tables):
  // each part keeps the page its stamp carries where that differs from the table's, so two writers never stamp a part in turn.
  const keptSubCites = () => {
    const mainCite = bySub.get(null)?.flags?.[MODULE_ID]?.cookbook?.cite;
    const out = {};
    for (const t of existing) {
      if (t.parsed.subKey) {
        const own = t.data.flags?.[MODULE_ID]?.cookbook?.cite;
        if (own != null && own !== mainCite) out[t.parsed.subKey] = own;
      } else {
        for (const r of t.data.results) {
          const rs = r.flags?.[MODULE_ID]?.cookbook;
          if (rs?.cite != null) out[String(rs.part)] = rs.cite;
        }
      }
    }
    return out;
  };
  const subCitesOf = () => (doc.subCites ? (doc.subCites[tableId] ?? {}) : keptSubCites());
  const subCites = byHand ? {} : subCitesOf();
  // A sub-table is stamped with its own page where the document gives one, else its list's (a tail's), else the table's.
  const sourceOf = (subKey) => {
    const list = tailListOf(subKey);
    const own = subKey ? (subCites[subKey] ?? (list ? subCites[list] : undefined) ?? cite) : cite;
    return { cite: own, book: own === cite ? book : (bookOfCite(own) ?? undefined) };
  };
  const made = toDocsOf(codec, table, { idFor, uuidFor, leadFor });
  const codecColumns = columnsOfCodec(codec, table);
  // A key of `subCites` that names no sub-table is a row of the main table: its stamp carries the page where it differs from the table's.
  const subKeys = new Set(made.map((b) => b.subKey).filter(Boolean));
  const rowCites = new Map(Object.entries(subCites).filter(([key]) => !subKeys.has(key)));
  const withRowSource = (result) => {
    const own = rowCites.get(String(result.flags?.[MODULE_ID]?.cookbook?.part));
    if (own === undefined) return result;
    const ownBook = bookOfCite(own);
    const stamp = { ...result.flags[MODULE_ID].cookbook, ...(own !== cite ? { cite: own } : {}), ...(ownBook && ownBook !== book ? { book: ownBook } : {}) };
    return { ...result, flags: { ...result.flags, [MODULE_ID]: { ...result.flags[MODULE_ID], cookbook: stamp } } };
  };
  const built = rowCites.size ? made.map((b) => (b.subKey ? b : { ...b, data: { ...b.data, results: b.data.results.map(withRowSource) } })) : made;

  for (const { subKey, data } of built) {
    if (!String(data.formula ?? "").trim()) throw new Error(`${key}${subKey ? `.${subKey}` : ""} has no formula`);
  }
  // A codec whose values do not fit its own columns is a bug to be seen, never a table written with validation on and rows it would refuse.
  // Only the columns this write will write are checked: a key whose own column the Judge changed is carried as it stands.
  const misfit = (subKey, data, columns) => {
    const bad = unfitRows(columns, data.results);
    if (bad.length) throw new Error(`${bad.length} value(s) of ${key}${subKey ? `.${subKey}` : ""} do not fit its columns`);
  };

  // A stamped sub-table the codec no longer builds (a tail a re-import no longer needs) is an orphan: it is removed, and while one stands nothing is carried.
  const builtKeys = new Set(built.map((b) => b.subKey ?? null));
  const gone = grown ? [] : existing.filter((t) => !builtKeys.has(t.parsed.subKey ?? null));
  // A sub-table the Judge filled in outlives an import that no longer builds it, with the row that links it; a tail's row is replaced instead.
  // `edited.parts` names the sub-tables holding a row no write left as it is.
  const touched = new Set(byHand || !gone.length ? [] : decodeTable(key, existing.map((t) => ({ subKey: t.parsed.subKey, doc: t.data })))?.edited?.parts);
  const filled = gone.filter((t) => tailListOf(t.parsed.subKey) === null && touched.has(t.parsed.subKey));
  const orphans = gone.filter((t) => !filled.includes(t));
  const keptLinks = new Set(filled.map((t) => t.live.uuid));
  const before = grown ? new Map(toDocsOf(codec, grown.before, { idFor, uuidFor, leadFor }).map((b) => [b.subKey ?? null, b.data])) : null;
  // Nothing differs: the registry's own copy already reads as this table, so a carried table writes nothing.
  // The table JSON holds no die and no words, so those are compared apart, and a decision, which may name either, goes on to the plan.
  const current = !orphans.length && existing.length === built.length && built.every((b) => bySub.has(b.subKey ?? null))
    ? decodeTable(key, existing.map((t) => ({ subKey: t.parsed.subKey, doc: t.data })))
    : null;
  const sameSource = existing.every((t) => {
    const stamp = t.data.flags?.[MODULE_ID]?.cookbook ?? {};
    const want = sourceOf(t.parsed.subKey ?? null);
    return (stamp.cite ?? undefined) === (want.cite ?? undefined) && (stamp.book ?? undefined) === (want.book ?? undefined);
  }) && built.every((b) => !rowSourcesMoved(bySub.get(b.subKey ?? null)?.results, b.data.results));
  const wanted = columnsDigest(codecColumns);
  const sameColumns = existing.every((t) => columnsDigest(columnsOf(t.data)) === wanted);
  const sameHeads = () => built.every(({ subKey, data }) => {
    const stored = bySub.get(subKey ?? null);
    return stored !== undefined && Object.keys(planHead({ stored, data, dieFollows: () => true, uuid: "", name: "", cite: "", decision: "take" }).patch).length === 0;
  });
  // A row made before its table was linked is linked by the next import.
  const linked = () => built.every((b) => b.data.results.every((r) => !r.documentUuid || partLink(bySub.get(b.subKey ?? null), r)));
  if (!grown && decision === null && current && (byHand || (sameSource && sameColumns && sameHeads() && linked())) && sameValue(current.table, table)) return { changed: false, held: [] };

  const held = [];
  let changed = false;
  let folderId = null;
  const folder = async () => {
    const hasSubs = built.some((b) => b.subKey);

    folderId ??= (await ensureFolderIn(pack, "RollTable", [tableLabel(doc.id), ...(hasSubs ? [tableLabel(tableId)] : [])], { claims }))?.id ?? null;
    return folderId;
  };
  // A page that names several books has no one book to state, and its stamp does not require one; a page that names none still reports the missing book.
  const stampFor = (subKey, sum) => {
    const src = sourceOf(subKey);
    return sourceStamp({ id: tableStampId(doc.id, tableId, subKey), book: src.book, kind: TABLE_KIND, cite: src.cite, sum }, { require: statedKeys(byHand, src.cite) });
  };

  // The die each stored table's own rows give; empty where the Judge changed a row, since a die beside one may follow it.
  const ownDies = () => {
    const now = decodeTable(key, existing.map((t) => ({ subKey: t.parsed.subKey, doc: t.data })));
    return new Map(now && !now.edited ? toDocsOf(codec, /** @type {object} */ (now.table), { idFor, uuidFor, leadFor }).map((b) => [b.subKey ?? null, b.data.formula]) : []);
  };

  const creates = [];
  for (const { subKey, data } of built) {
    const stored = bySub.get(subKey ?? null);
    if (!stored) {
      misfit(subKey, data, codecColumns);
      const blank = table === null || Boolean(grown);
      let results = data.results;
      if (byHand) results = blank ? results.map((r) => asAdded(r)) : handStamped(results);
      creates.push({ ...data, results, _id: idFor(subKey), folder: await folder(), flags: { ...data.flags, core: { ...data.flags?.core, sheetClass: RULE_TABLE_SHEET }, [MODULE_ID]: { ...data.flags[MODULE_ID], cookbook: stampFor(subKey, columnsDigest(codecColumns)) } } });
      continue;
    }
    const live = liveBySub.get(subKey ?? null);
    if (!live) continue;
    if (grown) {
      const listed = codec.grows?.(subKey ?? null)?.keyed === false;
      const check = (/** @type {ResultData[]} */ results, /** @type {Column[]} */ columns) => {
        misfit(subKey, { results }, columns);
      };
      const added = await addGrown({ key, live, stored, old: before?.get(subKey ?? null), data, columns: codecColumns, listed, check });
      changed ||= added;
      continue;
    }
    const stamp = stored.flags?.[MODULE_ID]?.cookbook ?? {};
    const src = sourceOf(subKey);
    const cols = byHand ? { write: false, held: null } : planColumns({ stored: columnsOf(stored), sum: stamp.sum, columns: codecColumns, uuid: live.uuid, name: stored.name, cite: src.cite ?? "", decision });
    const own = cols.write ? codecColumns : columnsOf(stored);
    misfit(subKey, data, codecColumns.filter((c) => own.some((o) => sameColumn(o, c))));
    const rows = byHand ? planHandRows({ stored: stored.results, desired: data.results, columns: codecColumns }) : planRows({ stored: stored.results, desired: data.results, columns: codecColumns, own, later: codec.later, was: cols.write ? columnsOf(stored) : null, uuid: live.uuid, name: stored.name, cite: src.cite ?? "", decision });
    if (keptLinks.size) rows.remove = rows.remove.filter((id) => !keptLinks.has(stored.results.find((r) => r._id === id)?.documentUuid));
    held.push(...rows.held, ...(cols.held ? [cols.held] : []));
    const options = { [IMPORT_WRITE]: true };
    const head = byHand
      ? { patch: stored.formula === data.formula ? {} : { formula: data.formula }, held: [] }
      : planHead({ stored, data, dieFollows: () => !codec.statesDie && ownDies().get(subKey ?? null) === stored.formula, uuid: live.uuid, name: stored.name, cite: src.cite ?? "", decision });
    held.push(...head.held);
    const { patch } = head;
    const citeMoved = !byHand && ((stamp.cite ?? undefined) !== (src.cite ?? undefined) || (stamp.book ?? undefined) !== (src.book ?? undefined));
    if (Object.keys(patch).length || cols.write || citeMoved) {
      const sum = cols.write ? columnsDigest(codecColumns) : (stamp.sum ?? columnsDigest(codecColumns));
      const flags = { [MODULE_ID]: { ...(cols.write ? { columns: structuredClone(codecColumns) } : {}), cookbook: replaced(stampFor(subKey, sum)) } };
      await live.update({ ...patch, flags }, options);
      changed = true;
    }
    if (rows.remove.length) await live.deleteEmbeddedDocuments("TableResult", rows.remove, options);
    if (rows.update.length) {
      const heldRows = new Map(stored.results.map((r) => [r._id, r]));
      // Where the import replaced the column set, a row loses every key it no longer writes; a hand write drops the codec's keys it no longer gives.
      const strays = (result) => rows.dropped?.[result._id] ?? (cols.write ? Object.keys(rowOf(heldRows.get(result._id))).filter((name) => !(name in rowOf(result))) : []);
      await live.updateEmbeddedDocuments("TableResult", rows.update.map((result) => stampedUpdate(result, strays(result))), options);
    }
    if (rows.create.length) await live.createEmbeddedDocuments("TableResult", rows.create, options);
    if (rows.remove.length || rows.update.length || rows.create.length) changed = true;
  }
  if (orphans.length) {
    await RollTable.deleteDocuments(orphans.map((t) => t.data._id), { pack: pack.collection, [IMPORT_WRITE]: true });
    changed = true;
  }
  if (creates.length) {
    if (hold && !existing.length) return { changed: true, held, creates };
    const made = await createTables(pack, creates);
    if (made.length !== creates.length) throw new Error(`${made.length} of ${creates.length} table(s) of ${key} were created`);
    changed = true;
  }
  return { changed, held };
}

/** @typedef {{cookbook?: {id?: string, kind?: string}}} SweptFlags */
/** @typedef {{id: string, name: string, folder: SweptFolder | null, flags?: Record<string, SweptFlags | undefined>}} SweptFolder a pack folder, as `removePageReads` reads it */
/** @typedef {{id: string, folder: SweptFolder | null, flags?: Record<string, SweptFlags | undefined>}} SweptDoc */
/** @typedef {{indexed: boolean, collection: string, index: Map<string, {_id: string, folder?: string | null}>, folders: Iterable<SweptFolder>}} SweptPack */

/**
 * Deletes from the rules compendium every document an import wrote for a raw
 * table, edited or not: a table extraction's stamp, naming a key of `keys`, on
 * the document id that stamp derives. A folder the import made that this leaves
 * empty goes too. Nothing is deleted where the tables may not be written.
 * @param {ReadonlySet<string>} keys `<docId>.<tableId>` of each raw table
 * @returns {Promise<number>} how many documents were deleted
 */
export async function removePageReads(keys) {
  const pack = /** @type {SweptPack | null} */ (/** @type {unknown} */ (rulesPack()));
  if (!pack || !mayWriteTables()) return 0;
  if (!pack.indexed) await shelfIndex(pack);
  // A raw table has no codec, so `parseTableId` does not know it: its stamp is matched against `keys`, unless a longer codec key claims it.
  // The index row carries the stamp's id and not its kind, which the document itself states.
  const named = [...pack.index.values()].filter((row) => {
    const id = stampedTableId(row);
    if (!id || row._id !== tableDocId(id)) return false;
    const claimed = parseTableId(id)?.key.length ?? 0;
    return [...keys].some((key) => key.length > claimed && `${id}.`.startsWith(`table.${key}.`));
  });
  const loaded = /** @type {SweptDoc[]} */ (await loadIds(pack, named.map((row) => row._id)));
  const docs = loaded.filter((doc) => doc.flags?.[MODULE_ID]?.cookbook?.kind === TABLE_KIND);
  if (!docs.length) return 0;
  /** @type {Set<string>} */
  const held = new Set();
  for (const doc of docs) {
    for (let folder = doc.folder; folder; folder = folder.folder) held.add(folder.id);
  }
  await RollTable.deleteDocuments(docs.map((doc) => doc.id), { pack: pack.collection, [IMPORT_WRITE]: true });
  // A sub-table's folder goes before its document's, which is only then empty.
  for (;;) {
    const empty = [...pack.folders].filter((folder) => {
      const made = /** @type {{id: string}} */ (folderStamp("RollTable", folder.name));
      return held.has(folder.id)
        && folder.flags?.[MODULE_ID]?.cookbook?.id === made.id
        && [...pack.folders].every((other) => other.folder?.id !== folder.id)
        && [...pack.index.values()].every((row) => row.folder !== folder.id);
    });
    if (!empty.length) break;
    await Folder.deleteDocuments(empty.map((folder) => folder.id), { pack: pack.collection });
    for (const folder of empty) held.delete(folder.id);
  }
  return docs.length;
}

/**
 * Deletes every codec table of one ruledata document id from the rules
 * compendium, and the document's folders there.
 * @param {string} docId
 * @returns {Promise<number>} how many tables were deleted
 */
export async function removeCodecTables(docId) {
  const pack = rulesPack();
  if (!pack) return 0;
  const ids = await idsHeld(pack, docId);
  const tableIds = await tableIdsHeld(pack, docId);
  if (ids.length) await RollTable.deleteDocuments(ids, { pack: pack.collection });
  const folder = [...pack.folders].find((f) => f.type === "RollTable" && !f.folder && f.name === tableLabel(docId));
  if (folder && ids.length) {
    await Folder.deleteDocuments([folder.id], { pack: pack.collection, deleteSubfolders: true, deleteContents: false }).catch((error) =>
      console.warn(`${MODULE_ID} | could not remove the ${docId} folder of the rules compendium`, error),
    );
  }
  await redecode(docId);
  // Core fires no delete hook for a table this seat never loaded, so the deleting seat raises the signal itself.
  announceWrite(docId, tableIds);
  return ids.length;
}
