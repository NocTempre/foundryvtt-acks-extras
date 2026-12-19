/* global game, ui, foundry */
/**
 * The venture-trade question — trade merchandise a solicitation opened:
 * category, stones, direction, the hold the loads go into or come out of, and
 * the optional spot-price negotiation.
 */
import { MODULE_ID, LANG } from "../constants.mjs";
import { merchandiseFor } from "../engine/merchandise.mjs";
import { marketSets } from "../rules.mjs";
import { refusalText } from "../engine/refusal.mjs";
import { performVentureTrade, ventureFor, loadsHeld, ventureVehicles } from "../engine/ventures.mjs";
import { holdOf } from "../../vehicles/hold.mjs";
import { marketMonthStart } from "../engine/trade.mjs";
import { inVenture } from "../rules/arbitrage.mjs";
import { toGp } from "../rules/pricing.mjs";
import { askMarketForm } from "./market-form.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";

/** A vehicle as a hold to pick, with its room; its name alone while that room is unknown (`holdOf`). */
function vehicleHoldLabel(vehicle) {
  const room = holdOf(vehicle).free;
  if (room == null) return vehicle.name;
  return game.i18n.format(`${LANG}.ventures.holdVehicle`, { name: vehicle.name, free: Math.max(0, Math.floor(room)) });
}

/** What the venture template renders: the solicitation rows open to the trader and the holds the loads can use. */
export function ventureContext(location, trader) {
  const goods = location.system.market.goods;
  const monthStart = marketMonthStart();
  // The venture the trader acts in: the party's, or their own where they entered separately.
  const venture = ventureFor(location, trader, monthStart);
  const key = { partyId: venture?.partyId, entrantUuid: venture?.entrantUuid ?? "" };
  // Where the loads go or come from: the trader's own packs, or a vehicle
  // the venture entered with — the first of those, where there is one,
  // since a market's loads belong in transport.
  const vehicles = ventureVehicles(venture);
  const holders = [trader, ...vehicles];
  const holds = [
    { uuid: trader.uuid, label: game.i18n.format(`${LANG}.ventures.holdPacks`, { name: trader.name }), selected: !vehicles.length },
    ...vehicles.map((v, i) => ({
      uuid: v.uuid,
      label: vehicleHoldLabel(v),
      selected: i === 0,
    })),
  ];
  const rows = (goods.solicitations ?? [])
    .filter((s) => venture && inVenture(s, key) && Number(s.monthStartTime) === monthStart && Math.floor(s.stones) >= 1)
    .map((s) => {
      const price = (goods.merchPrices ?? []).find((p) => p.category === s.category && Number(p.monthStartTime) === monthStart);
      const merch = merchandiseFor(s.category)?.label ?? s.category;
      const held = holders.reduce((n, h) => n + loadsHeld(h, s.category, trader.uuid), 0);
      return {
        category: s.category,
        merchLabel: merch,
        held,
        // The option text the template prints: the loads of this category
        // the trader could sell — their packs and the venture's vehicles —
        // ride beside the name, so a seller sees what is in hand.
        label: game.i18n.format(`${LANG}.ventures.labelCarrying`, { label: merch, held }),
        stones: Math.floor(s.stones),
        priceGp: price ? toGp(price.priceCp) : "?",
      };
    });
  return { venture, holds, rows, noRows: !rows.length };
}

/** Ask what `trader` trades at `location` out of the venture's open solicitations, with `category` picked, and trade it on the answer. */
export async function openVentureTradeDialog(location, trader, category = "") {
  // Each row names its good by the catalogue's label, whose table rows load first.
  await marketSets.catalogue.load();
  const context = ventureContext(location, trader);
  for (const row of /** @type {Array<{category: string, selected?: boolean}>} */ (context.rows)) row.selected = row.category === category;
  const data = await askMarketForm({
    title: game.i18n.format(`${LANG}.ventures.tradeTitle`, { location: location.name }),
    template: `modules/${MODULE_ID}/templates/markets/venture-dialog.hbs`,
    context,
    label: game.i18n.localize(`${LANG}.ventures.tradeSubmit`),
    icon: "fas fa-scale-balanced",
    disabled: context.noRows,
  });
  if (!data) return;
  const result = await performVentureTrade(location, {
    actorUuid: trader.uuid,
    category: data.category,
    stones: Number(data.stones) || 1,
    direction: data.direction === "sell" ? "sell" : "buy",
    holdUuid: data.hold || "",
    negotiate: Boolean(data.negotiate),
    resolutionId: foundry.utils.randomID(),
  });
  if (result?.error) {
    const text = refusalText(result.error, result);
    if (text) notifyGuidance("warn", text);
    return;
  }
  if (result?.ok) {
    ui.notifications.info(game.i18n.format(`${LANG}.ventures.traded`, { stones: result.stones, total: result.totalGp }));
  }
}
