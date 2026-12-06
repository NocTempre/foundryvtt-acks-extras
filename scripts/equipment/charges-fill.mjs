/**
 * An item's charges as a store of partial stacks, registered with
 * [lib/stack-fill.mjs](../lib/stack-fill.mjs). The count is the system's own
 * `system.charges {value, max}` on its plain item, so what is left reads against
 * the item's stated maximum and no size is stated here. A charge is never
 * pooled: two wands do not pour into one.
 */
import { isMagical, magicKnowledge } from "../lib/item-model.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";

/** A figure from the charge fields: a number, never below none. */
const figure = (n) => Math.max(0, Number(n) || 0);

/**
 * Whether the players are told the item's charges: a magical item hides them
 * until it is identified in full (JJ ch. 4), since a partial identification
 * says the item is magic and nothing of its particulars. A property of the item,
 * not of the viewer; an item that is not magical hides nothing.
 * @param {object} item an Item document or plain item data
 * @returns {boolean}
 */
export function chargesHidden(item) {
  return isMagical(item) && (chargesUnseen(item) || magicKnowledge(item).identified !== "full");
}

/**
 * Whether the players are not told the item counts charges at all: a magical
 * item they are not told is magic (undetected), whose Use… would say so. A
 * property of the item, not of the viewer.
 * @param {object} item an Item document or plain item data
 * @returns {boolean}
 */
export function chargesUnseen(item) {
  return isMagical(item) && !magicKnowledge(item).detected;
}

/**
 * The charges source. It claims the system's plain item with a stated maximum
 * above none; an item with charges left and no maximum is not counted, since
 * there is nothing for the left to read against. A spent item reads 0 of its
 * maximum, and a figure left above the maximum raises the maximum it reads.
 * @type {import("../lib/stack-fill.mjs").FillSource}
 */
export const chargesFillSource = Object.freeze({
  id: "charges",
  claims: (item) => item?.type === ITEM_TYPE.item && figure(item.system?.charges?.max) > 0,
  read(item) {
    const left = figure(item.system.charges.value);
    const of = Math.max(figure(item.system.charges.max), left);
    return { left, of, unit: "charges", per: of, bundles: 1, from: "hand", blind: chargesHidden(item), unseen: chargesUnseen(item) };
  },
  async spend(item, n) {
    const left = Math.max(0, figure(item.system.charges.value) - n);
    await item.update({ "system.charges.value": left });
    return left;
  },
  pool: null,
});
