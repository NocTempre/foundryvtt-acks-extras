// @ts-check
/* global foundry, game, CONFIG, Handlebars, Hooks, console */
/**
 * Keeps this module's sub-types on this module's sheets against a stored
 * world preference that would open a foreign one and throw: the default is
 * retaken on every client, the stored pin is cleared once by the primary GM,
 * and a fallback partial degrades a lingering foreign pin to a note instead
 * of a thrown render. Runs last — imported at the end of `scripts/module.mjs`,
 * after every other ready-time sheet registration.
 */
import { MODULE_ID } from "./constants.mjs";
import { primaryGMSettled } from "./util.mjs";
import { sheetClassesOf, asCoreSetting } from "./ui-preset.mjs";

/** @typedef {import("./ui-preset.mjs").SheetDocumentName} SheetDocumentName */

/** @typedef {Partial<Record<SheetDocumentName, Record<string, string | null>>>} SheetPins A sheet id by sub-type, by document name; a cleared pin is null. */

/**
 * The document collections whose sub-types this module defines.
 * @type {readonly SheetDocumentName[]}
 */
const DOCUMENT_NAMES = ["Actor", "Item"];

/**
 * Every sheet id this module registers starts with the module id.
 * @param {unknown} id
 * @returns {boolean}
 */
const ours = (id) => typeof id === "string" && id.startsWith(`${MODULE_ID}.`);

/** @returns {{dataModels?: object} | undefined} the item config, absent in a bare harness */
function itemConfig() {
  return CONFIG.Item;
}

/**
 * The stored sheet pins, absent where nothing was ever stored.
 * @returns {SheetPins | null | undefined}
 */
function storedPins() {
  return game.settings.get("core", "sheetClasses");
}

/**
 * Take the default back for each of this module's sub-types that a stored
 * preference handed to a foreign sheet, and drop the sheets already built from
 * it. Client-side only — a player's seat repairs itself without waiting for a
 * GM.
 * @returns {Array<{documentName: SheetDocumentName, type: string, from: string|null, to: string}>}
 *   One entry per sub-type reclaimed.
 */
export function reclaimSubtypeSheets() {
  /** @type {Array<{documentName: SheetDocumentName, type: string, from: string|null, to: string}>} */
  const reclaimed = [];
  for (const documentName of DOCUMENT_NAMES) {
    const classes = sheetClassesOf(documentName);
    for (const [type, sheets] of Object.entries(classes)) {
      if (!type.startsWith(`${MODULE_ID}.`)) continue;
      const registered = Object.values(sheets ?? {});
      const mine = registered.filter((sheet) => ours(sheet.id));
      const [first] = mine;
      if (!first) {
        console.error(
          `${MODULE_ID} | no sheet is registered for the ${documentName} sub-type ${type}; `
          + `it cannot be opened. Something threw while this module loaded — the first error above is the cause.`,
        );
        continue;
      }
      if (mine.some((sheet) => sheet.default)) continue;
      const held = registered.find((sheet) => sheet.default);
      reclaimed.push({ documentName, type, from: held?.id ?? null, to: first.id });
    }
  }
  if (!reclaimed.length) return reclaimed;

  // Core flags each default and drops the sheets already built from the
  // displaced one, which a document would otherwise keep rendering. It closes
  // every sheet of the document type, not only the reclaimed sub-type's.
  /** @type {SheetPins} */
  const retaken = {};
  for (const { documentName, type, to } of reclaimed) (retaken[documentName] ??= {})[type] = to;
  foundry.applications.apps.DocumentSheetConfig.updateDefaultSheets(asCoreSetting(retaken));
  for (const { documentName, type, from, to } of reclaimed) {
    console.warn(
      `${MODULE_ID} | ${documentName} sub-type ${type} was set to open on ${from ?? "no sheet"}, `
      + `which cannot render it; opening on ${to}.`,
    );
  }
  return reclaimed;
}

/**
 * Remove the stored pins that caused it, so the sheet configuration window
 * agrees with what actually opens. Only this module's sub-types, only where the
 * stored sheet is not one of this module's — a GM who picked between two sheets
 * of ours keeps that choice, and the choice is offered again on every sheet's
 * own configuration.
 * @returns {Promise<string[]>} The pins removed, as `Document.type → sheet id`.
 */
export async function clearForeignSheetPins() {
  if (!(await primaryGMSettled())) return [];
  const stored = storedPins() ?? {};
  /** @type {SheetPins} */
  const next = foundry.utils.deepClone(stored);
  /** @type {string[]} */
  const cleared = [];
  for (const documentName of DOCUMENT_NAMES) {
    const pins = next[documentName];
    if (!pins) continue;
    for (const [type, id] of Object.entries(pins)) {
      if (!type.startsWith(`${MODULE_ID}.`) || ours(id)) continue;
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- the setting's object loses exactly the pin named by the loop's key
      delete pins[type];
      cleared.push(`${documentName}.${type} → ${id}`);
    }
  }
  if (!cleared.length) return cleared;
  await game.settings.set("core", "sheetClasses", asCoreSetting(next));
  console.info(`${MODULE_ID} | cleared stored sheet choices that no sheet can render: ${cleared.join(", ")}.`);
  return cleared;
}

/**
 * Register a fallback under the partial name the system's item sheet builds
 * from a document's type (`details-<type>.hbs`), for every item sub-type this
 * module defines: an unresolvable partial name throws and takes the whole
 * window with it, so the fallback resolves it to a note naming where the
 * type's fields are. Never overwrites a partial that already exists.
 * @returns {Promise<void>}
 */
export async function registerForeignDetailsFallback() {
  const types = Object.keys(itemConfig()?.dataModels ?? {}).filter((type) => type.startsWith(`${MODULE_ID}.`));
  if (!types.length) return;
  const template = await foundry.applications.handlebars.getTemplate(
    `modules/${MODULE_ID}/templates/lib/foreign-details.hbs`,
  );
  for (const type of types) {
    const name = `systems/${game.system.id}/templates/items/v2/details/details-${type}.hbs`;
    if (Handlebars.partials[name]) continue;
    Handlebars.registerPartial(name, template);
  }
}

/**
 * Register the fallback partials, then take back the defaults a foreign pin held.
 * @returns {Promise<void>}
 */
async function claimSheets() {
  try {
    await registerForeignDetailsFallback();
  } catch (err) {
    console.error(`${MODULE_ID} | the details fallback could not be registered`, err);
  }
  try {
    if (reclaimSubtypeSheets().length) await clearForeignSheetPins();
  } catch (err) {
    console.error(`${MODULE_ID} | this module's sub-type sheets could not be reclaimed`, err);
  }
}

Hooks.once("ready", () => {
  void claimSheets();
});
