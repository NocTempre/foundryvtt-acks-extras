/**
 * Item-level facts the goods market reads off an item's own data: the markets
 * flag bag, the masterwork gate, the magic-item basis, and the cap verdict.
 * Pure module — plain item data in, plain answers out, so the catalog, the
 * purchase and import paths, and the tests all read an item the same way.
 */
import { MODULE_ID, ITEM_FLAG } from "../constants.mjs";
import { ITEM_FLAGS } from "../../equipment/constants.mjs";
import { FLAG_TEMPLATE_PART } from "../../classes/constants.mjs";
import { isMagical } from "../../lib/item-model.mjs";

/** The markets flag bag on plain item data ({magic, apparentValueGp, identified…}). */
export const marketsFlagOf = (itemData) => itemData?.flags?.[MODULE_ID]?.[ITEM_FLAG] ?? {};

/**
 * Masterwork gear is Judge-gated (RR §IV.6). Three readers, most specific
 * first: the markets flag's explicit override, the equipment sheet's
 * masterwork tier (any tier but "none"), then the item's name.
 */
export function isMasterwork(itemData) {
  const explicit = marketsFlagOf(itemData).masterwork;
  if (explicit != null) return !!explicit;
  const tier = itemData?.flags?.[MODULE_ID]?.[ITEM_FLAGS.MASTERWORK]?.tier;
  if (tier && tier !== "none") return true;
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
  return !!(bag?.skin || bag?.[FLAG_TEMPLATE_PART]);
}

/**
 * Whether an item trades as magic-item stock, and the base cost its
 * availability band and price read (the flag's `baseCostGp`, else the item's
 * own cost). A mundane item reports a zero base. Magic is `isMagical`: given
 * an item document it counts a magical variation applied to it, given plain
 * data it reads the flag alone.
 * @returns {{magic: boolean, baseGp: number}}
 */
export function magicBasisOf(itemData) {
  if (!isMagical(itemData)) return { magic: false, baseGp: 0 };
  return { magic: true, baseGp: Number(marketsFlagOf(itemData).baseCostGp ?? itemData?.system?.cost ?? 0) };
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
