// @ts-check
/* global CONFIG, game */
/**
 * Reaching the system's own character windows — Mortal Wounds, Tampering
 * with Mortality, the Modifiers summary, the Scores Generator — from a window
 * that is not the system's sheet.
 *
 * The system ships as one minified bundle with no exports, so those classes
 * cannot be imported. They can be REACHED: the system's character sheet is in
 * the sheet registry, and an ApplicationV2 keeps its action handlers on
 * `DEFAULT_OPTIONS.actions`, where a private static method is stored as a
 * plain function. Each of the four reads nothing but `this.actor`, so calling
 * it with `{actor}` for `this` opens the very window core's sheet opens. See
 * docs/character-sheet/DECISIONS.md, "Core windows are reached through the
 * sheet registry, not reimplemented".
 */
import { ACTOR_TYPE } from "./vocab.mjs";
import { LANG_PREFIX } from "./constants.mjs";
import { makeLoc } from "./util.mjs";
import { notifyGuidance } from "./notify.mjs";

/** @typedef {Record<string, unknown>} SheetActions action name to handler, as `DEFAULT_OPTIONS.actions` holds them */
/** @typedef {{DEFAULT_OPTIONS?: {actions?: SheetActions} | null}} SheetClass */
/** @typedef {(this: object, event: Event, target: HTMLElement | null) => unknown} ActionHandler */
/** @typedef {{cls?: unknown}} SheetEntry one registered sheet of an actor type */

const loc = makeLoc(LANG_PREFIX);

/**
 * Whether a value is a class a sheet registry holds.
 * @param {unknown} value
 * @returns {value is SheetClass}
 */
const isSheetClass = (value) => typeof value === "function";

/**
 * Whether a registered action is a function a window can be opened with.
 * @param {unknown} value
 * @returns {value is ActionHandler}
 */
const isHandler = (value) => typeof value === "function";

/**
 * The action handlers a sheet class answers to, merged down its inheritance
 * chain the way ApplicationV2 merges `DEFAULT_OPTIONS` at construction. The
 * system keeps Tweaks on its base actor sheet and the character windows on
 * the character subclass, so reading one class's own static finds only half.
 * @param {unknown} cls
 * @returns {SheetActions}
 */
export function sheetActions(cls) {
  /** @type {SheetClass[]} */
  const chain = [];
  for (let c = cls; isSheetClass(c) && c !== Function.prototype; c = Object.getPrototypeOf(c)) chain.unshift(c);
  /** @type {SheetActions} */
  const actions = {};
  for (const c of chain) {
    if (Object.hasOwn(c, "DEFAULT_OPTIONS")) Object.assign(actions, c.DEFAULT_OPTIONS?.actions ?? {});
  }
  return actions;
}

/**
 * The sheets registered for the character type, by id; empty where none are.
 * @returns {Record<string, SheetEntry>}
 */
function characterSheets() {
  const config = /** @type {{Actor?: {sheetClasses?: Record<string, Record<string, SheetEntry> | undefined>}}} */ (/** @type {unknown} */ (CONFIG));
  return config.Actor?.sheetClasses?.[ACTOR_TYPE.character] ?? {};
}

/**
 * The system's registered character sheet class, found by scope rather than by name.
 * @returns {SheetClass | null}
 */
export function coreCharacterSheetClass() {
  for (const [id, entry] of Object.entries(characterSheets())) {
    if (!id.startsWith(`${game.system.id}.`)) continue;
    const actions = sheetActions(entry.cls);
    if ((actions["showTweaksDialog"] || actions["generateScores"]) && isSheetClass(entry.cls)) return entry.cls;
  }
  return null;
}

/** Every core action a character can be handed to. */
export const CORE_ACTIONS = Object.freeze({
  mortalWounds: "rollMortalWounds",
  tampering: "rollTamperingWithMortality",
  modifiers: "showModifiersSummary",
  generateScores: "generateScores",
});

/**
 * Open one of the system's character windows for `actor`.
 * @param {keyof typeof CORE_ACTIONS} key
 * @param {{isOwner?: boolean}} actor
 * @returns {boolean} whether the window was reachable
 */
export function openCoreWindow(key, actor) {
  const action = CORE_ACTIONS[key];
  const cls = coreCharacterSheetClass();
  const handler = cls ? sheetActions(cls)[action] : null;
  if (!isHandler(handler)) {
    notifyGuidance("warn", loc("core.unreachable", { what: key }));
    return false;
  }
  try {
    handler.call({ actor, document: actor, isEditable: actor.isOwner }, new Event("click"), null);
    return true;
  } catch (error) {
    console.error(`acks-extras | core window "${key}" failed to open`, error);
    notifyGuidance("warn", loc("core.unreachable", { what: key }));
    return false;
  }
}
