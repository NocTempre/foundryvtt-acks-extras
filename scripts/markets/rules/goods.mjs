/**
 * Item-level facts the goods market reads off an item's own data: the markets
 * flag bag, the masterwork gate, the magic-item basis, and the cap verdict.
 * Pure module — plain item data in, plain answers out, so the catalog, the
 * purchase and import paths, and the tests all read an item the same way.
 */
import { MODULE_ID, ITEM_FLAG } from "../constants.mjs";
import { FLAG_TEMPLATE_PART } from "../../classes/constants.mjs";
import { isMagical } from "../../lib/item-model.mjs";
import { variationsAmong } from "../../equipment/variation-items.mjs";
import { familyOf } from "../../equipment/variations.mjs";

/** The markets flag bag on plain item data ({magic, apparentValueGp, identified…}). */
export const marketsFlagOf = (itemData) => itemData?.flags?.[MODULE_ID]?.[ITEM_FLAG] ?? {};

/**
 * Masterwork gear is Judge-gated (RR §IV.6). Three readers, most specific
 * first: the markets flag's explicit override, a `masterwork.*` variation the
 * item holds, then the item's name. A held variation is a document beside the
 * item, which plain item data does not carry, so the caller passes what the
 * item holds (documents or plain data; whatever is not a variation is ignored).
 * @param {object} itemData the item's plain data
 * @param {Array<object>} [contents] the items stored inside it
 */
export function isMasterwork(itemData, contents = []) {
  const explicit = marketsFlagOf(itemData).masterwork;
  if (explicit != null) return Boolean(explicit);
  if (variationsAmong(contents).some((v) => familyOf(v.system?.key) === "masterwork")) return true;
  return /masterwork/i.test(String(itemData?.name ?? ""));
}

/**
 * A class template's own copy of a good — a starting-kit skin carrying the
 * printed descriptor over its base (a described sword over Sword), or any other
 * template part. Never a catalogue good: the market lists the base it was
 * skinned from, so one shop item is not listed once per descriptor.
 */
export function isTemplateCopy(itemData) {
  const bag = itemData?.flags?.[MODULE_ID];
  return Boolean(bag?.skin || bag?.[FLAG_TEMPLATE_PART]);
}

/**
 * Whether an item trades as magic-item stock, and the base cost its
 * availability band and price read: the item's listed price (`system.cost`,
 * the one store of a magic item's worth), or `costGp` where the caller reads
 * the cost as its seat sees it. A mundane item reports a zero base. Magic is
 * `isMagical`, read alike on a document or plain data.
 * @param {object} itemData
 * @param {number} [costGp]  the cost the base is; omitted, the item's own `system.cost`
 * @returns {{magic: boolean, baseGp: number}}
 */
export function magicBasisOf(itemData, costGp = itemData?.system?.cost) {
  if (!isMagical(itemData)) return { magic: false, baseGp: 0 };
  return { magic: true, baseGp: Number(costGp ?? 0) };
}

/**
 * How a requested quantity stands against the room left: `ok` (fits), `waived`
 * (over, but the world does not enforce caps) or `exceeded` (over, enforced).
 * @param {{qty: number, remaining: number, enforce: boolean}} o
 * @returns {"ok"|"waived"|"exceeded"}
 */
export function capVerdict({ qty, remaining, enforce }) {
  if (qty <= remaining) return "ok";
  return enforce ? "exceeded" : "waived";
}
