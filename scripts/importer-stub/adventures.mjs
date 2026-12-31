// @ts-check
/* global console, foundry, game, Hooks */
/**
 * A book's Adventure waits for the importer, which fills a world and never
 * overwrites it, before core imports one. An import with no importer is
 * refused: core's own would write over what the world holds.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { wrapDocumentMethod } from "../lib/document-wrap.mjs";
import { ADVENTURE_TYPE, isCookbookAdventure, ourPacksOfType } from "../lib/imported-items.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { importerHere, loadImporter } from "./loader.mjs";

/**
 * `Adventure#_getSheetClass`, wrapped: a cookbook Adventure's window is core's own ApplicationV2 importer, unless its own
 * sheet was picked by hand. Core makes that window for every import, shown or not, and its default is the deprecated one.
 * @this {Adventure}
 * @param {() => unknown} wrapped
 */
function currentWindow(wrapped) {
  if (!isCookbookAdventure(this) || this.getFlag("core", "sheetClass")) return wrapped();
  return foundry.applications.sheets.AdventureImporterV2;
}

/**
 * `Adventure#prepareImport`, wrapped: loads the importer and warms the library
 * before core lists what it would create. A load that fails ends the import.
 * @this {Adventure}
 * @param {(...args: unknown[]) => Promise<unknown>} wrapped
 * @param {...unknown} args
 */
async function prepareWithImporter(wrapped, ...args) {
  if (isCookbookAdventure(this)) {
    const { module } = await loadImporter();
    await module.warmForImport(this);
  }
  return wrapped(...args);
}

/**
 * Refuses an import that never passed `prepareImport`, as a macro's own call can.
 * @param {Adventure} adventure
 * @returns {boolean} false, which cancels it, or true
 */
function refuseUnsteered(adventure) {
  if (importerHere() || !isCookbookAdventure(adventure)) return true;
  notifyGuidance("warn", `${MODULE_ID} | ${game.i18n.format("ACKS-IMPORTER.adventure.libraryLoading", { name: adventure.name })}`);
  loadImporter().catch(() => null);
  return false;
}

/** @typedef {(event: Event, target: HTMLElement, ...rest: unknown[]) => Promise<unknown>} EntryPress */
/** @typedef {{collection: {getDocument: (id: string) => Promise<unknown>}, _onClickEntry: EntryPress}} Shelf a compendium's window */

/**
 * `Compendium#_onClickEntry`, wrapped: a press on an Adventure of ours loads it whole first. Core otherwise asks a copy made
 * from the index which window to open; that copy may lack our mark, and core then makes its deprecated window to look at it.
 * With the Adventure loaded, core opens that very document, the one the import is steered by.
 * @this {Shelf}
 * @param {EntryPress} wrapped
 * @param {Parameters<EntryPress>} args
 */
async function openWhole(wrapped, ...args) {
  const [event, target] = args;
  const id = /** @type {HTMLElement | null} */ (target.closest("[data-entry-id]"))?.dataset["entryId"];
  if (id && ourPacksOfType(ADVENTURE_TYPE).some((pack) => /** @type {unknown} */ (pack) === this.collection)) {
    event.preventDefault();
    await this.collection.getDocument(id);
  }
  return wrapped(...args);
}

/** Wraps the press on a compendium's entry, through libWrapper where it is present. */
function openShelvesWhole() {
  const { applications } = /** @type {{applications?: {sidebar?: {apps?: {Compendium?: {prototype: Shelf}}}}}} */ (/** @type {unknown} */ (foundry));
  const proto = applications?.sidebar?.apps?.Compendium?.prototype;
  if (!proto) return;
  const { libWrapper } = /** @type {{libWrapper?: {register?: (...args: unknown[]) => unknown}}} */ (/** @type {unknown} */ (globalThis));
  if (libWrapper?.register) {
    try {
      libWrapper.register(MODULE_ID, "foundry.applications.sidebar.apps.Compendium.prototype._onClickEntry", openWhole, "WRAPPER");
    } catch (error) {
      console.error(`${MODULE_ID} | could not wrap the press on a compendium's entry`, error);
    }
    return;
  }
  const core = proto._onClickEntry;
  proto._onClickEntry = function _onClickEntry(...args) {
    return openWhole.call(this, (...inner) => core.apply(this, inner), ...args);
  };
}

/** Wraps core's Adventure import. Called once, at `init`. */
export function guardAdventures() {
  Hooks.on("preImportAdventure", refuseUnsteered);
  // Without this one, a book Adventure's import refuses while the library is cold.
  wrapDocumentMethod("Adventure", "prepareImport", /** @type {never} */ (prepareWithImporter));
  wrapDocumentMethod("Adventure", "_getSheetClass", currentWindow, "MIXED");
  openShelvesWhole();
}
