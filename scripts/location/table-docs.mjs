/* global game, CONST, RollTable, JournalEntry, Folder, fromUuid */
/**
 * Imported tables ⇄ Foundry documents.
 *
 * Every imported ruledata table that has no codec can be EXPORTED as a Foundry
 * document (prefilled with the imported default) for audit and tweaking, and
 * such a document can be dropped back to OVERRIDE the table (registry priority
 * 30, above world imports — see `lib/tables.mjs`). It round-trips through a
 * JournalEntry page holding pretty-printed JSON in a code block, on the ACKS
 * library's JournalEntry shelf (`lib/library-target.mjs`); the sidebar is the
 * fallback when no shelf can be opened, and what it holds is retired the first
 * time a shelf opens. A table with a codec is its own RollTable of the rules
 * compendium (`lib/table-codecs.mjs`) and is neither exported nor projected;
 * the pass that exports also deletes what an earlier pass projected as a
 * RollTable, and the folder tree it was filed in. Exports read whatever the
 * WORLD imported from the GM's own books.
 * See docs/location/DECISIONS.md, "Materialized tables live on the library's shelves".
 */
import { MODULE_ID } from "./constants.mjs";
import { findLibraryPack, loadLibrary } from "../lib/library.mjs";
import { ensureLibraryPack } from "../lib/library-target.mjs";
import { humanize } from "../lib/table-shapes.mjs";
import { decodeEntities } from "../lib/secrets.mjs";
import { codecFor } from "../lib/table-codecs.mjs";
import { ensure, getTable } from "../lib/tables.mjs";
import { notifyFault } from "../lib/notify.mjs";

const JOURNAL_NAME = "ACKS Ruledata (Imported)";

/**
 * Stamped on every document materialized here (folders, the journal) so the
 * remove sweep finds them without trusting names; an earlier pass's RollTable folders carry it.
 */
const FLAG_DOCS = "ruledataDocs";
/** An earlier pass's projected RollTable's entry key — its identity across renames and refiling. */
const FLAG_KEY = "tableKey";

const lib = () => globalThis.acksExtras?.lib;

/**
 * The reader-facing name for an entry key. The raw dotted key
 * ("people.classPercentages.level.0") is machine identity and stays in flags
 * and the export-description. A key read this way assumes an undotted table
 * id; entries name themselves from their parts (`partsLabel`), which holds for
 * a dotted one too.
 */
export function entryLabel(key) {
  const [, tableId, ...rest] = String(key).split(".");
  if (!tableId) return humanize(key);
  return partsLabel(tableId, rest.length ? rest.join(".") : null);
}

/** "monsters.hills" + "veryRare" → "Monsters Hills — Very Rare". */
const partsLabel = (tableId, subId) => (subId ? `${humanize(tableId)} — ${humanize(subId)}` : humanize(tableId));

/* ------------------------- entry enumeration ------------------------- */

/**
 * Flatten the registry into browser entries, one per table. An entry is `readOnly` when the importer's page read of a document names it (nothing the
 * engine reads comes from an override of it), and `readBy` then lists the
 * tables the engine reads instead.
 * @returns {{docId,tableId,key,label,absent,readOnly,readBy}[]}
 */
export function listEntries() {
  const t = lib()?.tables;
  if (!t) return [];
  const out = [];
  const seen = new Set();
  for (const { id: docId, priority } of t.docInfo()) {
    if (priority !== t.PRIORITY.WORLD) continue; // enumerate what imports provided
    let doc;
    try {
      doc = t.getDoc(docId);
    } catch {
      continue;
    }
    for (const tableId of Object.keys(doc.tables ?? {})) {
      seen.add(`${docId}.${tableId}`);
      out.push(entryOf(docId, tableId));
    }
  }

  // Every table the engine ASKS for but nothing has supplied, so a world that
  // has never run an importer still has a list to work from. One the rules
  // compendium holds unread is imported, not absent.
  for (const { docId, tableIds } of t.expectedTables?.() ?? []) {
    for (const tableId of tableIds ?? []) {
      if (seen.has(`${docId}.${tableId}`)) continue;
      seen.add(`${docId}.${tableId}`);
      out.push(entryOf(docId, tableId, t.present?.(docId, tableId) ? {} : { absent: true }));
    }
  }

  const pageReads = new Map();
  const readsOf = (docId) => {
    if (!pageReads.has(docId)) pageReads.set(docId, globalThis.acksExtras?.importer?.rawTablesOf?.(docId) ?? {});
    return pageReads.get(docId);
  };
  for (const entry of out) {
    const readBy = readsOf(entry.docId)[entry.tableId];
    entry.readOnly = !entry.absent && Array.isArray(readBy) && readBy.length > 0;
    entry.readBy = entry.readOnly ? [...readBy] : [];
  }

  return out.sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * The reader-facing name of a table id, derived from the id at render
 * ("typeClassic" → "Type Classic"); no printed name is stored.
 * @param {string} tableId
 */
export const tableLabel = (tableId) => humanize(tableId);

/**
 * The browser's groups: one per document, headed by the document's id made
 * readable, with the id kept as the hint. A group lists the tables the engine
 * reads (`entries`) apart from the importer's page reads (`reads`, each
 * `readOnly`), and counts the overridden tables: a table split into columns
 * is one override, whatever its column count.
 *
 * @param {Array<object>} rows `listEntries`' entries, each with `overridden`
 * @returns {Array<{docId: string, label: string, entries: object[], reads: object[], overriddenCount: number}>}
 */
export function groupEntries(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.docId)) groups.set(row.docId, { docId: row.docId, label: humanize(row.docId), entries: [], reads: [], overriddenCount: 0, overriddenTables: new Set() });
    const group = groups.get(row.docId);
    (row.readOnly ? group.reads : group.entries).push(row);
    if (row.overridden) group.overriddenTables.add(row.tableId);
  }
  return [...groups.values()].map(({ overriddenTables, ...group }) => ({ ...group, overriddenCount: overriddenTables.size }));
}

/**
 * Which groups open and where the window scrolls for a focus: the named
 * groups open and the rest collapse, and the first named group the window holds
 * is scrolled to. Without a focus, or when no group answers to one, every group
 * stays open, so a focus never leaves the window showing nothing.
 *
 * @param {Array<{docId: string}>} groups
 * @param {string[]} [focus] document ids, most wanted first
 * @returns {{open: Record<string, boolean>, scrollTo: string|null}}
 */
export function focusPlan(groups, focus) {
  const held = new Set(groups.map((g) => g.docId));
  const named = (Array.isArray(focus) ? focus : []).filter((id) => held.has(id));
  if (!named.length) return { open: Object.fromEntries(groups.map((g) => [g.docId, true])), scrollTo: null };
  return { open: Object.fromEntries(groups.map((g) => [g.docId, named.includes(g.docId)])), scrollTo: named[0] };
}

function entryOf(docId, tableId, { absent = false, label = null } = {}) {
  return {
    docId, tableId, key: `${docId}.${tableId}`, label: label ?? partsLabel(tableId, null),
    /** True when the engine asks for this table and nothing has supplied it. */
    absent,
  };
}

/**
 * The page an entry's table was read from (lib `citeOf`): null for an absent
 * table, or one a Judge's override or a module sample supplies.
 */
export const entryCite = ({ docId, tableId }) => lib()?.tables?.citeOf?.(docId, tableId) ?? null;

/**
 * Current EFFECTIVE data for an entry (override layer included), loaded first; rejects where the table did not load.
 * @param {{docId: string, tableId: string}} entry
 * @returns {Promise<object>}
 */
export async function entryData({ docId, tableId }) {
  await ensure(docId, [tableId]);
  return getTable(docId, tableId);
}

/**
 * An entry's data to show: an empty object where nothing supplied the table, null after a notice where it did not load.
 * @param {{docId: string, tableId: string, absent?: boolean}} entry
 * @returns {Promise<object | null>}
 */
export async function shownData(entry) {
  if (entry.absent) return {};
  try {
    return await entryData(entry);
  } catch (error) {
    notifyFault("error", `${MODULE_ID} | ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/* ------------------------- journal round-trip ------------------------- */

const esc = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

function jsonPageContent(data) {
  return `<pre><code>${esc(JSON.stringify(data, null, 2))}</code></pre>`;
}

/** The JSON a journal page's `<code>` block holds, parsed (entities and tags stripped). */
export function parseJsonContent(html) {
  const m = /<code[^>]*>([\s\S]*?)<\/code>/.exec(String(html));
  const raw = decodeEntities((m ? m[1] : String(html)).replaceAll(/<[^>]+>/g, ""));
  return JSON.parse(raw.trim());
}

/* ------------------------- shelves ------------------------- */

/**
 * One of the library's shelves, opened and loaded, or null when no pack can
 * be opened — a seat that may not create one. The sidebar is the target then.
 * Loaded, because the reads are synchronous over `pack.contents`.
 */
async function openShelf(type) {
  const pack = await ensureLibraryPack(type);
  if (pack) await loadLibrary([type]);
  return pack;
}

/** The create/update/delete options that aim a write at a shelf. */
const packOpts = (pack) => (pack ? { pack: pack.collection } : {});

/** Every JournalEntry a pass may adopt: the shelf's, else the sidebar's. */
const journalDocs = (pack) => [...(pack ? pack.contents : game.journal)];

/**
 * What materialization owns among the given documents: the flagged tables and
 * every table filed in the flagged folder tree, the tree itself, and the
 * flagged journal. Identity is the flag, never the name.
 */
function materializedIn({ tables, folders, journals }) {
  const folderIds = new Set(
    folders.filter((f) => f.type === "RollTable" && f.getFlag(MODULE_ID, FLAG_DOCS)).map((f) => f.id),
  );
  for (const f of folders) {
    if (f.type === "RollTable" && f.folder && folderIds.has(f.folder.id)) folderIds.add(f.id);
  }
  return {
    tables: tables.filter((t) => t.getFlag(MODULE_ID, FLAG_KEY) || (t.folder && folderIds.has(t.folder.id))),
    folders: folders.filter((f) => folderIds.has(f.id)),
    journals: journals.filter((j) => j.getFlag(MODULE_ID, FLAG_DOCS)),
  };
}

/** Materialized documents the SIDEBAR holds — what the fallback wrote when no shelf could be opened. */
const sidebarMaterialized = () =>
  materializedIn({ tables: [...game.tables], folders: [...game.folders], journals: [...game.journal] });

/** Materialized documents on the shelves, read without opening them. */
function shelfMaterialized() {
  const tables = findLibraryPack("RollTable");
  const journals = findLibraryPack("JournalEntry");
  return materializedIn({
    tables: [...(tables?.contents ?? [])],
    folders: [...(tables?.folders ?? [])],
    journals: [...(journals?.contents ?? [])],
  });
}

/** The JournalEntry shelf, with the sidebar's ruledata journal retired the moment it is open. */
async function openJournalShelf() {
  const pack = await openShelf("JournalEntry");
  if (!pack) return null;
  for (const journal of sidebarMaterialized().journals) await journal.delete();
  return pack;
}

/* ------------------------- export ------------------------- */

/** The ruledata journal on the shelf (else in the sidebar), or null. */
const findJournal = (pack) => journalDocs(pack).find((j) => j.getFlag(MODULE_ID, FLAG_DOCS)) ?? null;

async function ensureJournal(pack) {
  let journal = findJournal(pack);
  if (!journal) {
    journal = await JournalEntry.create(
      { name: JOURNAL_NAME, flags: { [MODULE_ID]: { [FLAG_DOCS]: true } } },
      packOpts(pack),
    );
  }
  return journal;
}

/** The starting page for a table nobody has supplied: a hint and an empty object. */
function placeholderContent() {
  return `<p><em>${game.i18n.localize("ACKS-LOCATION.tables.placeholderHint")}</em></p><pre><code>{}</code></pre>`;
}

/**
 * Materialize an entry as a JSON page PREFILLED with its current effective
 * data, on the journal shelf. Re-export updates the same page.
 *
 * The single-entry path, for the browser's per-row Export button;
 * `materializeAll` batches the same decisions.
 * @returns {Promise<{uuid: string, kind: "journal", blank?: true}>}
 */
export async function exportEntry(entry) {
  // A table the engine wants but nothing has supplied exports as a BLANK page
  // to author into. One that was imported and did not load rejects instead: a
  // blank page would say the import holds nothing.
  const data = entry.absent ? null : await entryData(entry);
  if (data == null) {
    const journal = await ensureJournal(await openJournalShelf());
    const content = placeholderContent();
    const page = journal.pages.find((p) => p.name === entry.key);
    if (page) return { uuid: page.uuid, kind: "journal" };
    const [made] = await journal.createEmbeddedDocuments("JournalEntryPage", [
      { name: entry.key, type: "text", text: { content, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS?.HTML ?? 1 } },
    ]);
    return { uuid: made.uuid, kind: "journal", blank: true };
  }

  const journal = await ensureJournal(await openJournalShelf());
  const content = jsonPageContent(data);
  const page = journal.pages.find((p) => p.name === entry.key);
  if (page) {
    await page.update({ "text.content": content });
    return { uuid: page.uuid, kind: "journal" };
  }
  const [created] = await journal.createEmbeddedDocuments("JournalEntryPage", [
    { name: entry.key, type: "text", text: { content, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS?.HTML ?? 1 } },
  ]);
  return { uuid: created.uuid, kind: "journal" };
}

/* ------------------------- bulk materialization ------------------------- */

/**
 * Materialize EVERY imported table that has no codec as a JSON page of the
 * journal. Prefilled exports reuse/update matching pages; tables that consumers
 * EXPECT (lib's `tables.expectedTables`) but that no import provided get an
 * EMPTY placeholder, which the GM can fill by hand or replace by drag-drop. The
 * RollTables an earlier pass projected, and the folder tree they were filed in,
 * are deleted first: no table is projected as a RollTable now.
 *
 * Writes are BATCHED (each kind collected and issued once), so a pass that
 * changes nothing writes nothing.
 *
 * Ordering is load-bearing: the stale-page sweep runs after the page writes
 * have landed. The pass
 * waits for the classes registry's first publication before it reads any
 * entry, so the entry list, the writes and the sweep share one reading of it.
 *
 * A shelf is opened only when the pass has something for it, or when the
 * sidebar holds materialized documents to rebuild there; an empty registry
 * gains no empty JournalEntry pack.
 * See docs/location/DECISIONS.md, "Materializing tables batches its writes, and stops saying `text`".
 * @returns {Promise<{exported: number, placeholders: number}>}
 */
export async function materializeAll() {
  const entries = listEntries();
  const t = lib()?.tables;
  let exported = 0;
  let placeholders = 0;
  const onSidebar = sidebarMaterialized();

  /* --- RollTables: none is projected; an earlier pass's, and its folder tree, are deleted. --- */
  const isCodec = (e) => Boolean(codecFor(`${e.docId}.${e.tableId}`));
  if (findLibraryPack("RollTable")) await loadLibrary(["RollTable"]);
  const stale = listMaterializedDocs();
  await deleteGrouped(RollTable, stale.tables);
  await deleteGrouped(Folder, stale.folders);

  /* --- Journal pages: every create in one call, every changed page in
     another, and only then the stale sweep. --- */
  // An ABSENT entry is the placeholder loop's business, not the export loop's.
  const pageEntries = entries.filter((e) => !e.absent && !isCodec(e));
  const have = new Set(entries.filter((e) => !e.absent).map((e) => `${e.docId}.${e.tableId}`));
  const expected = [];
  for (const { docId, tableIds } of t?.expectedTables?.() ?? []) {
    for (const tableId of tableIds) {
      const key = `${docId}.${tableId}`;
      if (!have.has(key)) expected.push(key);
    }
  }
  // Only CREATE the journal if there is something to put in it. An existing
  // one is still picked up when there is nothing to write, so the sweep below
  // retires its stale pages; a sidebar journal is retired outright.
  const wantJournal = pageEntries.length > 0 || expected.length > 0;
  const journalPack
    = wantJournal || onSidebar.journals.length || findLibraryPack("JournalEntry") ? await openJournalShelf() : null;
  const journal = wantJournal ? await ensureJournal(journalPack) : findJournal(journalPack);
  if (journal) {
    const pageCreates = [];
    const pageUpdates = [];
    const queued = new Set();
    const pageOf = (name) => journal.pages.find((p) => p.name === name);
    const textPage = (name, content) => ({
      name,
      type: "text",
      text: { content, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS?.HTML ?? 1 },
    });
    for (const entry of pageEntries) {
      try {
        const content = jsonPageContent(lib().tables.getTable(entry.docId, entry.tableId));
        const page = pageOf(entry.key);
        // Same content, same page: writing it back would only churn _stats.
        if (page) {
          if (page.text?.content !== content) pageUpdates.push({ "_id": page.id, "text.content": content });
        } else if (!queued.has(entry.key)) {
          pageCreates.push(textPage(entry.key, content));
          queued.add(entry.key);
        }
        exported++;
      } catch (error) {
        console.warn(`${MODULE_ID} | materialize failed for ${entry.key}`, error);
      }
    }
    for (const key of expected) {
      if (pageOf(key) || queued.has(key)) continue; // reuse the existing one
      pageCreates.push(textPage(key, placeholderContent()));
      queued.add(key);
      placeholders++;
    }
    if (pageCreates.length) await journal.createEmbeddedDocuments("JournalEntryPage", pageCreates);
    if (pageUpdates.length) await journal.updateEmbeddedDocuments("JournalEntryPage", pageUpdates);

    // Retire stale journal pages: those matching no current entry key and no
    // expected placeholder (e.g. a whole-table page of a table that now
    // materializes as RollTables).
    const valid = new Set([...pageEntries.map((e) => e.key), ...expected]);
    const stale = [...journal.pages].filter((p) => !valid.has(p.name)).map((p) => p.id);
    if (stale.length) await journal.deleteEmbeddedDocuments("JournalEntryPage", stale);
  }
  return { exported, placeholders };
}

/* ------------------------- removal ------------------------- */

/**
 * Everything materialization has put in this world, on the shelves and in
 * the sidebar both: the flagged RollTables, the folder tree, and the JSON
 * journal (`materializedIn` for what counts).
 *
 * @param {object} [options]
 * @param {boolean} [options.sidebar] only what the SIDEBAR holds — for a
 *   caller that is deleting the shelves whole and wants what is left over
 * @returns {{tables: object[], folders: object[], journals: object[]}}
 */
export function listMaterializedDocs({ sidebar = false } = {}) {
  const own = sidebarMaterialized();
  if (sidebar) return own;
  const shelved = shelfMaterialized();
  return {
    tables: [...shelved.tables, ...own.tables],
    folders: [...shelved.folders, ...own.folders],
    journals: [...shelved.journals, ...own.journals],
  };
}

/** Deletes documents of one type, per collection: a shelf's through its pack, the sidebar's through the world. */
async function deleteGrouped(Doc, docs) {
  const groups = new Map();
  for (const doc of docs) {
    const key = doc.pack ?? "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(doc.id);
  }
  for (const [pack, ids] of groups) await Doc.deleteDocuments(ids, pack ? { pack } : {});
}

/** How many documents removeMaterializedDocs would delete; `sidebar` as `listMaterializedDocs`. */
export function countMaterializedDocs(options = {}) {
  const { tables, folders, journals } = listMaterializedDocs(options);
  return tables.length + folders.length + journals.length;
}

/**
 * Delete every materialized document. DOCUMENTS only: the imported table DATA
 * in the world store stays registered, so automation keeps its values and the
 * next materialize rebuilds the documents from them. Deleted per collection —
 * a shelf's documents go through their pack, the sidebar's through the world.
 * The shelves are loaded first, since the listing reads only the documents a
 * shelf holds, and no read loads a shelf.
 */
export async function removeMaterializedDocs() {
  const shelved = ["RollTable", "JournalEntry"].filter((type) => findLibraryPack(type));
  if (shelved.length) await loadLibrary(shelved);
  const { tables, folders, journals } = listMaterializedDocs();
  const total = tables.length + folders.length + journals.length;
  // Tables before folders: a folder deleted first would orphan its contents
  // to the root, where the tree filter no longer finds them.
  await deleteGrouped(RollTable, tables);
  for (const journal of journals) await journal.delete();
  await deleteGrouped(Folder, folders);
  return total;
}

/* ------------------------- override via drop ------------------------- */

/**
 * Parse a dropped journal entry or page into the entry's ruledata shape: the
 * JSON its code block holds. Any other document is refused.
 */
export async function parseDrop(entry, dropData) {
  const doc = await fromUuid(dropData?.uuid ?? "");
  if (!doc) throw new Error("drop: document not found");
  const type = doc.documentName;
  if (type === "JournalEntryPage") {
    return { data: parseJsonContent(doc.text?.content ?? ""), sourceUuid: doc.uuid, sourceName: doc.name };
  }
  if (type === "JournalEntry") {
    const page = doc.pages.find((p) => p.name === entry.key) ?? doc.pages.find((p) => p.type === "text");
    if (!page) throw new Error("drop: journal has no text page");
    return { data: parseJsonContent(page.text?.content ?? ""), sourceUuid: page.uuid, sourceName: page.name };
  }
  throw new Error(game.i18n.format("ACKS-LOCATION.tables.badDropType", { type }));
}
