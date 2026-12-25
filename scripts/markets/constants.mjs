/**
 * Shared constants for the markets feature. Pure module — importable from
 * Node tooling and tests.
 */
import { MODULE_ID } from "../lib/constants.mjs";
export { MODULE_ID };

/** i18n root for this feature's keys in lang/en.json. */
export const LANG = "ACKS-MARKETS";

/**
 * Book-table document ids this feature reads, matching the `expectTables`
 * declarations in module.mjs. The `availability` doc is shared with henchmen;
 * only ids no other feature owns belong here.
 */
export const RULEDATA = Object.freeze(["mercantile", "magicItems", "construction", "demand"]);

/** Flag scope on Item documents holding this feature's per-item state. */
export const ITEM_FLAG = "markets";

/** The Item sub-type a merchandise definition is: one good in the trade catalogue. */
export const MERCHANDISE_TYPE = `${MODULE_ID}.merchandise`;

/** The Item sub-type a market report is: what one character believes about one market's demand. */
export const REPORT_TYPE = `${MODULE_ID}.marketReport`;

/** The Item sub-type a steady trade route is: the markets it joins and the goods it carries, held by the venturer who works it. */
export const ROUTE_TYPE = `${MODULE_ID}.tradeRoute`;

/** Item sub-type of a trading venture: who owns it, who runs it, and its months. */
export const VENTURE_TYPE = `${MODULE_ID}.venture`;

/** The world setting holding the uuid of the actor that houses every trade Item. */
export const TRADE_HOUSE_SETTING = "marketsTradeHouse";

/** The world setting listing the sources the shop leaves out (rules/sources.mjs). */
export const CATALOG_EXCLUDED_SETTING = "marketsCatalogExcluded";

/** The world setting listing the Judge's library shelves the Judge has ticked into the shop (rules/sources.mjs). */
export const CATALOG_JUDGE_INCLUDED_SETTING = "marketsCatalogJudgeIncluded";

/** The actor flag the Trader chip sets to mark a character a trader (`flags["acks-extras"].markets.trader`). */
export const TRADER_FLAG = "trader";

/** The vehicle flag that remembers how its owner last stabled it at a gate (`flags["acks-extras"].markets.stabledAs`). */
export const STABLED_FLAG = "stabledAs";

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
