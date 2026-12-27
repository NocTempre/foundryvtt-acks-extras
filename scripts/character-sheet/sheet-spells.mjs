// @ts-check
/**
 * What the character sheet's Magic group writes to a spell item: a drop on a list's tab, a spell made there, and the
 * presses on a row, a list's study and its levels. FOUNDRY side of `magic/held-lists.mjs`.
 */
import { MODULE_ID, LIST_TABS } from "./constants.mjs";
import { classForActor } from "../classes/registry.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { unset } from "../lib/util.mjs";
import { FLAG_BOOK_ONLY, FLAG_HELD_FOR } from "../magic/constants.mjs";
import { markStudy } from "../magic/daily-study.mjs";
import { bookOnlyToggled, cycledList, listsHeldUnder, spellRead } from "../magic/held-lists.mjs";
import { formPath } from "../magic/spell-forms.mjs";
import { spellDedupeKey } from "../magic/spell-logic.mjs";

const HELD = `flags.${MODULE_ID}.${FLAG_HELD_FOR}`;
const BOOK = `flags.${MODULE_ID}.${FLAG_BOOK_ONLY}`;

/**
 * @typedef {{key: string, label: string, repertoire?: string}} List a class's casting row
 * @typedef {import("../magic/held-lists.mjs").SpellItem & {name: string, type: string, parent?: unknown, update?: (data: object) => Promise<unknown>}} Spell
 * @typedef {Spell & {update: (data: object) => Promise<unknown>}} Owned
 * @typedef {{items: {get: (id: string) => Owned | undefined, filter: (match: (item: Owned) => boolean) => Owned[]}}} Holder
 * @typedef {{actor: Holder, isEditable: boolean, editing: boolean, editSwitch: unknown, changeTab: (tab: string, group: string) => void, render: (options: object) => Promise<unknown>}} Sheet
 * @typedef {Map<string, number>} Levels the spell level each list's tab shows
 */

/**
 * The lists a character's class casts from.
 * @param {unknown} actor
 * @returns {List[]}
 */
function listsOf(actor) {
  const bound = /** @type {{system?: {casting?: List[]}} | null} */ (/** @type {unknown} */ (classForActor(/** @type {never} */ (actor))));
  return (bound?.system?.casting ?? []).filter((t) => t.key);
}

/**
 * The item a control's row names and the list it stands under.
 * @param {unknown} actor
 * @param {unknown} target  the pressed control
 * @returns {{item: Owned | null, key: string | undefined}}
 */
function pressed(actor, target) {
  const control = /** @type {HTMLElement} */ (target);
  const id = control.closest("[data-item-id]")?.getAttribute("data-item-id");
  const item = id ? (/** @type {Holder} */ (actor).items.get(id) ?? null) : null;
  return { item, key: control.closest("[data-tradition]")?.getAttribute("data-tradition") ?? undefined };
}

/**
 * The list a dropped spell is learned for, where it is let go on that list's tab; null for any other drop.
 * @param {unknown} actor
 * @param {unknown} event  the drop
 * @param {unknown} item  what was dropped
 * @returns {string | null}
 */
export function droppedList(actor, event, item) {
  const spell = /** @type {Spell | null | undefined} */ (item);
  const at = /** @type {{target?: {closest?: (selector: string) => HTMLElement | null}}} */ (event).target;
  const key = at?.closest?.(".acks-extras-magic")?.dataset["list"];
  if (spell?.type !== ITEM_TYPE.spell || !key || spell.parent === actor) return null;
  return listsHeldUnder(listsOf(actor), { ...spellRead(spell), heldFor: [] }).some((t) => t.key === key) ? key : null;
}

/**
 * A spell dropped on a list's tab is learned for that list alone: one the character holds for another list is held for both,
 * and one this list holds already adds nothing and says so.
 * @param {unknown} actor
 * @param {unknown} dropped  the spell
 * @param {string} key  the list's
 * @param {() => Promise<unknown>} make  the sheet's own drop
 * @returns {Promise<unknown>}
 */
export async function learnOnList(actor, dropped, key, make) {
  const spell = /** @type {Spell} */ (dropped);
  const lists = listsOf(actor);
  const held = (/** @type {Spell} */ item) => listsHeldUnder(lists, spellRead(item)).map((t) => t.key);
  const same = /** @type {Holder} */ (actor).items.filter((i) => i.type === ITEM_TYPE.spell && spellDedupeKey(i.name) === spellDedupeKey(spell.name));
  const here = same.find((i) => held(i).includes(key));
  if (here) {
    notifyGuidance("info", game.i18n.format("ACKS-CLASSES.sheet.alreadyListed", { name: here.name }));
    return here;
  }
  const [other] = same;
  if (other) return other.update({ [HELD]: [...held(other), key] });
  const made = await make();
  const [item] = /** @type {(Spell | null | undefined)[]} */ ([made].flat());
  if (lists.length > 1) await item?.update?.({ [HELD]: [key] });
  return made;
}

/**
 * What a spell made on a list's tab starts with: the list, and the level open there. Nothing for a control of no list.
 * @param {unknown} actor
 * @param {Levels} levels
 * @param {unknown} target  the pressed control
 * @returns {object}
 */
export function madeForList(actor, levels, target) {
  const key = /** @type {HTMLElement} */ (target).dataset["list"];
  if (!key) return {};
  const list = listsOf(actor).find((t) => t.key === key);
  const level = levels.get(key);
  return { system: { class: [list?.label, key].find(Boolean), ...(level ? { lvl: level } : {}) }, flags: { [MODULE_ID]: { [FLAG_HELD_FOR]: [key] } } };
}

/**
 * A spell row's repertoire toggle, for the list it stands under: a spell in the repertoire is kept in the spell book
 * only, and one kept there goes back, the flag cleared rather than written false.
 * @param {unknown} actor
 * @param {unknown} target
 */
export async function toggleRepertoire(actor, target) {
  const { item, key } = pressed(actor, target);
  if (!item) return;
  await item.update({ [BOOK]: bookOnlyToggled(item, listsOf(actor), key ?? "") ?? unset() });
}

/**
 * Take a spell off the list it stands under, with the form known there; it stays on its others.
 * @param {unknown} actor
 * @param {unknown} target
 */
export async function forgetSpell(actor, target) {
  const { item, key } = pressed(actor, target);
  if (!item || !key) return;
  await item.update({ [HELD]: listsHeldUnder(listsOf(actor), spellRead(item)).map((t) => t.key).filter((k) => k !== key), [formPath(key)]: unset() });
}

/**
 * Send a spell to the next list it stands on, and show it there.
 * @param {unknown} sheet
 * @param {unknown} target
 */
export async function cycleSpell(sheet, target) {
  const shown = /** @type {Sheet} */ (sheet);
  const { item, key } = pressed(shown.actor, target);
  const lists = listsOf(shown.actor);
  const to = item && cycledList(lists, spellRead(item), key ?? "");
  if (!to) return;
  const tab = LIST_TABS[Math.min(lists.findIndex((t) => t.key === to.key), LIST_TABS.length - 1)];
  if (tab) shown.changeTab(tab, "primary");
  // A list the spell leaves hands on the form it was known in.
  const { forms } = spellRead(item);
  const moved = key && forms[key] && !to.heldFor.includes(key) ? { [formPath(key)]: unset(), [formPath(to.key)]: forms[key] } : {};
  await item.update({ [HELD]: to.heldFor, ...moved, ...(Array.isArray(to.bookOnly) ? { [BOOK]: to.bookOnly } : {}) });
}

/**
 * A mark of a list's daily study or prayer.
 * @param {unknown} actor
 * @param {unknown} target
 */
export async function pressStudy(actor, target) {
  const { list: key, mark } = /** @type {HTMLElement} */ (target).dataset;
  const list = listsOf(actor).find((t) => t.key === key);
  if (list) await markStudy(actor, list, mark ?? "");
}

/**
 * A row of a list's levels: show that level's spells alone, or every level's.
 * @param {unknown} sheet
 * @param {Levels} levels
 * @param {unknown} target
 */
export async function showLevel(sheet, levels, target) {
  const row = /** @type {HTMLElement} */ (target);
  levels.set(row.dataset["listOf"] ?? "", Number(row.dataset["index"]));
  const part = row.closest("[data-application-part]")?.getAttribute("data-application-part");
  await /** @type {Sheet} */ (sheet).render({ parts: [part] });
}

/**
 * The switch a sheet's title bar draws.
 * @template T
 * @param {{editSwitch: T}} sheet
 * @returns {T}
 */
export const switchOf = (sheet) => sheet.editSwitch;

/**
 * How the sheet is seen by the Magic group: whether it takes edits, is in edit mode, and the level picked on each list.
 * @param {unknown} sheet
 * @param {Levels} levels
 * @returns {{editable: boolean, editing: boolean, levels: Levels}}
 */
export function seatOf(sheet, levels) {
  const { isEditable, editing } = /** @type {Sheet} */ (sheet);
  return { editable: isEditable, editing, levels };
}
