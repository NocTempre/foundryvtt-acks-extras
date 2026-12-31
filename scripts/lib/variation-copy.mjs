// @ts-check
/**
 * An item's variations copied with it.
 */
import { MODULE_ID } from "./constants.mjs";
import { ITEM_FLAGS } from "./item-flags.mjs";
import { variationItemsOf } from "./variation-read.mjs";

/**
 * The plain data of the variations an item holds, for a record that keeps what an item held without the documents.
 * @param {unknown} item
 * @returns {object[]}
 */
export function variationDataOf(item) {
  return variationItemsOf(item).map((v) => v.toObject());
}

/**
 * Create copies of variations (plain data) inside `base`: beside it where it is
 * held by an actor, in the world where it is loose, each flagged `containedIn`
 * at it. A purchase's copy is made from the plain data kept of the variations.
 * @param {Item.Stored} base the item they go inside
 * @param {object[]} rows variation data
 * @returns {Promise<Item[]>} the documents made
 */
export async function createVariationsInside(base, rows) {
  const data = rows.map((/** @type {*} */ row) => {
    /** @type {*} */
    const copy = { ...row, flags: { ...row.flags } };
    delete copy._id;
    copy.flags[MODULE_ID] = { ...copy.flags[MODULE_ID], [ITEM_FLAGS.CONTAINED_IN]: base.id };
    return copy;
  });
  if (!data.length || !base?.id) return [];
  if (base.parent) return (await base.parent.createEmbeddedDocuments("Item", /** @type {*} */ (data))) ?? [];
  return Promise.all(data.map((d) => getDocumentClass("Item").create(d)));
}

/**
 * Arrival data for goods that carry variations: each good gets an id and the
 * variation rows follow it, flagged `containedIn` at that id, so they land in
 * one batch (`deliverItems` with `keepId`) and the planned merge sees the
 * pointers. With no variations the goods come back as they are.
 * @param {object[]} goods plain item data, one entry per document delivered
 * @param {object[]} variations the plain data of the variations each good holds
 * @returns {object[]}
 */
export function withVariations(goods, variations) {
  if (!variations?.length) return goods;
  return goods.flatMap((good) => {
    const _id = foundry.utils.randomID();
    const inside = variations.map((row) => {
      /** @type {*} */
      const copy = structuredClone(row);
      delete copy._id;
      copy.flags = { ...copy.flags, [MODULE_ID]: { ...copy.flags?.[MODULE_ID], [ITEM_FLAGS.CONTAINED_IN]: _id } };
      return copy;
    });
    return [{ ...good, _id }, ...inside];
  });
}

/**
 * Give a copy of an item the variations the original holds. A variation is a
 * document beside its item, so the plain data of an item (`toObject()`) carries
 * none of them: whoever makes a copy from that data calls this with the
 * original and the copy it made, and the copy's own fields, already restated by
 * the variations, are left as they are.
 * @param {Item.Stored} original the item copied from
 * @param {Item.Stored} copy the item made from its data
 * @returns {Promise<Item[]>} the variation documents made
 */
export function copyVariations(original, copy) {
  return createVariationsInside(copy, variationDataOf(original));
}

/** Foundry's Item class, resolved late so this module imports offline. */
const getDocumentClass = (/** @type {*} */ name) => /** @type {*} */ (globalThis).CONFIG?.[name]?.documentClass ?? /** @type {*} */ (globalThis.foundry?.documents)?.[name];
