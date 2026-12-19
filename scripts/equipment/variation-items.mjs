/* global game, ui */
import { MODULE_ID, ITEM_FLAGS, VARIATION_ITEM_TYPE } from "./constants.mjs";
import { containedIn, contentsIn, siblingsOf } from "../lib/item-model.mjs";
import { addRefusal, entryOf, definitionFrom, familyOf } from "./variations.mjs";
import { BASE_TYPE_FLAG, baseTypeAllowed, baseTypeOf, baseTypeWrite } from "./base-types.mjs";
import { unset } from "../lib/util.mjs";
import { inferBaseType } from "./base-type-infer.mjs";
import { recomputeItemFields, scavengedOf } from "./properties.mjs";
import { SILVER } from "./config.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { silverOf } from "../lib/damage-type.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";

/**
 * Variations as CONTENTS: applying one puts a variation Item in the same
 * collection as the item it changes, flagged `containedIn` at it (the relation
 * `containers.mjs` uses for gear in a pack). The write here shares that flag
 * and not `storeIn`'s capacity, lock or unequip checks. See
 * docs/equipment/DECISIONS.md, "A variation is a document, and applying it is
 * putting it inside".
 */

/* The reads below are function DECLARATIONS, not arrows. `properties.mjs`
 * imports them and this file imports its `recomputeItemFields`, so the two
 * modules are a cycle; a hoisted declaration is defined whichever one the
 * loader reaches first, where a `const` would depend on the order. */

/** Is this document a variation? */
export function isVariationItem(item) {
  return item?.type === VARIATION_ITEM_TYPE;
}

/** The variations among some items, documents or plain data alike. */
export function variationsAmong(items) {
  return [...(items ?? [])].filter(isVariationItem);
}

/** The variations applied to an item, in the order they were put on. */
export function variationItemsOf(item) {
  return variationsAmong(contentsIn(item));
}

/**
 * The plain data of the variations an item holds, for a record that keeps what an item held without the documents.
 * @param {unknown} item
 * @returns {object[]}
 */
export function variationDataOf(item) {
  return variationItemsOf(item).map((v) => v.toObject());
}

/**
 * The variations of every item in a collection, grouped by the id of the item
 * they are applied to: one pass for a caller that asks about many items.
 * @returns {Map<string, Item[]>}
 */
export function variationsByBase(collection) {
  const byBase = new Map();
  for (const v of variationsAmong(collection)) {
    const base = containedIn(v);
    if (base) byBase.set(base, [...(byBase.get(base) ?? []), v]);
  }
  return byBase;
}

/** May this seat see the variation? The Judge sees all, a player none that is concealed. */
export function seenByUser(variation) {
  return Boolean(game.user?.isGM) || !variation?.system?.hidden;
}

/**
 * The variations of an item that this seat may see. Every display of what an
 * item holds reads this, so a concealed one is named nowhere a player looks.
 */
export function visibleVariationsOf(item) {
  return variationItemsOf(item).filter(seenByUser);
}

/** The variations a reader asks for: all of them, or only the ones this seat may see (`seenOnly`). */
export function variationsFor(item, { seenOnly = false } = {}) {
  return seenOnly ? visibleVariationsOf(item) : variationItemsOf(item);
}

/** The item a variation is applied to, or null if it is loose. */
export function baseItemOf(variation) {
  const id = containedIn(variation);
  if (!id) return null;
  return siblingsOf(variation)?.get?.(id) ?? siblingsOf(variation)?.find?.((i) => i.id === id) ?? null;
}

/**
 * The base type of a live item: what it declares (the `baseType` flag, or
 * core's clothing subtype), else the guess from its document type and name.
 * The importer writes no flag, so the guess answers for every imported item
 * and for any a Judge has not declared.
 */
export const itemBaseType = (item) => baseTypeOf(item, { infer: inferBaseType });

/**
 * Declare what an item IS, or clear the declaration with a falsy `baseType`.
 * Clothing is core's subtype; every other base type is the flag. Refused (false, with a warning) where the base type is not allowed on the
 * item's document type.
 */
export async function setBaseType(item, baseType) {
  if (baseType && !baseTypeAllowed(baseType, item?.type)) {
    notifyFault("warn", game.i18n.format("ACKS-EQUIPMENT.variations.badBaseType", { type: baseType }));
    return false;
  }
  const write = baseTypeWrite(item, baseType);
  const updates = { [`flags.${MODULE_ID}.${BASE_TYPE_FLAG}`]: write.baseType ?? unset() };
  if (write.subtype) updates["system.subtype"] = write.subtype;
  await item.update(updates);
  return true;
}

/**
 * Why this variation may not go on this item, or null if it may. The family
 * and base-type rules are `addRefusal`'s; a flag-held family refuses first,
 * and so does a silver plating on a weapon the system already marks silver.
 * `without` lists held variations to treat as already taken off, for a swap
 * that is checked before the old one goes.
 */
export function applyRefusal(base, variation, { without = [] } = {}) {
  if (!base || !isVariationItem(variation)) return { reason: "unknownVariation" };
  if (base.id === variation.id) return { reason: "selfContained" };
  const held = legacyFamily(base, familyOf(variation.system?.key));
  if (held) return { reason: "legacyClash", key: held };
  const there = variationItemsOf(base).filter((v) => !without.includes(v));
  const refusal = addRefusal(there.map(entryOf), definitionFrom(variation), {
    baseType: itemBaseType(base),
    define: (key) => definitionFrom(there.find((v) => v.system?.key === key)),
  });
  if (refusal) return refusal;
  return isPlating(variation) && base.type === ITEM_TYPE.weapon && silverOf(base) ? { reason: "alreadySilver" } : null;
}

/**
 * The families the item's flag layers speak for, and what they hold.
 * `layerDeltas` sums flags and variations together, so a flag owns its family
 * and a variation of it is refused. See docs/equipment/DECISIONS.md, "A
 * variation is a document, and applying it is putting it inside".
 *
 * @returns {string|null} what the flag holds, for the refusal to quote
 */
function legacyFamily(base, family) {
  switch (family) {
    case "condition":
      return scavengedOf(base) ? "scavenged" : null;
    case "form":
      return base?.getFlag?.(MODULE_ID, ITEM_FLAGS.SHIELD_VARIANT) ?? null;
    default:
      return null;
  }
}

/**
 * Put a variation on an item. The source is COPIED unless `move` is set, so a
 * compendium variation stays published and the item holds its own.
 *
 * @param base the item being changed
 * @param source a variation Item, from anywhere
 * @param {object} [opts]
 * @param {boolean} [opts.move] take the source rather than copying it
 * @returns {Promise<Item|null>} the applied variation, or null if refused
 */
export async function applyVariation(base, source, { move = false } = {}) {
  const refusal = applyRefusal(base, source);
  if (refusal) return warnRefusal(refusal, source);

  // A moved variation leaves the item it was on, which restates its fields too.
  const from = move ? baseItemOf(source) : null;
  const inPlace = move && siblingsOf(source) === siblingsOf(base);
  let applied;
  if (inPlace) {
    await source.update({ [`flags.${MODULE_ID}.${ITEM_FLAGS.CONTAINED_IN}`]: base.id });
    applied = source;
  } else {
    [applied = null] = await createVariationsInside(base, [source.toObject()]);
    if (move && source.isOwner) await source.delete();
  }
  // A plating is core's silver on a weapon for as long as it is held.
  if (isPlating(source)) {
    await markSilver(base, true);
    if (from && from.id !== base.id) await markSilver(from, false);
  }
  await recomputeItemFields(base);
  if (from && from.id !== base.id) await recomputeItemFields(from);
  return applied ?? null;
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
  const data = rows.map((row) => {
    const copy = { ...row, flags: { ...row.flags } };
    delete copy._id;
    copy.flags[MODULE_ID] = { ...copy.flags[MODULE_ID], [ITEM_FLAGS.CONTAINED_IN]: base.id };
    return copy;
  });
  if (!data.length || !base?.id) return [];
  if (base.parent) return (await base.parent.createEmbeddedDocuments("Item", data)) ?? [];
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

/** Tell the Judge why a variation was refused, and answer null. */
function warnRefusal(refusal, source) {
  notifyGuidance("warn",
    game.i18n.format(`ACKS-EQUIPMENT.variations.refuse.${refusal.reason}`, {
      key: refusal.key ?? source?.system?.key ?? source?.name ?? "",
    }),
  );
  return null;
}

/** Is this variation the silver plating? */
const isPlating = (variation) => variation?.system?.key === SILVER.variation;

/** Write core's silver field on a weapon, which is what lib's defence stage reads; any other item has no such field. */
async function markSilver(item, on) {
  if (item?.type === ITEM_TYPE.weapon) await item.update?.({ "system.special.silver": on });
}

/**
 * Put `source` on an item in the place of whatever it holds of `family`, or
 * only take the family's variations off when `source` is null. The swap is
 * checked first, so a refusal leaves what the item held.
 * @returns {Promise<Item|null|boolean>} the applied variation, null if refused, true after a bare removal
 */
export async function replaceFamily(base, family, source) {
  const held = variationItemsOf(base).filter((v) => familyOf(v.system?.key) === family);
  if (source) {
    const refusal = applyRefusal(base, source, { without: held });
    if (refusal) return warnRefusal(refusal, source);
  }
  for (const v of held) await v.delete();
  if (!source) {
    await recomputeItemFields(base);
    return true;
  }
  return applyVariation(base, source);
}

/** Take a variation off, deleting the document it is. */
export async function removeVariation(variation) {
  const base = baseItemOf(variation);
  await variation.delete();
  if (base && isPlating(variation)) await markSilver(base, false);
  if (base) await recomputeItemFields(base);
  return true;
}

/**
 * Edit one in place, then recompute the base item.
 */
export async function updateVariation(variation, patch = {}) {
  await variation.update(patch);
  const base = baseItemOf(variation);
  if (base) await recomputeItemFields(base);
  return true;
}

/**
 * Show one to the players: the variation stops being hidden. What the item's
 * magic reveals is the markets identification ladder, not this.
 */
export const revealVariation = (variation) => updateVariation(variation, { "system.hidden": false });

/**
 * Hide a variation from the players (the reverse of `revealVariation`).
 */
export const concealVariation = (variation) => updateVariation(variation, { "system.hidden": true });

/** Foundry's Item class, resolved late so this module imports offline. */
const getDocumentClass = (name) => globalThis.CONFIG?.[name]?.documentClass ?? globalThis.foundry?.documents?.[name];
