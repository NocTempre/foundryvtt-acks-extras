// @ts-check
/* global game, ui, Hooks */
/**
 * What the module adds to the rules compendium's own window: the header controls
 * that open the missing-tables and edited-tables lists, and the entries on a
 * table's right-click menu that save it to a file, replace it from one and
 * restore the book's values. The sidebar's RollTable directory raises the same
 * menu hook and is left alone. `openRulesTables` opens the window on named documents.
 */
import { MODULE_ID } from "./constants.mjs";
import { RULES_PACK_ID, rulesPack } from "../lib/library.mjs";
import { columnsDigest, columnsOf, parseTableId, stampedTableId } from "../lib/table-codecs.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";
import { mayOwnTables, restoreTable } from "./table-import.mjs";
import { presentDocIds } from "./table-source.mjs";
import { tableLabel } from "./table-list.mjs";
import { openMissingTables } from "./apps/blank-tables.mjs";
import { openEditedTables } from "./apps/edited-tables.mjs";

/** @typedef {Record<string, Record<string, unknown> | undefined>} Flags */
/** @typedef {{name: string, flags?: Flags, results?: {flags?: Flags}[]} & Record<string, unknown>} FileData  A table as a file or `toObject` holds it. */
/** @typedef {{name: string, documentName: string, importFromJSON: (json: string) => Promise<void>}} ImportTarget  What core's import dialog reads of a document. */

/**
 * A compendium table as these entries use it.
 * @typedef {object} FileTable
 * @property {string} name
 * @property {string} uuid
 * @property {string} documentName
 * @property {{fromImport: (source: unknown) => Promise<{toObject: () => FileData}>, metadata: {preserveOnImport: string[]}}} constructor
 * @property {() => FileData} toObject
 * @property {(data: object, options: object) => Promise<unknown>} update
 * @property {() => void} exportToJSON
 * @property {(this: ImportTarget) => Promise<void>} importFromJSONDialog
 */

/**
 * The rules compendium as these entries use it.
 * @typedef {object} TablesPack
 * @property {string} collection
 * @property {boolean} visible
 * @property {boolean} locked
 * @property {(user: unknown, permission: "OWNER") => boolean} testUserPermission
 * @property {(id: string) => Promise<FileTable | null | undefined>} getDocument
 * @property {{get: (id: string) => {flags?: unknown} | undefined}} index
 */

/** @typedef {{label: string, icon: string, visible: (li: HTMLElement) => boolean, onClick: (event: Event, li: HTMLElement) => Promise<void>}} MenuEntry */

/**
 * @param {Flags | undefined} flags a table's or a row's
 * @returns {{id?: string, part?: unknown} | undefined} its stamp
 */
const stampOf = (flags) => /** @type {{id?: string, part?: unknown} | undefined} */ (flags?.[MODULE_ID]?.["cookbook"]);

/**
 * What a table's values are read by: its columns, and the keys its rows are stamped with.
 * @param {FileData} table
 */
const shapeOf = (table) => JSON.stringify([columnsDigest(columnsOf(table)), (table.results ?? []).map((row) => String(stampOf(row.flags)?.part)).toSorted((a, b) => a.localeCompare(b))]);

/**
 * The file's flags with what the table keeps: its sheet and stamp always, and its columns and switches unless the file is of this table.
 * @param {Flags} held
 * @param {Flags} file
 * @param {boolean} same
 * @returns {Flags}
 */
function keptFlags(held, file, same) {
  const own = held[MODULE_ID] ?? {};
  const sheetClass = held["core"]?.["sheetClass"];
  const mine = same ? { ...own, ...file[MODULE_ID], ...(own["cookbook"] ? { cookbook: own["cookbook"] } : {}) } : own;
  return { ...file, core: { ...file["core"], ...(sheetClass ? { sheetClass } : {}) }, [MODULE_ID]: mine };
}

/**
 * Warns where a rules table was filled from a file it may not read: a plain table's, or another table's of other columns or row keys.
 * @param {FileData} held the table as it was
 * @param {FileData} file
 */
function warnForeign(held, file) {
  const own = stampOf(held.flags)?.id;
  const theirs = stampOf(file.flags)?.id;
  if (own === undefined || theirs === own) return;
  if (theirs !== undefined && shapeOf(file) === shapeOf(held)) return;
  notifyGuidance("warn", game.i18n.format("ACKS-LOCATION.tables.foreignFile", { table: held.name }));
}

/**
 * Replaces a compendium table with an exported file's contents, in one update. The table keeps its id, place,
 * stamp and sheet; a file of another table (or of none) also leaves the name, columns and switches as they stand.
 * @param {FileTable} table a RollTable of a compendium
 * @param {string} json the file's text
 */
async function replaceTable(table, json) {
  /** @type {unknown} */
  const parsed = JSON.parse(json);
  const file = (await table.constructor.fromImport(parsed)).toObject();
  const preserved = table.constructor.metadata.preserveOnImport;
  const data = Object.fromEntries(Object.entries(file).filter(([field]) => !preserved.includes(field)));
  const held = table.toObject();
  const same = stampOf(file.flags)?.id === stampOf(held.flags)?.id;
  const next = { ...data, name: same ? file.name : held.name, flags: keptFlags(held.flags ?? {}, file.flags ?? {}, same) };
  // As core's own import writes: the whole document replaced, past the per-value check of a hand edit.
  await table.update(next, { diff: false, recursive: false, noHook: true });
  warnForeign(held, file);
}

/**
 * Core's import dialog for a compendium table. Core's own `importFromJSON` reads `fromCompendium` off the
 * document's collection, which a compendium does not have, so the dialog is given `replaceTable` instead.
 * @param {FileTable} table
 */
async function replaceFromFile(table) {
  await table.importFromJSONDialog.call({
    name: table.name,
    documentName: table.documentName,
    importFromJSON: async (json) => {
      try {
        await replaceTable(table, json);
        ui.notifications.info("DOCUMENT.Imported", { format: { document: table.documentName, name: table.name } });
      } catch (error) {
        console.error(`${MODULE_ID} | replacing ${table.uuid} from a file failed`, error);
        notifyFault("error", game.i18n.format("ACKS-LOCATION.tables.writeFailed", { table: table.name, reason: error instanceof Error ? error.message : String(error) }));
      }
    },
  });
}

/**
 * @param {{collection?: object | null | undefined}} app a directory window
 * @returns {TablesPack | null} its compendium where that is the rules one
 */
function rulesPackOf(app) {
  const held = /** @type {Partial<TablesPack> | null | undefined} */ (app.collection);
  return held?.collection === RULES_PACK_ID ? /** @type {TablesPack} */ (held) : null;
}

/**
 * Restores one table's values from its book and says how it ended.
 * @param {string} docId
 * @param {string} tableId
 */
async function restoreFromBook(docId, tableId) {
  const table = `${tableLabel(docId)} — ${tableLabel(tableId)}`;
  try {
    const outcome = await restoreTable(docId, tableId);
    if (outcome === "unread") notifyGuidance("warn", game.i18n.format("ACKS-LOCATION.packMenu.unread", { table }));
    else if (outcome) ui.notifications.info(game.i18n.format(`ACKS-LOCATION.packMenu.${outcome}`, { table }));
  } catch (error) {
    console.error(`${MODULE_ID} | restoring ${docId}.${tableId} failed`, error);
    notifyFault("error", game.i18n.format("ACKS-LOCATION.tables.writeFailed", { table, reason: error instanceof Error ? error.message : String(error) }));
  }
}

/**
 * The entries of the rules compendium's right-click menu.
 * @param {{collection?: object | null | undefined}} app the directory raising the menu
 * @param {MenuEntry[]} entries its menu, extended in place
 */
function addTableEntries(app, entries) {
  const pack = rulesPackOf(app);
  if (!pack) return;
  const at = (/** @type {HTMLElement} */ li) => pack.getDocument(li.dataset["entryId"] ?? "");
  const mayWrite = () => !pack.locked && pack.testUserPermission(game.user, "OWNER");
  // The rules table an entry belongs to, a list of it included; null for a table the module did not write.
  const named = (/** @type {HTMLElement} */ li) => parseTableId(stampedTableId(pack.index.get(li.dataset["entryId"] ?? "")) ?? null);
  entries.push(
    {
      label: "ACKS-LOCATION.packMenu.export",
      icon: "fa-solid fa-file-export",
      visible: () => pack.visible,
      onClick: async (_event, li) => (await at(li))?.exportToJSON(),
    },
    {
      label: "ACKS-LOCATION.packMenu.replace",
      icon: "fa-solid fa-file-import",
      visible: mayWrite,
      onClick: async (_event, li) => {
        const table = await at(li);
        if (table) await replaceFromFile(table);
      },
    },
    {
      label: "ACKS-LOCATION.packMenu.restore",
      icon: "fa-solid fa-book-open",
      visible: (li) => mayWrite() && named(li) !== null,
      onClick: async (_event, li) => {
        const table = named(li);
        if (table) await restoreFromBook(table.docId, table.tableId);
      },
    },
  );
}

/**
 * The header controls of the rules compendium's window.
 * @param {{collection?: object | null | undefined}} app a Compendium window
 * @param {{icon: string, label: string, onClick: () => unknown}[]} controls its header controls, extended in place
 */
function addHeaderControl(app, controls) {
  if (!rulesPackOf(app) || !mayOwnTables()) return;
  controls.push({ icon: "fa-solid fa-table-list", label: "ACKS-LOCATION.missing.title", onClick: () => openMissingTables() });
  controls.push({ icon: "fa-solid fa-pen", label: "ACKS-LOCATION.edited.title", onClick: openEditedTables });
}

/** @typedef {{id: string, uuid: string, name: string, folder: object | null}} PackFolder */
/** @typedef {{element: HTMLElement, render: (options: object) => Promise<unknown>, bringToFront: () => void}} PackWindow */

/**
 * Opens the rules compendium with the folders of `docIds` expanded and the first in view, or the missing-tables list
 * on those documents where the compendium holds none of them.
 * @param {string[]} docIds
 */
export async function openRulesTables(docIds) {
  const pack = /** @type {{apps: PackWindow[], folders: Iterable<PackFolder>} | null} */ (/** @type {unknown} */ (rulesPack()));
  const here = new Set(presentDocIds().filter((id) => docIds.includes(id)).map((id) => tableLabel(id)));
  const app = pack?.apps[0];
  if (!pack || !app || !here.size) {
    openMissingTables(undefined, docIds);
    return;
  }
  const folders = [...pack.folders].filter((folder) => !folder.folder && here.has(folder.name));
  // Core's directories read a folder's open state from this map, compendium folders included.
  const expanded = /** @type {{_expanded: Record<string, boolean>}} */ (/** @type {unknown} */ (game.folders))._expanded;
  for (const folder of folders) expanded[folder.uuid] = true;
  await app.render({ force: true });
  app.bringToFront();
  app.element.querySelector(`[data-folder-id="${folders[0]?.id}"]`)?.scrollIntoView({ block: "start" });
}

/** Registers both hooks; call once at `init`. */
export function installPackEntries() {
  Hooks.on("getRollTableContextOptions", addTableEntries);
  Hooks.on("getHeaderControlsCompendium", addHeaderControl);
}
