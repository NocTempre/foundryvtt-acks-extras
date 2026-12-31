// @ts-check
/**
 * The flag a market keeps on an item, and the hooks the markets fire.
 */

/** Flag scope on Item documents holding this feature's per-item state. */
export const ITEM_FLAG = "markets";

/** camelCased module id — the namespace custom hooks fire under (TOOLCHAIN §5b). */
const NAMESPACE = "acksExtras";

/** Custom hooks fired by this feature. */
export const HOOKS = Object.freeze({
  PURCHASED: `${NAMESPACE}.marketPurchased`,
  SOLD: `${NAMESPACE}.marketSold`,
  IMPORT_ORDERED: `${NAMESPACE}.marketImportOrdered`,
  IMPORT_RESOLVED: `${NAMESPACE}.marketImportResolved`,
  IDENTIFIED: `${NAMESPACE}.itemIdentified`,
  GATE_QUOTE: `${NAMESPACE}.marketGateQuote`,
});
