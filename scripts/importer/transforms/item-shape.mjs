// @ts-check
/**
 * Stage 2 transform: what an adventure's item is beside its prose, as its row
 * states it: where it is worn (`meta.slot`), whether it is a magic item
 * (`meta.magic`), and its price at a stated position (`statedFigures`). It
 * opens no book and matches no word.
 */
import { figureTexts, readStatedFigures } from "../text-spans.mjs";

/** @typedef {{meta?: {slot?: string, magic?: boolean}, statedFigures?: object}} Stated */

/** The cookbook ids of the items whose rows state their shape. */
const STATED_ITEMS = new Set([
  "oys.item1", "oys.item2", "oys.item3", "oys.item4", "oys.item5", "oys.item6", "oys.item7",
  "oys.item8", "oys.item9", "oys.item10", "oys.item11", "oys.item12", "oys.item13", "oys.item14",
  "ax3.item1", "ax3.item2", "ax3.item3", "ax3.item4", "ax3.item5", "ax3.item6", "ax3.item7",
  "ax6.item1", "ax6.item2", "ax6.item3", "ax6.item4", "ax6.item5", "ax6.item6",
]);

/**
 * What a listed item's row leaves unstated; null for an item not listed here.
 * @param {string} id
 * @param {Stated} entry
 * @returns {string[]|null}
 */
export function itemShapeProblems(id, { meta }) {
  if (!STATED_ITEMS.has(id)) return null;
  return [...(typeof meta?.slot === "string" ? [] : ["meta.slot is not stated"]), ...(typeof meta?.magic === "boolean" ? [] : ["meta.magic is not stated"])];
}

/**
 * A listed item's shape, or null for an item not listed.
 * @param {unknown} id
 * @param {unknown} entry the cookbook entry
 * @param {unknown} node the executed node
 * @returns {{slot: string|null, cost: number|null, magic: boolean}|null}
 */
export function statedItemShape(id, entry, node) {
  if (!STATED_ITEMS.has(String(id))) return null;
  const { meta = {}, statedFigures } = /** @type {Stated} */ (entry);
  const { cost = null } = readStatedFigures(statedFigures, ...figureTexts(/** @type {{fields?: object}} */ (node).fields));
  return { slot: meta.slot === "none" ? null : (meta.slot ?? null), cost, magic: meta.magic === true };
}
