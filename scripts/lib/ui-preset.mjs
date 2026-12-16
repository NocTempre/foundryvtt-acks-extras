// @ts-check
/* global game, CONFIG, foundry, ui */
/**
 * The UI preset: whose defaults a world opens on — Foundry's, the system's,
 * or this module's — chosen once by the Judge and holding for every seat.
 *
 * A preset is two things. The world's default LOOK: `lib/module.mjs` reads
 * `effectiveLook` wherever it reads the client's `look` setting, and a
 * client whose `look` says `world` draws what the preset says. And the world's
 * default SHEET for every Actor and Item type, resolved by the ladder in
 * ui-preset-logic.mjs and written into
 * `CONFIG.<Document>.sheetClasses[type][id].default` — the flag
 * `ClientDocument#_getSheetClass` reads — by `applySheetLadder`.
 *
 * Two things outrank the ladder, both a Judge's explicit act through Foundry's
 * own UI: a type pinned in `core.sheetClasses` (Configure Default Sheets)
 * keeps its pin, and a document carrying a `core.sheetClass` flag keeps its
 * sheet. Applying a preset from the prompt or the setting drops the pins that
 * name a ladder sheet so the ladder governs again; a third-party pin stays.
 *
 * The ladder runs from a `ready` hook registered during `init`, which places it
 * after every ready-time registration in this module (those hooks are all
 * registered at import time, before init), and again on every client when the
 * preset changes.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { makeLoc, isPrimaryGM, primaryGMSettled } from "./util.mjs";
import { UI_PRESET, RUNG, presetLook, chooseDefault, declaredDefaults, withoutLadderPins } from "./ui-preset-logic.mjs";

export { UI_PRESET, presetLook };

const loc = makeLoc(LANG_PREFIX);

/** The world setting holding the preset. */
export const PRESET_SETTING = "uiPreset";
/** The world setting recording that the prompt has been answered. */
export const PROMPTED_SETTING = "uiPresetPrompted";

const PROMPT_TEMPLATE = `modules/${MODULE_ID}/templates/lib/ui-preset-prompt.hbs`;

/** @typedef {"Actor" | "Item"} SheetDocumentName */

/** @typedef {{id: string, default?: boolean, canBeDefault?: boolean}} SheetEntry One sheet registered for a sub-type. */

/** @typedef {Record<string, Record<string, SheetEntry> | undefined>} SheetClasses The sheets by id, by sub-type. */

/** @typedef {Partial<Record<SheetDocumentName, Record<string, string>>>} SheetDefaults A sheet id by sub-type, by document name. */

/**
 * The module's own setting keys are not in Foundry's setting types, so settings are read and written through this view.
 * @typedef {object} SettingStore
 * @property {(scope: string, key: string) => unknown} get
 * @property {(scope: string, key: string, value: unknown) => Promise<unknown>} set
 * @property {(scope: string, key: string, config: object) => void} register
 */

/** @returns {SettingStore} the game's settings */
function settingStore() {
  return /** @type {SettingStore} */ (/** @type {unknown} */ (game.settings));
}

/** @returns {typeof game.user | null} this seat's user, null before one is set */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * The documents both this module and the system register sheets for.
 * @type {readonly SheetDocumentName[]}
 */
const LADDER_DOCUMENTS = Object.freeze(["Actor", "Item"]);

/**
 * What core registered for a document's sub-types.
 * @param {SheetDocumentName} documentName
 * @returns {SheetClasses}
 */
export function sheetClassesOf(documentName) {
  /** @type {Partial<Record<SheetDocumentName, {sheetClasses?: SheetClasses}>>} */
  const config = CONFIG;
  return config[documentName]?.sheetClasses ?? {};
}

/**
 * Sheet defaults as core's `core.sheetClasses` setting and `updateDefaultSheets` take them: the declared type names every document, and core reads any subset.
 * @param {object} pins
 * @returns {NonNullable<Parameters<typeof foundry.applications.apps.DocumentSheetConfig.updateDefaultSheets>[0]>}
 */
export function asCoreSetting(pins) {
  return /** @type {never} */ (pins);
}

/**
 * Each type's rung-declared defaults, captured before the first re-flag moves them.
 * @type {Map<string, Record<string, string>>}
 */
const declared = new Map();

/**
 * Which rung of the ladder a sheet id belongs to, null for a third party's.
 * @param {string} id
 * @returns {string | null}
 */
function rungOf(id) {
  if (id.startsWith(`${MODULE_ID}.`)) return RUNG.extras;
  if (id.startsWith(`${game.system.id}.`)) return RUNG.core;
  if (id.startsWith("core.")) return RUNG.foundry;
  return null;
}

/**
 * The world's preset; this module's sheets before the setting is registered.
 * @returns {string}
 */
export function uiPreset() {
  try {
    const stored = settingStore().get(MODULE_ID, PRESET_SETTING);
    return typeof stored === "string" ? stored : UI_PRESET.extras;
  } catch {
    return UI_PRESET.extras;
  }
}

/**
 * The look this client draws: its own `look` setting, or the preset's when that says `world`.
 * @returns {string}
 */
export function effectiveLook() {
  const own = settingStore().get(MODULE_ID, "look");
  return typeof own === "string" && own !== "world" ? own : presetLook(uiPreset());
}

/**
 * The ladder's view of one sub-type's registered sheets.
 * @param {Record<string, SheetEntry>} entries
 * @param {SheetClasses} all
 * @returns {Array<{id: string, rung: string | null, default: boolean, canBeDefault: boolean, breadth: number}>}
 */
function sheetsOf(entries, all) {
  return Object.entries(entries).map(([id, e]) => ({
    id,
    rung: rungOf(id),
    default: Boolean(e.default),
    canBeDefault: e.canBeDefault !== false,
    breadth: Object.values(all).filter((t) => t?.[id]).length,
  }));
}

/**
 * Flag each Actor and Item type's default sheet from the preset.
 * @param {string} [preset]
 * @returns {SheetDefaults} the defaults that moved, shaped
 *   like the `core.sheetClasses` setting: document name, then type, then sheet id.
 */
export function applySheetLadder(preset = uiPreset()) {
  const stored = /** @type {Record<string, Record<string, string | null> | undefined> | null | undefined} */ (game.settings.get("core", "sheetClasses"));
  /** @type {SheetDefaults} */
  const moved = {};
  for (const doc of LADDER_DOCUMENTS) {
    const classes = sheetClassesOf(doc);
    for (const [type, entries] of Object.entries(classes)) {
      if (!entries) continue;
      const pin = stored?.[doc]?.[type];
      if (pin && entries[pin]) continue;
      const sheets = sheetsOf(entries, classes);
      const key = `${doc}:${type}`;
      if (!declared.has(key)) declared.set(key, declaredDefaults(sheets));
      const id = chooseDefault(sheets, preset, declared.get(key), type);
      if (!id || entries[id]?.default) continue;
      for (const [eid, e] of Object.entries(entries)) e.default = eid === id;
      (moved[doc] ??= {})[type] = id;
    }
  }
  return moved;
}

/**
 * Apply the ladder for `preset`, then let core close and forget the sheets of
 * every world document whose type's default moved.
 * @param {string} [preset]
 * @returns {SheetDefaults} what `applySheetLadder` moved.
 */
export function refreshSheetDefaults(preset = uiPreset()) {
  const moved = applySheetLadder(preset);
  if (!foundry.utils.isEmpty(moved)) foundry.applications.apps.DocumentSheetConfig.updateDefaultSheets(asCoreSetting(moved));
  return moved;
}

/**
 * Drop every `core.sheetClasses` pin naming a ladder sheet, so the ladder
 * governs those types again; a pin naming a third-party sheet stays. Writing
 * the core setting is refused to a seat that may not change settings, except a
 * Judge-role seat (`core.sheetClasses` is on core's list an Assistant may
 * write whatever its permissions), so any other seat resolves false.
 * @returns {Promise<boolean>} whether a pin was dropped.
 */
export async function dropLadderPins() {
  const user = seatUser();
  if (!user?.isGM && !user?.can("SETTINGS_MODIFY")) return false;
  const { stored, unpinned } = withoutLadderPins(game.settings.get("core", "sheetClasses"), rungOf, LADDER_DOCUMENTS);
  if (unpinned) await game.settings.set("core", "sheetClasses", asCoreSetting(stored));
  return unpinned;
}

/**
 * Set the world's preset. Drops the `core.sheetClasses` pins naming a ladder
 * sheet so the ladder governs again; the preset's own onChange re-flags every
 * other client, and this one is re-flagged here because onChange fires only on
 * a changed value while dropped pins alone still move a default.
 * @param {string} preset
 * @returns {Promise<boolean>} whether anything a sheet reads changed.
 */
export async function applyUiPreset(preset) {
  const unpinned = await dropLadderPins();
  const was = uiPreset();
  await settingStore().set(MODULE_ID, PRESET_SETTING, preset);
  await settingStore().set(MODULE_ID, PROMPTED_SETTING, true);
  const moved = refreshSheetDefaults(preset);
  return unpinned || was !== preset || !foundry.utils.isEmpty(moved);
}

/**
 * Register the two world settings.
 * @param {{onLookChange?: () => void}} [hooks] `onLookChange` re-dresses this client when the preset moves.
 */
export function registerUiPresetSettings({ onLookChange } = {}) {
  settingStore().register(MODULE_ID, PRESET_SETTING, {
    name: `${LANG_PREFIX}.settings.uiPreset.name`,
    hint: `${LANG_PREFIX}.settings.uiPreset.hint`,
    scope: "world",
    config: true,
    type: String,
    choices: {
      [UI_PRESET.foundry]: `${LANG_PREFIX}.settings.uiPreset.foundry`,
      [UI_PRESET.core]: `${LANG_PREFIX}.settings.uiPreset.acksCore`,
      [UI_PRESET.extras]: `${LANG_PREFIX}.settings.uiPreset.acksExtras`,
    },
    default: UI_PRESET.extras,
    requiresReload: true,
    onChange: (/** @type {string} */ preset) => {
      refreshSheetDefaults(preset);
      onLookChange?.();
      // Fires on every client; the primary GM is the one seat that writes the
      // core setting, so it drops the ladder pins and re-runs the ladder.
      if (!isPrimaryGM()) return;
      dropLadderPins()
        .then((dropped) => dropped && refreshSheetDefaults(preset))
        .catch((/** @type {unknown} */ error) => { console.error(`${MODULE_ID} | dropping the default-sheet pins failed`, error); });
    },
  });
  settingStore().register(MODULE_ID, PROMPTED_SETTING, {
    scope: "world",
    config: false,
    type: Boolean,
    default: false,
  });
}

/**
 * The preset the prompt's form has picked, "" for none.
 * @param {HTMLButtonElement} button
 * @returns {string}
 */
function chosenPreset(button) {
  const picked = button.form?.elements.namedItem("preset");
  return picked && "value" in picked && typeof picked.value === "string" ? picked.value : "";
}

/**
 * The startup prompt: once per world, to the primary GM, until a choice is
 * made or the Judge asks not to be asked. Closing the window without choosing
 * asks again at the next launch.
 * @returns {Promise<void>}
 */
export async function promptUiPreset() {
  if (settingStore().get(MODULE_ID, PROMPTED_SETTING)) return;
  if (!(await primaryGMSettled())) return;
  const current = uiPreset();
  const options = [UI_PRESET.foundry, UI_PRESET.core, UI_PRESET.extras].map((value) => ({
    value,
    checked: value === current,
    name: loc(`settings.uiPreset.${value}`),
    hint: loc(`uiPreset.prompt.${value}`),
  }));
  const content = await foundry.applications.handlebars.renderTemplate(PROMPT_TEMPLATE, { options });
  const choice = await foundry.applications.api.DialogV2.wait({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc("uiPreset.prompt.title"), icon: "fa-solid fa-palette" },
    position: { width: 560 },
    content,
    buttons: [
      {
        action: "apply",
        label: loc("uiPreset.prompt.apply"),
        icon: "fa-solid fa-check",
        default: true,
        callback: (/** @type {PointerEvent | SubmitEvent} */ _ev, /** @type {HTMLButtonElement} */ button) => chosenPreset(button) || current,
      },
      { action: "keep", label: loc("uiPreset.prompt.keep"), icon: "fa-solid fa-bell-slash" },
    ],
  });
  if (typeof choice !== "string" || !choice) return;
  if (choice === "keep") {
    await settingStore().set(MODULE_ID, PROMPTED_SETTING, true);
    return;
  }
  const changed = await applyUiPreset(choice);
  ui.notifications.info(loc("uiPreset.applied", { preset: loc(`settings.uiPreset.${choice}`) }));
  if (changed) await foundry.applications.settings.SettingsConfig.reloadConfirm({ world: true });
}
