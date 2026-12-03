/* global game, ui, foundry */
/**
 * SellDialog — sell one carried item at a market: quantity (stacks only)
 * and, for the GM, the merchant's Bargaining profile. Shows the sale
 * estimate; the engine re-derives everything on submit.
 */
import { MODULE_ID, LANG } from "../constants.mjs";
import { performSell, salePlan, demandStepsFor, categoryOf, availabilityFor } from "../engine/trade.mjs";
import { refusalText, availabilityText } from "../engine/refusal.mjs";
import { toGp, typedFigure } from "../rules/pricing.mjs";
import { costSeenBy } from "../../equipment/properties.mjs";
import { magicKnowledge, stackCountOf } from "../../lib/item-model.mjs";
import { offersCount } from "../../lib/storage-logic.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

/** The window that sells one carried item at a market. */
export class SellDialog extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor({ location, seller, item, ...options } = {}) {
    super(options);
    this.location = location;
    this.seller = seller;
    this.item = item; // embedded Item document on the seller
  }

  static DEFAULT_OPTIONS = {
    id: "acks-extras-markets-sell-{id}",
    tag: "form",
    classes: ["acks-ui", "acks-extras", "acks-extras-markets-dialog", "acks-extras-scroll"],
    position: { width: 420 },
    window: { contentClasses: ["standard-form"] },
    form: { handler: SellDialog.#onSubmit, closeOnSubmit: true },
  };

  static PARTS = {
    form: { template: `modules/${MODULE_ID}/templates/markets/sell-dialog.hbs` },
  };

  get title() {
    return game.i18n.format(`${LANG}.sale.title`, { name: this.item.name, location: this.location.name });
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    context.isGM = game.user.isGM;
    const itemData = this.item.toObject();
    const goods = this.location.system.market.goods;
    // The seat's own reading of the price: the preview and the payout (`performSell`) both price at it.
    const costGp = costSeenBy(this.item, { gm: game.user.isGM });
    const plan = salePlan(itemData, { demandSteps: demandStepsFor(goods, categoryOf(itemData)), costGp });
    context.item = { name: this.item.name, img: this.item.img, costGp };
    context.previewGp = toGp(plan.unitCp);
    // "Apparent value (unidentified)" says the item is magic, so a player whose
    // item is undetected reads the ordinary basis; the figure is the same.
    const undetected = plan.basis === "apparent" && !game.user.isGM && !magicKnowledge(this.item).known;
    context.basis = game.i18n.localize(`${LANG}.sale.basis.${undetected ? "base" : plan.basis}`);
    context.stackable = offersCount(itemData);
    context.carried = stackCountOf(itemData) || 1;
    const avail = availabilityFor(this.location, {
      itemName: this.item.name,
      costGp: plan.bandValueGp,
      trader: this.seller,
      direction: "sold",
      magic: plan.magic,
      magicBaseGp: plan.bandValueGp,
    });
    context.availability = availabilityText(avail);
    return context;
  }

  static async #onSubmit(_event, _form, formData) {
    const data = foundry.utils.expandObject(formData.object);
    const result = await performSell(this.location, {
      sellerUuid: this.seller.uuid,
      itemId: this.item.id,
      qty: Number(data.qty) || 1,
      merchantRanks: Number(data.merchantRanks) || 0,
      merchantCha: typedFigure(data.merchantCha),
      resolutionId: foundry.utils.randomID(),
    });
    if (result?.error) {
      const text = refusalText(result.error, result);
      if (text) ui.notifications.warn(text);
      return;
    }
    if (result?.ok) {
      ui.notifications.info(
        game.i18n.format(`${LANG}.sale.sold`, { qty: result.qty, name: this.item.name, total: result.totalGp })
      );
    }
  }
}

/** Opens a `SellDialog` for `seller`'s `item` at `location`. */
export function openSellDialog(location, seller, item) {
  new SellDialog({ location, seller, item }).render(true);
}
