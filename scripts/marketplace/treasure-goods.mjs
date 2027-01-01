// @ts-check
/**
 * Goods found in a hoard are goods, not their price in coin.
 *
 * A card the module deals for a special treasure states a worth and holds no
 * item, so claiming it mints coin. As such a card is made, this puts the lot
 * on it as an item (one, worth the whole lot, so the party's shares come out
 * the same) and the item unpacks into its stack when it reaches a character, a
 * vehicle or a store. A pot already dealt is left as it was.
 */
import { automated } from "../lib/automations.mjs";
import { merchandiseFor } from "../markets/engine/merchandise.mjs";
import { MODULE_ID } from "./constants.mjs";
import { SWITCHES, getSetting } from "./settings.mjs";
import { stackOf } from "./treasure-goods-logic.mjs";

const STACK = "treasureStack";
const CRATE = "icons/containers/bags/sack-simple-leather-brown.webp";
const THING = "icons/containers/chest/chest-worn-oak-tan.webp";

/**
 *
 */
export function registerTreasureGoods() {
  Hooks.on("preCreateCard", automated("marketplaceTreasureGoods", (/** @type {any} */ card) => {
    const truth = card.flags?.[MODULE_ID]?.card;
    if (!getSetting(SWITCHES.treasureGoods) || truth?.pool !== "special" || truth.source?.data || truth.coin || !(truth.valueGp > 0)) return;
    const { label, valueGp, weight6 } = truth;
    const stack = stackOf({ label, valueGp, weight6 }, /** @type {any} */ (merchandiseFor));
    const data = {
      name: stack.name,
      type: "item",
      img: stack.key ? CRATE : THING,
      system: { quantity: 1, cost: valueGp, weight6, description: `<p>${foundry.utils.escapeHTML(label)}</p>` },
      flags: {
        [MODULE_ID]: {
          [STACK]: stack,
          // What the lot was worth when found has been counted as treasure, so a sale's profit is only what it brings above that.
          ...(stack.key ? { markets: { merchandise: true, category: stack.key, boughtCp: Math.round(stack.cost * 100) } } : {}),
        },
      },
    };
    card.updateSource({ flags: { [MODULE_ID]: { card: { ...truth, source: { uuid: null, data }, valueGp: null } } } });
  }));

  Hooks.on("preCreateItem", automated("marketplaceTreasureGoods", (/** @type {any} */ item) => {
    const stack = item.flags?.[MODULE_ID]?.[STACK];
    if (!stack || item.parent?.documentName !== "Actor" || item.flags?.[MODULE_ID]?.disguise) return;
    // Identical lots claimed together arrive as one row that counts them.
    const lots = Math.max(1, Number(item.system?.quantity) || 1);
    item.updateSource({ name: stack.name, system: { quantity: stack.quantity * lots, cost: stack.cost, weight6: stack.weight6 }, flags: { [MODULE_ID]: { [STACK]: null } } });
  }));
}
