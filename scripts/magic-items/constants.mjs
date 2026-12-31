/**
 * Names this feature owns.
 */
import { MODULE_ID } from "../lib/constants.mjs";
export { MODULE_ID };

/** Lang root for this feature's own keys. */
export const LANG_PREFIX = "ACKS-MAGICITEMS";

/** The roller window's template. */
export const ROLLER_TEMPLATE = `modules/${MODULE_ID}/templates/magic-items/roll-dialog.hbs`;

/** The styles a roll offers: the classic chain, and the heroic and gritty rarity lists. */
export const STYLES = Object.freeze(["classic", "heroic", "gritty"]);

/** The registry document the item-generation tables are read into. */
export { MAGIC_ITEM_DOC_ID as MAGIC_ITEM_DOC } from "../lib/rules/table-ids.mjs";

/** The `services` contract name the roll is offered under (docs/lib/API.md). */
export const MAGIC_ITEM_ROLL_CONTRACT = "magic-item-roll";

/**
 * The `services` contract that answers a cookbook entry id with the document the
 * importer made of it (docs/lib/API.md). The importer provides it; this feature
 * only asks, and nothing here names the importer.
 */
export const COOKBOOK_ITEMS_CONTRACT = "cookbook-items";
