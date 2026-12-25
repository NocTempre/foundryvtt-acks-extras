// @ts-check
/**
 * The presses of the rows `regard.mjs` answers, shared by every sheet that
 * draws them. Each is called with the sheet as `this`; the nearest `data-key`
 * names the row and the nearest `data-item-id` the stored relationship.
 */
import { docOf } from "../lib/util.mjs";
import { openMoraleViaInfluence } from "../henchmen/integrations/influence.mjs";
import { addFavor, settleFavor, strikeFavor } from "./favors.mjs";

/** @typedef {import("./favors.mjs").Relationship} Relationship */
/** @typedef {{document: {items?: {get: (id: string) => Relationship|undefined}, sheet?: unknown}, render: () => unknown}} Sheet */

/**
 * Which rows stand open, by the window that shows them.
 * @type {WeakMap<object, Set<string>>}
 */
const OPEN = new WeakMap();

/**
 * The keys of a window's open rows.
 * @param {object} sheet
 * @returns {Set<string>}
 */
export function openRows(sheet) {
  const kept = OPEN.get(sheet) ?? new Set();
  OPEN.set(sheet, kept);
  return kept;
}

const attr = (/** @type {HTMLElement} */ target, /** @type {string} */ name) => target.closest(`[${name}]`)?.getAttribute(name) ?? "";

/**
 * The relationship a press belongs to: the sheet's own item, or the row's on the sheet's actor.
 * @param {Sheet} sheet
 * @param {HTMLElement} target
 */
const itemOf = ({ document: doc }, target) => (doc.items ? doc.items.get(attr(target, "data-item-id")) : /** @type {Relationship} */ (/** @type {unknown} */ (doc)));

/** @typedef {(this: Sheet, event: Event, target: HTMLElement) => unknown} Press */

/**
 * The presses that write a relationship's favors.
 * @type {Record<string, Press>}
 */
export const FAVOR_ACTIONS = {
  favorAdd(_event, target) {
    return addFavor(itemOf(this, target));
  },
  favorSettle(_event, target) {
    return settleFavor(itemOf(this, target), Number(attr(target, "data-favor")));
  },
  favorStrike(_event, target) {
    return strikeFavor(itemOf(this, target), Number(attr(target, "data-favor")));
  },
};

/**
 * The presses that only look or open a page, live on a sheet the viewer cannot edit.
 * @type {Record<string, Press>}
 */
export const REGARD_VIEW_ACTIONS = {
  regardToggle(_event, target) {
    const open = openRows(this);
    const key = attr(target, "data-key");
    if (!open.delete(key)) open.add(key);
    this.render();
  },
  regardOpen(_event, target) {
    /** @type {{sheet?: {render: (force: boolean) => unknown}}|null} */ (docOf(attr(target, "data-uuid")))?.sheet?.render(true);
  },
  regardMorale(_event, target) {
    openMoraleViaInfluence(docOf(attr(target, "data-uuid")));
  },
  regardInfluence(_event, target) {
    /** @type {{acksExtras: {influence: {open: (actor: unknown, options: object) => unknown}}}} */ (/** @type {unknown} */ (globalThis)).acksExtras.influence.open(this.document, { targetActor: docOf(attr(target, "data-uuid")) });
  },
};
