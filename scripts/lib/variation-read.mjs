// @ts-check
/**
 * The variation items an item holds, as they stand on it and as this user sees them.
 */
import { VARIATION_TYPE as VARIATION_ITEM_TYPE } from "./constants.mjs";
import { contentsIn } from "./item-model.mjs";

/**
 * Is this document a variation?
 * @param {*} item
 */
export function isVariationItem(item) {
  return item?.type === VARIATION_ITEM_TYPE;
}

/**
 * The variations among some items, documents or plain data alike.
 * @param {*} items
 */
export function variationsAmong(items) {
  return [...(items ?? [])].filter(isVariationItem);
}

/**
 * The variations applied to an item, in the order they were put on.
 * @param {*} item
 */
export function variationItemsOf(item) {
  return variationsAmong(contentsIn(item));
}

/**
 * May this seat see the variation? The Judge sees all, a player none that is concealed.
 * @param {*} variation
 */
export function seenByUser(variation) {
  return Boolean(game.user?.isGM) || !variation?.system?.hidden;
}

/**
 * The variations of an item that this seat may see. Every display of what an
 * item holds reads this, so a concealed one is named nowhere a player looks.
 * @param {*} item
 */
export function visibleVariationsOf(item) {
  return variationItemsOf(item).filter(seenByUser);
}

/**
 * The variations a reader asks for: all of them, or only the ones this seat may see (`seenOnly`).
 * @param {*} item
 */
export function variationsFor(item, { seenOnly = false } = {}) {
  return seenOnly ? visibleVariationsOf(item) : variationItemsOf(item);
}
