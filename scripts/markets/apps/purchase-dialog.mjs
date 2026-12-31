/* global game, ui, foundry */
/**
 * The purchase question — buy one catalog item at a market: pick the buyer, the
 * quantity, and (GM) the merchant's Bargaining profile. Shows a price
 * line that follows the fields; the engine re-derives everything on submit.
 */
import { MODULE_ID, LANG } from "../constants.mjs";
import { performPurchase, availabilityFor, buyQuote, profiteersAt } from "../engine/trade.mjs";
import { performImportOrder } from "../engine/imports.mjs";
import { hubWait, marketRules } from "../engine/printed.mjs";
import { refusalText, availabilityText } from "../engine/refusal.mjs";
import { buyRule } from "../engine/why-not.mjs";
import { magicBasisOf } from "../rules/goods.mjs";
import { partySize, partyOf } from "../engine/parties.mjs";
import { actingActors } from "../../lib/acting-actors.mjs";
import { typedOver } from "./figures-form.mjs";
import { askMarketForm } from "./market-form.mjs";
import { followTerms, termsFields, termsTyped } from "./terms-fields.mjs";
import { ensureMarketClass } from "../../henchmen/rules/availability.mjs";
import { marketSets } from "../rules.mjs";
import { passedBy } from "../../lib/greyed.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { actorOfUuid } from "../../lib/util.mjs";
import { sceneOf } from "../../lib/scene-art.mjs";

/**
 * What the purchase template renders. `item` is `{name, costGp, img, type,
 * system, sourceUuid?}`; `buyer` is the acting trader the form opens on, or
 * null for the first listed buyer.
 */
function purchaseContext(location, item, buyer) {
  const buyers = actingActors().map((a) => ({ id: a.uuid, name: a.name, selected: a.uuid === buyer?.uuid }));
  // The acting trader when listed, else the first listed buyer; the select's
  // default and the availability preview then name the same actor.
  if (buyers.every((b) => !b.selected) && buyers[0]) buyers[0].selected = true;
  const chosen = buyers.find((b) => b.selected);
  const first = chosen ? game.actors.find((a) => a.uuid === chosen.id) : null;
  // A magic item is banded by base cost on the magic grid and priced as
  // Tower stock; a held row is the market's own item, outside the grid.
  const { magic, baseGp } = magicBasisOf(item);
  const avail = item.held
    ? { status: "held", remaining: item.heldQty ?? 1 }
    : availabilityFor(location, {
        itemName: item.name,
        costGp: item.costGp,
        trader: first,
        magic,
        magicBaseGp: baseGp,
      });
  const crowd = marketRules(["crowdSize"]);
  // A hub's wait shows only as imported; unread, the option names the hub alone.
  const waitText = (hub) => {
    const wait = hubWait(hub);
    return wait ? game.i18n.format(`${LANG}.imports.${wait.unit === "week" ? "waitWeeks" : "waitDays"}`, { dice: wait.dice }) : "";
  };
  return {
    isGM: game.user.isGM,
    item,
    buyers,
    availability: { ...avail, label: availabilityText(avail) },
    terms: termsFields(first, null, `${LANG}.terms.unitTip`),
    partyLarge: Boolean(first && crowd && partySize(partyOf(first).id) >= crowd.crowdSize),
    hubWaits: { local: waitText("local"), regional: waitText("regional") },
  };
}

/**
 * Open the days until it arrives only while a hub is picked: what this market holds is handed over at once.
 * @param {HTMLElement} root
 */
function waitForHub(root) {
  const hub = /** @type {HTMLSelectElement | null} */ (root.querySelector('[name="hub"]'));
  const days = /** @type {HTMLInputElement | null} */ (root.querySelector('[name="waitDays"]'));
  if (!hub || !days) return;
  hub.addEventListener("change", () => {
    days.disabled = !hub.value;
  });
}

/**
 * What the form buys as it stands: the magic price or the demand price, at the Bargaining asked for.
 * @param {{system: {market: {goods: object}}}} location
 * @param {{costGp: number}} item
 * @param {HTMLElement} root
 * @returns {import("./terms-fields.mjs").Trade}
 */
function purchaseNow(location, item, root) {
  const { magic, baseGp } = magicBasisOf(item);
  const { goods } = location.system.market;
  const picked = /** @type {HTMLSelectElement | null} */ (root.querySelector('[name="buyerUuid"]'));
  return {
    trader: actorOfUuid(picked?.value ?? ""),
    kind: magic ? "magic" : "goods",
    priceAt: (bargain) => {
      const priced = buyQuote({ itemData: item, costGp: item.costGp, magic, magicBaseGp: baseGp, goods, bargain, dearerPct: profiteersAt(location) });
      return priced.error ? null : priced;
    },
  };
}

/**
 * Ask what to buy of the catalog row `item` at `location`, and buy it or order it from a hub on the answer.
 * @param {{name: string}} location
 * @param {{name: string, img: string, sourceUuid?: string, held?: boolean, heldItemId?: string}} item
 * @param {{uuid: string} | null} buyer
 */
export async function openPurchaseDialog(location, item, buyer = null) {
  await Promise.all([ensureMarketClass(location), marketSets.trade.load()]);
  const context = purchaseContext(location, item, buyer);
  const title = game.i18n.format(`${LANG}.purchase.title`, { name: item.name, location: location.name });
  const data = await askMarketForm({
    title,
    template: `modules/${MODULE_ID}/templates/markets/purchase-dialog.hbs`,
    context: { ...context, headed: { name: title, img: item.img }, headScene: await sceneOf("market") },
    label: game.i18n.localize(`${LANG}.purchase.submit`),
    icon: "fas fa-coins",
    size: "form",
    wire: (root) => {
      waitForHub(root);
      followTerms(root, context.terms, () => purchaseNow(location, item, root));
    },
    why: buyRule(location, item),
  });
  if (!data) return;
  // A held row is bought off the shelf; there is no hub to order it from.
  const hub = item.held ? "" : data.hub || "";
  const terms = await termsTyped(data, context.terms, data.buyerUuid);
  const result = hub
    ? await performImportOrder(location, {
        buyerUuid: data.buyerUuid,
        itemName: item.name,
        sourceUuid: item.sourceUuid ?? "",
        qty: Number(data.qty) || 1,
        hub,
        ...passedBy(data),
        ...terms,
        waitDays: typedOver(data.waitDays),
        resolutionId: foundry.utils.randomID(),
      })
    : await performPurchase(location, {
        buyerUuid: data.buyerUuid,
        itemName: item.name,
        sourceUuid: item.sourceUuid ?? "",
        qty: Number(data.qty) || 1,
        dedicated: Boolean(data.dedicated),
        ...passedBy(data),
        ...terms,
        resolutionId: foundry.utils.randomID(),
        ...(item.held ? { heldItemId: item.heldItemId } : {}),
      });
  if (result?.error) {
    const text = refusalText(result.error, result);
    if (text) notifyGuidance("warn", text);
    return;
  }
  if (!result?.ok) return;
  if (hub) {
    ui.notifications.info(game.i18n.format(`${LANG}.imports.placed`, { name: item.name, days: result.etaDays }));
  } else {
    ui.notifications.info(
      game.i18n.format(`${LANG}.trade.bought`, { qty: result.qty, name: item.name, total: result.totalGp }),
    );
  }
}
