/**
 * Ammunition's store of partial stacks, registered with
 * [lib/stack-fill.mjs](../lib/stack-fill.mjs): a quiver of arrows, a bag of
 * sling stones. The count is the row's quantity (`ammo.mjs` `roundsOf`), and
 * what one bundle holds is the item's own `gear.per`, so a stack reads full
 * against the bundles it holds and no size is stated here.
 */
import { bundleSizeOf, isCurrency, stackCountOf } from "../lib/item-model.mjs";
import { MODULE_ID } from "./constants.mjs";
import { addRounds, consumeItem, roundsOf } from "./ammo.mjs";
import { bundledAmmoCount } from "./config.mjs";

/**
 * Where an ammunition stack's bundle size came from, as far as the item shows:
 * its own name states it (the stated count `declareBundleOnCreate` writes), the
 * importer made the entry, or neither and so it was set on the item sheet.
 */
function bundleSource(item, per) {
  if (bundledAmmoCount(item?.name) === per) return "name";
  const flags = item?.flags?.[MODULE_ID] ?? {};
  return flags.cookbook || flags.skin ? "import" : "hand";
}

/**
 * The ammunition source. It claims a stack that carries a quantity and a bundle
 * size above one (`gearOf(item).per`); coin is never one. An empty stack reads
 * one bundle wide, so a quiver at none shows as 0 of a bundle and not as no
 * stack at all.
 * @type {import("../lib/stack-fill.mjs").FillSource}
 */
export const ammoFillSource = Object.freeze({
  id: "ammunition",
  claims: (item) => !isCurrency(item) && stackCountOf(item) != null && bundleSizeOf(item) > 1,
  read(item) {
    const per = bundleSizeOf(item);
    const left = Math.max(0, roundsOf(item));
    const bundles = Math.max(1, Math.ceil(left / per));
    return { left, of: per * bundles, unit: "count", per, bundles, from: bundleSource(item, per) };
  },
  spend: (item, n) => consumeItem(item, n),
  pool: (item, n) => addRounds(item, n),
});
