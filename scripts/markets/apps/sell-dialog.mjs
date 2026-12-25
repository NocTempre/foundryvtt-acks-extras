/* global game, ui, foundry */
/**
 * The sale question — sell one carried item at a market: quantity (stacks only)
 * and, for the GM, the merchant's Bargaining profile. Shows the sale
 * estimate; the engine re-derives everything on submit.
 */
import { MODULE_ID, LANG } from "../constants.mjs";
import { performSell, salePlan, demandStepsFor, categoryOf, availabilityFor } from "../engine/trade.mjs";
import { refusalText, availabilityText } from "../engine/refusal.mjs";
import { toGp } from "../rules/pricing.mjs";
import { costSeenBy } from "../../equipment/properties.mjs";
import { magicKnowledge, stackCountOf } from "../../lib/item-model.mjs";
import { offersCount } from "../../lib/storage-logic.mjs";
import { askMarketForm } from "./market-form.mjs";
import { termsFields, termsTyped } from "./terms-fields.mjs";
import { ensureMarketClass } from "../../henchmen/rules/availability.mjs";
import { marketSets } from "../rules.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { bindTreasure, treasureContext, treasureTyped } from "./treasure-form.mjs";
import { sceneOf } from "../../lib/scene-art.mjs";

/** What the sale template renders: the item as this seat sees it, the estimate and the availability line. */
function saleContext(location, seller, item) {
  const shown = /** @type {{name: string, img: string}} */ (item);
  const { uuid, name } = /** @type {{uuid: string, name: string}} */ (seller);
  const itemData = item.toObject();
  const goods = location.system.market.goods;
  // The seat's own reading of the price: the preview and the payout (`performSell`) both price at it.
  const costGp = costSeenBy(item, { gm: game.user.isGM });
  const plan = salePlan(itemData, { demandSteps: demandStepsFor(goods, categoryOf(itemData)), costGp });
  // "Apparent value (unidentified)" says the item is magic, so a player whose
  // item is undetected reads the ordinary basis; the figure is the same.
  const undetected = plan.basis === "apparent" && !game.user.isGM && !magicKnowledge(item).known;
  const avail = availabilityFor(location, {
    itemName: item.name,
    costGp: plan.bandValueGp,
    trader: seller,
    direction: "sold",
    magic: plan.magic,
    magicBaseGp: plan.bandValueGp,
  });
  return {
    isGM: game.user.isGM,
    seller: { uuid, name },
    item: { name: shown.name, img: shown.img, costGp },
    previewGp: toGp(plan.unitCp),
    terms: termsFields(seller, plan.missing ? null : toGp(plan.unitCp), `${LANG}.terms.unitTip`),
    basis: game.i18n.localize(`${LANG}.sale.basis.${undetected ? "base" : plan.basis}`),
    stackable: offersCount(itemData),
    carried: stackCountOf(itemData) || 1,
    availability: availabilityText(avail),
    treasure: treasureContext(location, seller, { item: itemData, unitGp: plan.missing ? null : toGp(plan.unitCp), valueGp: plan.bandValueGp }),
  };
}

/** Ask how many of `seller`'s embedded `item` to sell at `location`, and sell them on the answer. */
export async function openSellDialog(location, seller, item) {
  await Promise.all([ensureMarketClass(location), marketSets.trade.load()]);
  const context = saleContext(location, seller, item);
  const title = game.i18n.format(`${LANG}.sale.title`, { name: item.name, location: location.name });
  const data = await askMarketForm({
    title,
    template: `modules/${MODULE_ID}/templates/markets/sell-dialog.hbs`,
    context: { ...context, headed: { name: title, img: /** @type {{img: string}} */ (item).img }, headScene: await sceneOf("market") },
    label: game.i18n.localize(`${LANG}.sale.submit`),
    icon: "fas fa-coins acks-extras-gi--coins",
    size: context.treasure ? "board" : "form",
    wire: (root) => {
      bindTreasure(root, context.treasure);
    },
  });
  if (!data) return;
  const treasure = treasureTyped(data, context.treasure);
  const result = await performSell(location, {
    sellerUuid: seller.uuid,
    itemId: item.id,
    qty: Number(data.qty) || 1,
    ...(await termsTyped(data, treasure.unitGp === undefined ? context.terms : { ...context.terms, unitGp: treasure.unitGp }, seller)),
    ...treasure.payload,
    resolutionId: foundry.utils.randomID(),
  });
  if (result?.error) {
    const text = refusalText(result.error, result);
    if (text) notifyGuidance("warn", text);
    return;
  }
  if (result?.ok) {
    ui.notifications.info(
      game.i18n.format(`${LANG}.sale.sold`, { qty: result.qty, name: item.name, total: result.totalGp }),
    );
  }
}
