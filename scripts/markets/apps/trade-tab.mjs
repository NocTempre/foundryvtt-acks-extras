/* global game, ui, foundry, fromUuid, fromUuidSync */
/**
 * The Trade and Ventures tabs the location sheet mounts (the location owns the
 * sheet, the tab bar and one mount line per hook; markets owns what the tabs
 * prepare and every handler behind their buttons). Trade is the shop: buying, selling, imports, commissions and
 * searches. Ventures is the merchant's: entering the market, assessing,
 * soliciting and trading merchandise. Both carry the acting-trader picker,
 * the market class and demand, and the trade history.
 *
 * `prepareTradeTab(sheet, context)` fills the context keys
 * `templates/markets/trade-tab.hbs` and `ventures-tab.hbs` read;
 * `TRADE_TAB_ACTIONS` are AppV2 action handlers the sheet spreads into its
 * `actions` (invoked with the sheet as `this`); `bindTradeTab(sheet)` wires
 * the one control an action cannot reach, the "acting as" picker on each
 * tab, and runs from the sheet's render.
 *
 * Every trade action is taken by one ACTING TRADER: a character the viewer
 * may act through, chosen in the picker and remembered per client. The
 * catalog is cached on the sheet (`sheet._tradeCatalog`) and rebuilt when a
 * write can change what it lists.
 */
import { MODULE_ID, LANG } from "../constants.mjs";
import { LANG_PREFIX as LOCATION_LANG } from "../../location/constants.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { inService } from "../../lib/actor-read.mjs";
import { actingActors } from "../../lib/acting-actors.mjs";
import { acksExtras } from "../../namespace.mjs";
import { now } from "../../henchmen/time.mjs";
import { ensureMarketClass } from "../../henchmen/rules/availability.mjs";
import { marketSets } from "../rules.mjs";
import { isShut, passAction, passOf } from "../../lib/greyed.mjs";
import { refusalOf } from "../../lib/market-acts.mjs";
import { asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { actorOfUuid, makeLoc } from "../../lib/util.mjs";
import { askOne } from "../../lib/ask.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { coinStores } from "../../lib/money.mjs";
import { magicKnowledge, stackCountOf } from "../../lib/item-model.mjs";
import { costSeenBy } from "../../equipment/properties.mjs";
import { coinCount, coinRate } from "../../lib/money-logic.mjs";
import { demandFor, goodsFor, merchandiseCatalog, merchandiseFor } from "../engine/merchandise.mjs";
import { writeDemand } from "../engine/demand.mjs";
import { DEMAND_LAYER, demandSource } from "../rules/demand.mjs";
import { openDemandGenerator } from "./demand-generator.mjs";
import { getSetting } from "../settings.mjs";
import {
  buildCatalog,
  availabilityFor,
  bandGridFor,
  performSearchDay,
  salePlan,
  demandStepsFor,
  categoryOf,
  marketMonthStart,
} from "../engine/trade.mjs";
import { bargainAt } from "../engine/bargain.mjs";
import { performItemSearch, performSearchCancel } from "../engine/imports.mjs";
import { performVentureAction, performVentureCancel, performVentureLeave, performVentureTrade, ventureFor, ventureVehicles } from "../engine/ventures.mjs";
import { CARGO } from "../engine/carried-cargo.mjs";
import { entryQuote, gateTollOf, gateTollSwitchOpenTo } from "../engine/gate.mjs";
import { askHaggling, performHaggle } from "../engine/haggling.mjs";
import { onlyHeldMagic } from "../engine/magic-stock.mjs";
import { marketKnownTo, knownMarketsOf, setMarketKnown } from "../engine/known-market.mjs";
import { effectiveMarketClass } from "../../henchmen/engine/recruitment.mjs";
import { hasEffectFlag } from "../../henchmen/effects.mjs";
import { dateLabel, daysUntil as calendarDaysUntil } from "../../lib/world-time.mjs";
import { assessmentBands, printedError } from "../engine/printed.mjs";
import { cityGateTolls } from "../engine/gate-toll-figure.mjs";
import { refusalText, availabilityText, whyShut } from "../engine/refusal.mjs";
import { assessmentBribeBasisHd } from "../engine/assessment.mjs";
import { assessmentPageBands } from "../rules/arbitrage.mjs";
import { newestFirst } from "../../lib/ledger-logic.mjs";
import { ledgerLink } from "../../lib/ledger.mjs";
import { historyRows } from "../rules/ledger.mjs";
import { historyContext } from "./trader-tab.mjs";
import { partyOf, partiesConfig, partyMembers, DEFAULT_PARTY_ID } from "../engine/parties.mjs";
import { objectsAt, plainReport } from "../engine/trade-objects.mjs";
import { beliefsFor, heldByParty, isAwaiting, dmLabel } from "../rules/reports.mjs";
import { outcomeLabel, beliefTipText } from "./report-sheet.mjs";
import { prepareShop, bindShop } from "./shop-browser.mjs";
import { openShopItem } from "./shop-item.mjs";
import { hireJob, hiresJobs } from "./job-desk.mjs";
import { askDay, askStay, askTrade } from "./figures-form.mjs";
import { bindSpellDesk, spellDesk } from "./spell-desk.mjs";
import { openPurchaseDialog } from "./purchase-dialog.mjs";
import { awayRule, sellRule } from "../engine/why-not.mjs";
import { openSellDialog } from "./sell-dialog.mjs";
import { workLeft } from "../engine/dedicated-day.mjs";
import { MAGIC_SALES_ACTIONS, salesDesk } from "./magic-sales-desk.mjs";
import { MONTH_PRICE_ACTIONS } from "./month-price-board.mjs";
import { TREASURE_ACTIONS } from "./treasure-terms-form.mjs";
import { taxTerms } from "../engine/treasure-terms.mjs";
import { openCommissionDialog } from "./commission-dialog.mjs";
import { ENCHANTING_ACTIONS, enchantingRows, openMagicCommission, pickMagicCommission } from "./magic-commission.mjs";
import { entryPayload } from "./venture-entry.mjs";
import { bindVentures, prepareVentures } from "./ventures-desk.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { MARKET_LEDGER, marketLedger } from "../../location/data/market-log.mjs";

const loc = makeLoc(LANG);
const locationLoc = makeLoc(LOCATION_LANG);

/** Dialog classes every prompt this tab opens carries (the scroll contract). */
const DIALOG_CLASSES = ["acks-ui", "acks-extras", "acks-extras-scroll"];

const plain = (row) => row.toObject?.() ?? foundry.utils.deepClone(row);
const daysUntil = (time, t) => Math.max(0, calendarDaysUntil(Number(time), t));

/**
 * The coin denominations the change dialog offers, as `[copperValue, name]`
 * pairs, largest first: every money item the system's compendia and the world
 * carry, plus the coin on the stacks being changed. One entry per rate, named
 * by the first item that has it, so the worth of each comes from the item's own
 * `coppervalue`.
 * @param {Item[]} held - the coin stacks the dialog lists
 */
async function coinDenominations(held) {
  const byRate = new Map();
  const add = (name, rate) => {
    const cv = Number(rate);
    if (cv > 0 && !byRate.has(cv)) byRate.set(cv, String(name ?? ""));
  };
  for (const pack of game.packs?.filter((p) => p.documentName === "Item" && p.metadata?.packageType === "system") ?? []) {
    const index = await pack.getIndex({ fields: ["system.coppervalue"] }).catch(() => null);
    for (const entry of index ?? []) if (entry.type === ITEM_TYPE.money) add(entry.name, entry.system?.coppervalue);
  }
  for (const item of game.items ?? []) if (item.type === ITEM_TYPE.money) add(item.name, coinRate(item));
  for (const item of held) add(item.name, coinRate(item));
  return [...byRate].sort((a, b) => b[0] - a[0]);
}

/** Display name of a party id: its configured name, or the implicit table party. */
function partyLabel(partyId) {
  const named = partiesConfig().find((p) => p.id === partyId);
  if (named) return named.name || named.id;
  return partyId === DEFAULT_PARTY_ID || !partyId ? loc("parties.defaultName") : partyId;
}

/** The party a stored order row belongs to: its own id, else its buyer's party. */
const rowPartyId = (row) => row.partyId || partyOf(actorOfUuid(row.buyerUuid)).id;

/* ---------------------------- the acting trader --------------------------- */

/**
 * The character every trade action on this sheet is taken as: the picker's
 * remembered choice while it is still one the viewer may act as
 * (`actingActors`), else the user's own character, else the first
 * player-owned actor who is nobody's hireling, else the first who is nobody's
 * hireling, else the first; null when the viewer has none. A hireling stays
 * pickable, but a hire shares its employer's owners and must never become the
 * default by its name.
 * @param {Application} _sheet  The hosting sheet (the choice is per client, not per sheet).
 * @returns {Actor|null}
 */
export function actingTrader(_sheet) {
  const candidates = actingActors();
  if (!candidates.length) return null;
  let chosen = "";
  try {
    chosen = getSetting("marketsActingTrader");
  } catch {
    chosen = "";
  }
  return (
    candidates.find((a) => a.uuid === chosen)
    ?? candidates.find((a) => a === game.user.character)
    ?? candidates.find((a) => a.hasPlayerOwner && !inService(a))
    ?? candidates.find((a) => !inService(a))
    ?? candidates[0]
  );
}

/** @type {(sheet: { actor: { system: { hasMarket?: boolean } } }) => string} Why the acting trader is not at this sheet's market, "" for a place without one: what a moved token changes on the page. */
export const traderAway = (sheet) => (sheet.actor.system.hasMarket ? JSON.stringify(awayRule(sheet.actor, /** @type {{ uuid?: string } | null} */ (actingTrader(/** @type {never} */ (sheet)))?.uuid)) : "");

/** Warn that no acting trader exists; returns the trader when there is one. */
function requireTrader(sheet) {
  const trader = actingTrader(sheet);
  if (!trader) notifyGuidance("warn", loc("trade.noTrader"));
  return trader;
}

/* ----------------------------- relay outcomes ----------------------------- */

/**
 * Report what a perform* call came back with. An error warns; `{ok: true}`
 * is the only success (the caller's toast, then a re-render). No result means
 * the call was relayed to a GM without an answer: the socket layer already
 * warned when no GM is online, and when one is, the viewer is told it was sent.
 * @param {{render: () => unknown}} sheet
 * @param {object|undefined} result
 * @param {string} [successMessage]  Localized toast for an accepted call; none when omitted.
 * @returns {boolean} whether the call was accepted
 */
function reportResult(sheet, result, successMessage) {
  if (result?.error) {
    const text = refusalText(result.error, result);
    if (text) notifyGuidance("warn", text);
    return false;
  }
  if (result?.ok) {
    if (successMessage) ui.notifications.info(successMessage);
    sheet.render();
    return true;
  }
  return false;
}

/* ------------------------------ tab preparation --------------------------- */

/**
 * Everything the Trade and Ventures tabs render: the catalog with each row's live
 * availability for the acting trader, that trader's sellable goods, the
 * viewer's party's orders, searches, ventures and demand knowledge, and for a
 * GM the per-party beliefs and ventures across the whole table.
 * @param {Application} sheet    The hosting location sheet.
 * @param {object} context       The sheet's render context, filled in place.
 */
export async function prepareTradeTab(sheet, context) {
  const location = sheet.actor;
  await Promise.all([ensureMarketClass(location), marketSets.venture.load(), marketSets.rangeOfTrade.load()]);
  /** @type {{playersSeeDemand?: boolean}} */
  const goods = location.system.market.goods;
  const isGM = game.user.isGM;
  sheet._tradeCatalog ??= onlyHeldMagic(location, await buildCatalog(location));
  sheet._tradeDrawn = sheet._tradeCatalog;

  const trader = actingTrader(sheet);
  const candidates = actingActors();
  context.tradeActor = trader;
  context.tradeTraders = candidates.map((a) => ({ uuid: a.uuid, name: a.name, selected: a === trader }));
  context.tradeShowPicker = candidates.length > 1 || (isGM && candidates.length > 0);

  // The class the acting trader trades at: the town's own, shifted by a
  // mercantile network where this market is one they have been in before.
  const trueClass = location.system.marketClass;
  if (trueClass != null) {
    const effective = trader ? effectiveMarketClass(location, trader) : trueClass;
    const network = Boolean(trader) && hasEffectFlag(trader, "marketClass");
    context.tradeClass = {
      trueLabel: game.i18n.format(`${LANG}.trade.classLabel`, { n: trueClass }),
      effectiveLabel: game.i18n.format(`${LANG}.trade.classLabel`, { n: effective }),
      shifted: effective !== trueClass,
      network,
      known: network && marketKnownTo(location, trader),
      // The switch states the owner's own list only; the verdict beside it may also come from the record.
      judgeListed: network && knownMarketsOf(trader).includes(location.uuid),
      // Drawn to the trader's owner, whose write it is.
      canList: network && Boolean(trader?.isOwner),
      traderName: trader?.name ?? "",
    };
  }

  // Each grid is read once for the whole list, and only when a row asks for it.
  /** @type {Map<boolean, ReturnType<typeof bandGridFor>>} */
  const grids = new Map();
  const gridOf = (/** @type {boolean} */ magic) => {
    if (!grids.has(magic)) grids.set(magic, bandGridFor(magic));
    return grids.get(magic);
  };
  context.tradeRows = sheet._tradeCatalog.map((row) => {
    // A held row is one physical item on this market's shelf: it is bought
    // off the shelf, never banded, searched for or commissioned.
    if (row.held) {
      return {
        ...row,
        rowKey: catalogRowKey(row),
        availabilityLabel: game.i18n.format(`${LANG}.availability.held`, { remaining: row.heldQty }),
        canBuy: true,
        whyBuy: "",
      };
    }
    const avail = availabilityFor(location, {
      itemName: row.name, costGp: row.costGp, trader, magic: row.magic, magicBaseGp: row.magicBaseGp, grid: gridOf(Boolean(row.magic)),
    });
    return {
      ...row,
      rowKey: catalogRowKey(row),
      availability: avail,
      availabilityLabel: availabilityText(avail),
      canBuy: avail.status === "available" || avail.status === "pending",
      // What this market has none of may still come from a hub, which the purchase window offers (RR 124).
      whyBuy: avail.status === "untradeable" ? whyShut({ error: avail.status }) : "",
    };
  });
  prepareShop(sheet, context);
  const [searchDay, search] = ["marketsTrade.searchDay", "marketsImports.search"].map((act) => (trader ? whyShut(refusalOf(act, location, { actorUuid: trader.uuid, buyerUuid: trader.uuid })) : ""));
  context.whyShop = { searchDay, search };
  sheet._whySearch = search;
  context.spellDesk = spellDesk(sheet, trader, isGM);
  context.hiresJobs = hiresJobs();
  context.picksMagic = goods.magicStock.mode !== "";
  context.enchantingRows = enchantingRows(location, isGM);
  context.masterworkContact = Boolean(goods.masterworkContact);
  context.playersSeeDemand = Boolean(goods.playersSeeDemand);
  context.priceSwitches = ["wearPrices", "resetPrices"].map((rule) => ({ rule, on: Boolean(goods[rule]), label: loc(`drift.rule.${rule}`), tip: loc(`drift.tip.${rule}`) }));
  context.taxesTreasure = taxTerms(location).on;
  // The gate-toll switch: the procedure in force by name, and the page it is read from.
  // Drawn to the seat that may press it (`gateTollSwitchOpenTo`).
  const cityToll = gateTollOf(location) === "city";
  const tollLabel = loc(`ventures.gateToll.${cityToll ? "city" : "class"}`);
  context.gateToll = {
    canSet: gateTollSwitchOpenTo(location),
    city: cityToll,
    label: tollLabel,
    aria: loc("ventures.gateToll.aria", { current: tollLabel }),
    tip: cityToll ? (cityGateTolls(location)?.cite ?? loc("ventures.gateToll.cityPage")) : loc("ventures.gateToll.classPage"),
  };
  context.extendedSearchOn = game.settings.get(MODULE_ID, "marketsExtendedSearch");

  // The acting trader's sellable goods: priced mundane gear, or magic items
  // whose flags give them a market value.
  const sellsAt = { goods: bargainAt({ actor: trader, kind: "goods" }).winner, magic: bargainAt({ actor: trader, kind: "magic" }).winner };
  context.sellRows = !trader
    ? []
    : trader.items
        // Merchandise loads trade as stones through ventures, never here.
        .filter((i) => ["weapon", "armor", "item"].includes(i.type) && !i.getFlag(MODULE_ID, "markets")?.merchandise)
        .map((i) => {
          const data = i.toObject();
          const plan = salePlan(data, { demandSteps: demandStepsFor(goods, categoryOf(data)), costGp: costSeenBy(i, { gm: isGM }), bargain: sellsAt[i.getFlag(MODULE_ID, "markets")?.magic ? "magic" : "goods"] });
          return plan.unitCp > 0 && plan.bandValueGp > 0
            ? {
                id: i.id,
                name: i.name,
                img: i.img,
                qty: stackCountOf(data) || 1,
                estimateGp: Math.round(plan.unitCp) / 100,
                why: whyShut(sellRule(location, trader, { name: i.name, plan, found: magicKnowledge(i).known })({})),
              }
            : null;
        })
        .filter(Boolean);

  const t = now();
  const partyId = trader ? partyOf(trader).id : null;
  context.magicSales = salesDesk(sheet, trader, partyLabel(partyId));
  // A player sees their own party's orders; the GM sees every party's, labeled.
  const visible = (row) => isGM || (partyId != null && rowPartyId(row) === partyId);
  const attribution = (row) => ({
    partyLabel: partyLabel(rowPartyId(row)),
    buyerName: actorOfUuid(row.buyerUuid)?.name ?? "",
  });

  // In-transit orders: players see the expected window, never the roll.
  // Commissions ride the same table, labeled by their worker.
  context.importRows = [
    ...(goods.imports ?? [])
      .filter((o) => o.status === "ordered" && visible(o))
      .map((o) => ({
        itemName: o.itemName,
        qty: o.qty,
        hubLabel: game.i18n.localize(`${LANG}.imports.${o.hub === "regional" ? "hubRegional" : "hubLocal"}`),
        etaDays: daysUntil(o.arrivalTime, t),
        ...attribution(o),
      })),
    ...(goods.commissions ?? [])
      .filter((o) => o.status === "building" && visible(o))
      .map((o) => ({
        itemName: o.itemName,
        qty: o.qty,
        hubLabel: game.i18n.localize(`${LANG}.commissions.worker.${o.worker}`),
        etaDays: daysUntil(o.completionTime, t),
        ...attribution(o),
      })),
  ];
  // Directed searches: the standing asks and their outcomes.
  context.searchRows = (goods.searches ?? [])
    .filter((o) => o.status !== "cancelled" && visible(o))
    .map((o) => ({
      id: o.id,
      itemName: o.itemName,
      qty: o.qty,
      statusLabel: game.i18n.localize(`${LANG}.searches.status.${o.status}`),
      active: o.status === "active",
      ...attribution(o),
    }));

  // Demand modifiers: the GM (or an open market) sees the truth; a party
  // sees what its reports taught it — right or wrong, it cannot tell.
  const reports = objectsAt(location.uuid).map(plainReport);
  const who = partyId ? { partyId, memberUuids: partyMembers(partyId).map((a) => a.uuid) } : null;
  if (isGM || goods.playersSeeDemand) {
    context.demandRows = demandChips(goods, isGM);
  } else if (who) {
    context.demandRows = beliefsFor(reports, { ...who, marketUuid: location.uuid }).map((b) => ({
      category: b.category,
      label: goodLabel(b.category),
      modifier: dmLabel(b.dm),
      tip: beliefTipText(b, { outcome: b.outcome, isGM, goods: null, day: dateLabel(b.time), assessor: actorOfUuid(b.assessorUuid)?.name ?? "" }),
    }));
  } else {
    context.demandRows = [];
  }

  // The reports held here: the GM sees every one; a player, their party's.
  // The outcome is masked for a non-GM (a false assessment reads as partial).
  context.reportRows = newestFirst(reports.filter((r) => isGM || (who && heldByParty(r, who))))
    .map((r) => ({
      uuid: r.uuid,
      when: dateLabel(r.time),
      assessorName: actorOfUuid(r.assessorUuid)?.name ?? "",
      ownerName: r.ownerName,
      outcomeLabel: outcomeLabel(r.outcome, isGM),
      count: r.beliefs.length,
      awaitingLabel: r.beliefs.some(isAwaiting) ? loc("report.awaitingCount", { n: r.beliefs.filter(isAwaiting).length }) : "",
    }));

  // Venture state for the acting trader — their party's, or their own where
  // they entered separately — and the party's queue.
  const monthStart = marketMonthStart(t);
  context.venture = trader ? (ventureFor(location, trader, monthStart) ?? null) : null;
  context.ventureApart = context.venture?.entrantUuid ? loc("ventures.apartMarker", { n: context.venture.entrants }) : "";
  // The vehicles the venture entered with, named on its panel.
  context.ventureVehicles = ventureVehicles(context.venture).map((v) => v.name).join(", ");
  context.ventureActions = (goods.actions ?? [])
    .filter((a) => a.status === "pending" && (isGM || a.partyId === partyId))
    .map((a) => {
      const trader = actorOfUuid(a.actorUuid);
      return {
        id: a.id,
        kind: String(a.kind),
        kindLabel: game.i18n.localize(`${LANG}.ventures.kind.${a.kind}`),
        category: a.category ? goodLabel(a.category) : tripName(goods, a.tripId),
        categoryKey: String(a.category ?? ""),
        tripId: a.tripId,
        entrantKey: `${a.partyId}|${a.entrantUuid ?? ""}`,
        left: workLeft(Number(a.resolveTime), t),
        traderName: trader?.name ?? "",
        // A queued day can be withdrawn by the Judge, or by whoever owns the trader who posted it.
        canCancel: isGM || Boolean(trader?.isOwner),
      };
    });

  // This market's ledger, for the viewer's own traders (the Judge: every trader's rows).
  const historyWho = isGM
    ? (goods.actions ?? []).map((a) => a.actorUuid).concat(marketLedger(location).map((r) => r.actorUuid))
    : game.actors.filter((a) => a.isOwner).map((a) => a.uuid);
  context.history = historyContext(
    historyRows([{ marketUuid: location.uuid, marketName: location.name, rows: marketLedger(location) }], {
      actorUuids: [...new Set(historyWho.filter(Boolean))],
    }),
  );
  context.ledgerLink = ledgerLink(MARKET_LEDGER, location.uuid);
  // The Judge reads every trader's rows, so each names its trader.
  if (isGM) for (const row of context.history.rows) row.traderName = actorOfUuid(row.actorUuid)?.name ?? "";
  // The catalogue lists a Judge's own goods too. A good that needs a power is offered to a trader
  // who holds it; the Judge is offered every good and may go past the power.
  context.merchOptions = (isGM ? merchandiseCatalog() : goodsFor(trader)).map((row) => ({ key: row.key, label: row.label }));
  prepareVentures(sheet, trader, context, gateQuoteHtml);

  context.partyBlocks = isGM ? partyBlocks(goods, monthStart, reports, gateTollOf(location) === "city") : [];
}

/** A merchandise category's display name: the catalogue's label (a Judge's own good included), else the key. */
const goodLabel = (category) => merchandiseFor(category)?.label ?? category;

/** Where the trip a queued day was posted for goes. */
const tripName = (goods, tripId) => (goods.trips ?? []).find(({ id }) => id === tripId)?.destination ?? "";

/**
 * The demand chips: one per category any layer holds, showing its true
 * demand. For the GM a pinned category is marked, and one a pin or a trade route moved shows the base it hides.
 * @param {object} goods
 * @param {boolean} isGM
 * @returns {Array<{label: string, modifier: string, pinned: boolean, baseNote: string}>}
 */
function demandChips(goods, isGM) {
  const categories = new Set();
  for (const field of Object.values(DEMAND_LAYER)) for (const row of goods[field] ?? []) if (row.category) categories.add(row.category);
  return [...categories].map((category) => {
    const source = isGM ? demandSource(goods, category) : null;
    const pinned = source === "override";
    const base = (goods.demand ?? []).find((d) => d.category === category);
    return {
      label: goodLabel(category),
      modifier: signed(demandFor(goods, category)),
      category: String(category),
      pinned,
      baseNote: ["override", "derived"].includes(source) && base ? loc("trade.demandBase", { base: signed(Number(base.modifier) || 0) }) : "",
    };
  });
}

/**
 * The GM's per-party picture: what each party believes about demand (from the
 * reports it holds) and how its ventures stand this month — one line for a
 * party entered as one, one per character where they entered separately. A
 * party with neither is left out.
 */
function partyBlocks(goods, monthStart, reports, cityToll = false) {
  const ventures = (goods.ventures ?? []).map(plain).filter((v) => Number(v.monthStartTime) === monthStart);
  const ids = new Set([DEFAULT_PARTY_ID, ...partiesConfig().map((p) => p.id)]);
  for (const row of [...reports, ...ventures]) if (row.partyId) ids.add(row.partyId);
  const blocks = [];
  for (const id of ids) {
    const mine = beliefsFor(reports, { partyId: id, memberUuids: partyMembers(id).map((a) => a.uuid) });
    const rows = ventures.filter((v) => v.partyId === id);
    if (!mine.length && !rows.length) continue;
    blocks.push({
      name: partyLabel(id),
      beliefs: mine.map((k) => ({
        label: goodLabel(k.category),
        modifier: dmLabel(k.dm),
        when: dateLabel(k.time),
        // The Judge's copy marks a belief a false assessment left, and every chip names where its figure came from.
        isFalse: k.outcome === "false",
        tip: beliefTipText(k, { outcome: k.outcome, isGM: true, goods, day: dateLabel(k.time), assessor: actorOfUuid(k.assessorUuid)?.name ?? "" }),
      })),
      ventureLines: rows.map((venture) =>
        [
          venture.entrantUuid ? `${actorOfUuid(venture.entrantUuid)?.name ?? venture.entrantUuid}, ${loc("ventures.apartMarker", { n: venture.entrants })}` : "",
          // A city-toll market's tariff column holds the duty it charged in the tariff's place.
          loc((venture.gateToll ? venture.gateToll === "city" : cityToll) ? "parties.ventureLineCity" : "parties.ventureLine", {
            state: game.i18n.localize(`${LANG}.ventures.${venture.entered ? "entered" : "notEntered"}`),
            cargo: venture.cargoSt,
            impact: venture.impact,
            marketClass: venture.effectiveClass,
            toll: Math.round(Number(venture.tollCp) || 0) / 100,
            tariff: Math.round(Number(venture.tariffCp) || 0) / 100,
          }),
          venture.privilegeUuid ? loc("ventures.paidPrivilege") : "",
          ventureVehicles(venture).map((v) => v.name).join(", "),
          venture.networkMode && venture.networkMode !== "auto"
            ? `${loc("ventures.network.legend")}: ${loc(`ventures.network.mode.${venture.networkMode}`)}`
            : "",
        ]
          .filter(Boolean)
          .join(" — "),
      ),
    });
  }
  return blocks;
}

/**
 * Wire the controls a click action cannot reach: each tab's acting-trader
 * picker stores the choice on this client and re-renders, so both tabs act as
 * the trader last picked on either. The change is kept from the sheet's
 * submit-on-change form, which has nothing to save from it.
 * @param {Application} sheet  The hosting sheet, after a render.
 */
export function bindTradeTab(sheet) {
  for (const picker of sheet.element?.querySelectorAll("[data-trade-trader]") ?? []) {
    picker.addEventListener("change", async (event) => {
      event.stopPropagation();
      await game.settings.set(MODULE_ID, "marketsActingTrader", picker.value);
      sheet.render();
    });
  }
  bindShop(sheet);
  bindSpellDesk(sheet, actingTrader(sheet));
  bindVentures(sheet, actingTrader(sheet), gateQuoteHtml);
  for (const input of sheet.element?.querySelectorAll("[data-demand]") ?? []) {
    input.addEventListener("change", (event) => {
      event.stopPropagation();
      void layDemand(sheet, input.dataset.demand, input.value === "" ? null : Number(input.value));
    });
  }
}

/* --------------------------------- prompts -------------------------------- */

/** Ask for one whole number; null when the prompt is dismissed. */
async function promptNumber({ title, label, value, min, max }) {
  const raw = await askOne({ title, label, name: "value", type: "number", value, attrs: { min, max, step: 1 } });
  return raw === null ? null : Number(raw) || 0;
}

/** A tooltip's text with the page the imported table was read from after it, where there is one. */
const citedTip = (text, cite) => (cite ? `${text} (${cite})` : text);

/** An attribute carrying assembled tooltip text: core writes `data-tooltip-text` as text, never as HTML. */
const tipAttr = (text) => `data-tooltip-text="${foundry.utils.escapeHTML(text)}"`;

/**
 * The entry form's lines for a city gate's charges (`entryQuote` with a
 * `toll`): the toll as the gp it can come to, or none where no unit of
 * merchandise stones is owed, and the duty as its percent span and, where
 * every good has a price this month, the gp that comes to, with a line per
 * good assessed. Each figure's tooltip names its parts with the quote's own
 * numbers and the page the imported table was read from; nothing is said of a
 * table or a price that is absent beyond leaving its figure out.
 * @param {object} quote - an `entryQuote` whose `toll` is set
 * @param {(cp: number) => number} gp - coppers to gp
 * @param {unknown} location - the market's location actor, whose stored toll figure names the page
 * @returns {string[]} the block's HTML pieces
 */
function cityQuoteHtml(quote, gp, location) {
  const esc = foundry.utils.escapeHTML;
  const cite = cityGateTolls(location)?.cite ?? null;
  const { toll, duty } = quote;
  const out = [];
  const tollTip = citedTip(loc("ventures.quote.cityTollTip", { units: toll.units, dice: toll.dice, stones: Math.round(toll.merchandiseSt * 100) / 100, per: toll.perStones }), cite);
  out.push(
    `<p ${tipAttr(tollTip)}>${toll.units > 0 ? loc("ventures.quote.cityToll", { min: gp(toll.range.minCp), max: gp(toll.range.maxCp) }) : loc("ventures.quote.cityTollNone")}</p>`,
  );
  if (!duty) return out;
  if (!duty.lines.length) {
    out.push(`<p>${loc("ventures.quote.cityDutyNone")}</p>`);
    return out;
  }
  const pct = duty.pctRange;
  const dutyTip = citedTip(loc("ventures.quote.cityDutyTip", { dice: duty.dice, min: pct.min, max: pct.max }), cite);
  const figures = duty.range ? { min: pct.min, max: pct.max, minGp: gp(duty.range.minCp), maxGp: gp(duty.range.maxCp) } : { min: pct.min, max: pct.max };
  out.push(`<p ${tipAttr(dutyTip)}>${loc(duty.range ? "ventures.quote.cityDuty" : "ventures.quote.cityDutyOpen", figures)}</p>`);
  const lineOf = (l) => {
    const item = l.kind === "item";
    const text = loc(`ventures.quote.${item ? "item" : "load"}Thrown`, { label: esc(l.label), stones: Math.round(l.stones * 100) / 100 });
    const each = l.stones > 0 && l.valueCp !== null ? gp(l.valueCp / l.stones) : null;
    const tip = each === null ? "" : loc(`ventures.quote.cityLine${item ? "Item" : "Load"}Tip`, { stones: Math.round(l.stones * 100) / 100, price: each });
    const value = l.valueCp === null ? "" : `: <span ${tip ? tipAttr(tip) : ""}>${loc("ventures.quote.cityLineValue", { gp: gp(l.valueCp) })}</span>`;
    return `<li>${l.holderName ? `<span class="hint">${esc(l.holderName)}:</span> ` : ""}${text}${value}</li>`;
  };
  out.push(`<ul>${duty.lines.map(lineOf).join("")}</ul>`);
  return out;
}

/**
 * What the gate will charge on a declaration, as the entry form shows it.
 * That is the toll, the tariff with a line per good assessed (or the span a
 * thrown tariff can come to), nothing under the Ruler's Privilege or where
 * the party sneaks in, any charge a Judge's hook added, and what is smuggled
 * past. The figures are the entry's own quote (`entryQuote`), so the payment
 * matches them. A market set to charge its city's own toll shows that toll as
 * the span its throw can come to, and the duty as its percent span and what
 * that comes to on the goods (`cityQuoteHtml`).
 */
export function gateQuoteHtml(location, trader, declaration) {
  const esc = foundry.utils.escapeHTML;
  const quote = entryQuote(location, trader, declaration);
  if (quote.error) return `<p class="hint">${esc(refusalText(quote.error, quote))}</p>`;
  const gp = (cp) => Math.round(Number(cp) || 0) / 100;
  const line = (l, figure) => {
    const key = l.kind === "item" ? "item" : "load";
    const text = loc(l.exempt && l.kind === CARGO ? "ventures.quote.carried" : l.exempt ? `ventures.quote.${key}Exempt` : figure ? `ventures.quote.${key}` : `ventures.quote.${key}Thrown`, {
      label: esc(l.label),
      stones: Math.round(l.stones * 100) / 100,
      pct: l.pct,
      gp: gp(l.cp),
    });
    return `<li>${l.holderName ? `<span class="hint">${esc(l.holderName)}:</span> ` : ""}${text}</li>`;
  };
  const out = [];
  if (quote.sneaked) out.push(`<p>${loc("ventures.quote.sneaked")}</p>`);
  else if (quote.privilege) out.push(`<p>${loc("ventures.quote.privilege", { domain: esc(quote.privilege.name) })}</p>`);
  else if (quote.toll) out.push(...cityQuoteHtml(quote, gp, location));
  else {
    out.push(`<p>${loc("ventures.quote.toll", { gp: gp(quote.tollCp), stone: quote.capacitySt })}</p>`);
    if (!quote.loads.length) out.push(`<p>${loc("ventures.quote.noLoads")}</p>`);
    else if (quote.dice) {
      out.push(`<p>${loc("ventures.quote.tariffThrown", { min: gp(quote.range.minCp), max: gp(quote.range.maxCp) })}</p>`);
      out.push(`<ul>${quote.loads.map((l) => line(l, false)).join("")}</ul>`);
    } else {
      out.push(`<p>${loc("ventures.quote.tariff", { gp: gp(quote.tariff.totalCp) })}</p>`);
      out.push(`<ul>${quote.tariff.lines.map((l) => line(l, true)).join("")}</ul>`);
    }
  }
  // The stay's day: the fee charged (a Judge's hook may have changed it) over the lines it was figured from.
  const stay = quote.stay;
  if (stay?.privilege && stay.lines.length) out.push(`<p>${loc("ventures.quote.stayWaived", { domain: esc(stay.privilege.name) })}</p>`);
  else if (!stay?.privilege && stay?.cpPerDay > 0) {
    out.push(`<p>${loc("ventures.quote.stay", { gp: gp(stay.cpPerDay), where: loc(`ventures.stayAt.${stay.at}`) })}</p>`);
    const unit = (l) =>
      l.name ? loc("ventures.quote.stayVehicle", { label: esc(l.name), gp: gp(l.cp) }) : loc("ventures.quote.stayAnimals", { label: loc(`ventures.stay.animal.${l.unit}`), count: l.count, gp: gp(l.cp) });
    if (stay.lines.length) out.push(`<ul>${stay.lines.map((l) => `<li>${unit(l)}</li>`).join("")}</ul>`);
  }
  if (quote.extra.length) out.push(`<ul>${quote.extra.map((c) => `<li>${loc("ventures.quote.extra", { label: esc(c.label), gp: gp(c.cp) })}</li>`).join("")}</ul>`);
  if (quote.smuggled.length) {
    out.push(`<p>${loc("ventures.quote.smuggled")}</p><ul>${quote.smuggled.map((l) => line({ ...l, exempt: false }, false)).join("")}</ul>`);
  }
  return out.join("");
}

/* --------------------------------- handlers ------------------------------- */

/**
 * What the picked good's panel states: the good, the way pressed, the stones, the hold and the worked prices.
 * @param {HTMLElement} target
 * @returns {{category: string, direction: string, stones: number, hold: string, worked: DOMStringMap}}
 */
function offerOf(target) {
  const row = /** @type {HTMLElement | null} */ (target.closest("[data-good]"));
  const value = (/** @type {string} */ part) => /** @type {HTMLInputElement | null} */ (row?.querySelector(part))?.value ?? "";
  return { category: row?.dataset["good"] ?? "", direction: value('[data-offer-way][aria-pressed="true"]') || "buy", stones: Number(value('[data-offer="stones"]')) || 1, hold: value('[data-offer="hold"]'), worked: row?.dataset ?? {} };
}

/** Write a demand modifier the Judge set by hand to the base, or as a pin where a pin or a trade route hides the base. */
async function layDemand(sheet, category, modifier) {
  const layer = ["override", "derived"].includes(demandSource(sheet.actor.system.market.goods, category)) ? "override" : "base";
  reportResult(sheet, await writeDemand(sheet.actor, { layer, category, modifier }));
}

/** A dedicated-day venture action, posted as the acting trader; whether it was accepted. */
async function postVenture(sheet, kind, extra = {}) {
  const trader = requireTrader(sheet);
  if (!trader) return false;
  const result = await performVentureAction(sheet.actor, {
    kind,
    actorUuid: trader.uuid,
    resolutionId: foundry.utils.randomID(),
    ...extra,
  });
  return reportResult(sheet, result, loc("ventures.posted"));
}

/**
 * A catalog row's key in the tab. A held row shares its item key with the
 * compendium row of the same name, so it is keyed by the embedded item's id.
 */
function catalogRowKey(row) {
  return row.held ? `held.${row.heldItemId}` : row.key;
}

/** The catalog row a tab control names, or undefined. While the catalog is rebuilt the page still shows the last one, so its rows answer. */
function catalogRow(sheet, rowKey) {
  return (sheet._tradeCatalog ?? sheet._tradeDrawn ?? []).find((r) => catalogRowKey(r) === rowKey);
}

/**
 * The Trade and Ventures tabs' action handlers, keyed by their `data-action`
 * names. Each is invoked by AppV2 with the hosting sheet as `this`.
 */
export const TRADE_TAB_ACTIONS = {
  ...ENCHANTING_ACTIONS,
  marketsHireJob() {
    void hireJob(this, actingTrader(this));
  },

  marketsPickMagic() {
    void pickMagicCommission(this, actingTrader(this));
  },

  /** Open a report held at this market. */
  async openReport(_event, target) {
    const item = await fromUuid(target?.dataset?.uuid).catch(() => null);
    item?.sheet?.render(true);
  },

  openShopItem,

  /** Open the purchase dialog for a catalog row. */
  openPurchase: passAction(async function onPurchase(_event, target) {
    const row = catalogRow(this, target.dataset.key);
    if (row) void openPurchaseDialog(this.actor, row, actingTrader(this));
  }),

  /** Open the sell dialog for one of the acting trader's carried items. */
  openSell: passAction(async function onSell(_event, target) {
    const trader = requireTrader(this);
    const item = trader?.items.get(target.dataset.itemId);
    if (trader && item) void openSellDialog(this.actor, trader, item);
  }),

  /** Spend a further dedicated day searching this market. */
  marketsSearchDay: passAction(async function onSearchDay(event) {
    const trader = requireTrader(this);
    if (!trader) return;
    const result = await performSearchDay(this.actor, { actorUuid: trader.uuid, resolutionId: foundry.utils.randomID(), ...passOf(event) });
    reportResult(this, result, loc("ventures.posted"));
  }),

  /** Change coin at the market's till — the changer's service, face value. */
  async marketsExchange() {
    const trader = requireTrader(this);
    if (!trader) return;
    // The coin on the trader's person that no lock shuts away.
    const stacks = coinStores(trader, { within: "hand" })
      .filter((store) => !store.shut)
      .flatMap((store) => store.rows)
      .filter((i) => coinCount(i) > 0 && coinRate(i) > 0);
    if (!stacks.length) {
      notifyGuidance("warn", locationLoc("market.exchangeNothing", { name: trader.name }));
      return;
    }
    const options = stacks.map((i) => `<option value="${i.id}" data-uuid="${i.uuid}">${foundry.utils.escapeHTML(i.name)} ×${coinCount(i)} (${coinRate(i)} cp)</option>`).join("");
    const denoms = (await coinDenominations(stacks))
      .map(([cv, name]) => `<option value="${cv}">${foundry.utils.escapeHTML(locationLoc("market.exchangeDenom", { name, cp: cv }))}</option>`).join("");
    const form = await foundry.applications.api.DialogV2.prompt({
      window: { title: locationLoc("market.exchangeTitle") },
      classes: DIALOG_CLASSES,
      content: `<div class="form-group"><label>${locationLoc("market.exchangeFrom")}</label><select name="itemId">${options}</select></div>
        <div class="form-group"><label>${locationLoc("market.exchangeCount")}</label><input type="number" name="count" min="1" value="1"/></div>
        <div class="form-group"><label>${locationLoc("market.exchangeTo")}</label><select name="toCv">${denoms}</select></div>`,
      ok: { callback: (_e, button) => ({
        itemId: button.form.elements.itemId.value,
        count: Number(button.form.elements.count.value),
        toCv: Number(button.form.elements.toCv.value),
      }) },
    });
    if (!form) return;
    // This seat declares the exchange, so a Judge's is the Judge's own.
    const r = await acksExtras.lib.money.exchangeCoins({ actor: trader, place: this.actor, ...form, judge: game.user.isGM });
    if (r.ok) {
      ui.notifications.info(locationLoc("market.exchanged", { name: trader.name }));
      this.render();
    }
  },

  /** Commission a catalog item's construction. */
  async openCommission(_event, target) {
    const row = catalogRow(this, target?.dataset?.key);
    if (row?.magic) void openMagicCommission(this, row, actingTrader(this));
    else if (row) void openCommissionDialog(this.actor, row, actingTrader(this));
  },

  /** Post a directed search for a catalog item the market cannot supply now. */
  postSearch: passAction(async function onPostSearch(event, target) {
    const row = catalogRow(this, target.dataset.key);
    const trader = requireTrader(this);
    if (!row || !trader) return;
    const asked = await promptNumber({ title: loc("searches.qtyTitle", { name: row.name }), label: loc("purchase.qty"), value: 1, min: 1 });
    if (asked == null) return;
    const result = await performItemSearch(this.actor, {
      buyerUuid: trader.uuid,
      itemName: row.name,
      sourceUuid: row.sourceUuid ?? "",
      qty: Math.max(1, Math.floor(asked) || 1),
      resolutionId: foundry.utils.randomID(),
      ...passOf(event),
    });
    reportResult(this, result, loc("searches.posted", { name: row.name }));
  }),

  /** Withdraw a directed search. */
  async cancelSearch(_event, target) {
    const result = await performSearchCancel(this.actor, { searchId: target?.dataset?.searchId });
    reportResult(this, result);
  },

  /** Enter the market as the form declares (`venture-entry.mjs`): a dedicated day, what the gate charges paid now. */
  ventureEnter: passAction(async function onEnter(event) {
    const trader = requireTrader(this);
    if (!trader) return;
    if (await postVenture(this, "enter", { ...entryPayload(this, trader), ...passOf(event) })) this._ventureDrafts?.delete(trader.uuid);
  }),

  /** Post a day of gathering rumors (engine/rumors.mjs). */
  ventureRumors: passAction(async function onRumors(event) {
    await postVenture(this, "rumors", passOf(event));
  }),

  /**
   * Assess supply and demand: a dedicated day, its roll made now on the
   * influence page against this market (Charisma, a tone proficiency, a
   * bribe, reaction effects) and posted with the day by the roll-complete
   * listener (`engine/assessment.mjs`). Without the influence feature the day
   * is posted bare and the sweep rolls Charisma alone. A click rolls the page as
   * it is filled in, a right click opens it.
   */
  ventureAssess: rollAction(async function onAssess(event, target) {
    if (isShut(event, target)) return;
    const trader = requireTrader(this);
    if (!trader) return;
    const location = this.actor;
    await marketSets.trade.load();
    const bands = assessmentPageBands(assessmentBands());
    if (!bands) {
      reportResult(this, printedError("assessmentProse"));
      return;
    }
    const api = globalThis.acksExtras?.influence;
    if ((api?.apiVersion ?? 0) < 12) {
      notifyGuidance("warn", loc("ventures.assessNoInfluence"));
      await postVenture(this, "assess", passOf(event));
      return;
    }
    const page = {
      mode: "marketAssessment",
      targetActor: location,
      ctx: {
        bands,
        targetName: location.name,
        targetImg: location.img,
        bribeBasisHd: assessmentBribeBasisHd(location),
      },
      context: { module: MODULE_ID, kind: "marketAssessment", locationUuid: location.uuid, actorUuid: trader.uuid, ...passOf(event) },
    };
    await (asksBoard(event) ? api.open(trader, page) : api.roll(trader, page));
  }),

  /** Withdraw a queued day, once the row has asked. Nothing paid for it comes back. */
  async ventureCancel(_event, target) {
    const actionId = target?.dataset?.actionId;
    if (actionId) reportResult(this, await performVentureCancel(this.actor, { actionId }), loc("ventures.cancelled"));
  },

  /** Leave the market as the acting trader's party, once the panel has asked. The toll stays spent; waiting days are withdrawn. A right click opens what the stay costs. */
  ventureLeave: rollAction(/** @this {import("./ventures-desk.mjs").DeskSheet} */ async function onLeave(event, target) {
    if (isShut(event, target)) return;
    const trader = requireTrader(this);
    if (!trader) return;
    const asked = asksBoard(event) ? await askStay(this.actor, trader) : {};
    if (!asked) return;
    const result = await performVentureLeave(this.actor, { actorUuid: trader.uuid, ...asked, ...passOf(event) });
    reportResult(this, result, result?.stay ? loc("ventures.leftStay", { gp: result.stay.gp, days: result.stay.days }) : loc("ventures.left"));
  }),

  /** Solicit buyers and sellers of a good: a dedicated day. A right click opens the class and impact it is asked at. */
  ventureSolicit: rollAction(/** @this {import("./ventures-desk.mjs").DeskSheet} */ async function onSolicit(event, target) {
    if (isShut(event, target)) return;
    const { category } = target.dataset;
    const trader = requireTrader(this);
    if (!category || !trader) return;
    const use = asksBoard(event) ? await askDay(this.actor, trader, { category }) : {};
    if (use) await postVenture(this, "solicit", { category, ...use, ...passOf(event) });
  }),

  /** Trade what the picked good's panel states out of what a solicitation opened. A right click opens the price a stone. */
  ventureTrade: rollAction(/** @this {import("./ventures-desk.mjs").DeskSheet} */ async function onTrade(event, target) {
    if (isShut(event, target)) return;
    const trader = requireTrader(this);
    if (!trader) return;
    const { category, stones, direction, hold, worked } = offerOf(target);
    const edited = asksBoard(event) ? await askTrade(Number(worked[direction === "sell" ? "sellCp" : "buyCp"])) : {};
    if (!edited) return;
    const result = await performVentureTrade(this.actor, {
      actorUuid: trader.uuid, category, direction, stones, holdUuid: hold, resolutionId: foundry.utils.randomID(), ...edited, ...passOf(event),
    });
    reportResult(this, result, result?.ok ? loc("ventures.traded", { stones: result.stones, total: result.totalGp }) : "");
  }),

  /** Haggle over the row's good, answer the merchant's concession, or (the Judge) clear what stands. */
  ventureHaggle: rollAction(/** @this {import("./ventures-desk.mjs").DeskSheet} */ async function onHaggle(event, target) {
    if (isShut(event, target)) return;
    const trader = requireTrader(this);
    if (!trader) return;
    const { category, direction } = offerOf(target);
    const answer = target.dataset.answer ?? "";
    const asked = await askHaggling(this.actor, trader, { category, modifier: 0 }, event);
    if (asked) reportResult(this, await performHaggle(this.actor, { actorUuid: trader.uuid, category, direction, answer, ...asked, ...passOf(event) }));
  }, (target) => !target.dataset.answer),

  /** GM: move a good's demand modifier by one price step. */
  async stepDemand(_event, { dataset: { category, delta } }) {
    await layDemand(this, category, demandFor(this.actor.system.market.goods, category) + Number(delta));
  },

  /** GM: pin a good's demand as it reads now, over whatever the generator writes, or take the pin off. */
  async pinDemand(_event, { dataset: { category } }) {
    const goods = this.actor.system.market.goods;
    const modifier = demandSource(goods, category) === "override" ? null : demandFor(goods, category);
    reportResult(this, await writeDemand(this.actor, { layer: "override", category, modifier }));
  },

  /** GM: open the Demand Generator for this market. */
  async openDemandGenerator() {
    openDemandGenerator(this.actor, this);
  },

  /** GM gate: whether masterwork gear has a contact at this market (RR §IV.6). */
  async toggleMasterworkContact() {
    if (!game.user.isGM) return;
    const current = Boolean(this.actor.system.market.goods.masterworkContact);
    await this.actor.update({ "system.market.goods.masterworkContact": !current });
    this._tradeCatalog = null;
    this.render();
  },

  /** The acting trader's owner states that the trader has (or has not) been in this market before; `setMarketKnown` refuses a seat that does not own the trader. */
  async toggleKnownMarket() {
    const trader = requireTrader(this);
    if (!trader) return;
    const listed = knownMarketsOf(trader).includes(this.actor.uuid);
    reportResult(this, await setMarketKnown(trader, this.actor, !listed));
  },

  /** GM gate: whether players see the market's true demand modifiers. */
  async togglePlayersSeeDemand() {
    if (!game.user.isGM) return;
    const current = Boolean(this.actor.system.market.goods.playersSeeDemand);
    await this.actor.update({ "system.market.goods.playersSeeDemand": !current });
    this.render();
  },

  /** GM: turn one of the market's optional price rules on or off (engine/price-drift.mjs). */
  async togglePriceRule(_event, { dataset: { rule } }) {
    if (!game.user.isGM || !["wearPrices", "resetPrices"].includes(rule)) return;
    await this.actor.update({ [`system.market.goods.${rule}`]: !this.actor.system.market.goods[rule], ...(rule === "resetPrices" ? { "system.market.goods.priceWatch": { since: null, tries: 0 } } : {}) });
    this.render();
  },

  ...TREASURE_ACTIONS,
  ...MONTH_PRICE_ACTIONS,
  ...MAGIC_SALES_ACTIONS,

  /** Whether the market's gate charges its city's own toll and duty or its class's (`gateTollOf`); written as the name of the one now in force. Refused to a seat `gateTollSwitchOpenTo` does not open it to. */
  async toggleGateToll() {
    if (!gateTollSwitchOpenTo(this.actor)) return;
    await this.actor.update({ "system.market.goods.gateToll": gateTollOf(this.actor) === "city" ? "class" : "city" });
    this.render();
  },
};
