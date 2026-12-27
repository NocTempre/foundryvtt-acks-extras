/* global game, ui, foundry, Hooks, ChatMessage, Roll, fromUuid */
/**
 * The goods-trade engine: the ONLY writer of `system.market.goods`.
 *
 * One atomic entry point per action (purchase, sale, extended search day).
 * While a GM is connected the action runs on that GM's client, whoever asks
 * (`market-writes.mjs`); with none connected a seat that can write both the
 * location and the trader acts directly. Each entry point runs inside the
 * market's write chain, so it reads the market only after the write before it
 * has landed. Every action re-derives band, caps and price from current data —
 * a dialog's numbers are a preview, never an input to the ledger.
 */
import { MODULE_ID, LANG, HOOKS, ITEM_FLAG } from "../constants.mjs";
import { getSetting } from "../settings.mjs";
import {
  priceBandOf,
  cellFor,
  remainingFor,
  pctMarketStock,
  itemKeyOf,
} from "../rules/availability.mjs";
import { quote, magicQuote, magicBandValueGp, bargainWinner, merchantFigures, toGp } from "../rules/pricing.mjs";
import { demandFor } from "./merchandise.mjs";
import { marketsFlagOf, isMasterwork, isTemplateCopy, magicBasisOf, capVerdict } from "../rules/goods.mjs";
import { registerHandler, executeAsGM, judgeDeclares, senderOwns, writerElsewhere } from "../../lib/sockets.mjs";
import { actorAt } from "../../lib/util.mjs";
import { serializeMarketWrite } from "./market-writes.mjs";
import { coinReach } from "../../lib/money.mjs";
import { apparentValueOf } from "../../lib/item-model.mjs";
import { inGoodsTurn } from "../../lib/goods-turn.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { abilityRank } from "../../lib/capabilities.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { marketCard, postCard } from "./receipt.mjs";
import { opposedBargain, pricedByHand } from "./by-hand.mjs";
import { ownerOf } from "../../lib/storage.mjs";
import { placesReady } from "../../lib/place.mjs";
import { getTable } from "../../henchmen/rules/tables.mjs";
import { optTable } from "../../lib/tables.mjs";
import * as services from "../../lib/services.mjs";
import { now } from "../../henchmen/time.mjs";
import { ensureMarketClass } from "../../henchmen/rules/availability.mjs";
import { marketSets, refuseAnswer } from "../rules.mjs";
import { monthStart as calendarMonthStart, secondsPerDay } from "../../lib/world-time.mjs";
import * as adapter from "../../henchmen/acks-adapter.mjs";
import { effectiveMarketClass } from "../../henchmen/engine/recruitment.mjs";
import { variationDataOf, variationsByBase, withVariations } from "../../equipment/variation-items.mjs";
import { costSeenBy } from "../../equipment/properties.mjs";
import { costSeenFrom } from "../../equipment/item-sheet/price-ledger.mjs";
import { excludedSources, listedSource, shopListsWorld, shopPacks } from "./catalog-sources.mjs";
import { deliverItems } from "../../lib/bundles.mjs";
import { goodsForRow } from "../../lib/bundles-logic.mjs";
import { quantityOf } from "../../lib/storage-logic.mjs";
import { partyOf, partySize } from "./parties.mjs";
import { marketRules, bargaining, magicPrices, stepFractionFor, printedError } from "./printed.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { alreadyWritten } from "./market-ledger.mjs";
import { officialAsks, routePrice, salesWith, treasureOf } from "./treasure-sale.mjs";

/** Item types the goods market trades. */
export const TRADE_TYPES = Object.freeze([ITEM_TYPE.weapon, ITEM_TYPE.armor, ITEM_TYPE.item, ITEM_TYPE.bundle]);

/**
 * Start of the market month containing `t`: the first second of the world
 * calendar's month. A calendar with no month list has none, so one month spans
 * the whole clock (0): stored anchors still compare as numbers and nothing
 * rolls over.
 */
export function marketMonthStart(t = now()) {
  return calendarMonthStart(t) ?? 0;
}

/**
 * A stored world time as a number, `fallback` when none was stored. 0 is the
 * clock's start and a real time, so only a missing (null or undefined) or
 * non-numeric value falls back; `Number(x) || fallback` would date a time-0
 * stamp to the fallback.
 * @param {*} value A stored time.
 * @param {number} fallback The time to use when `value` holds none.
 * @returns {number}
 */
export function storedTime(value, fallback) {
  if (value == null) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** Deep-cloned goods arrays, ready to mutate and write back. */
export function goodsOf(location) {
  const goods = location.system.market?.goods;
  const arr = (v) => (v ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  return {
    ledger: arr(goods?.ledger),
    existenceRolls: arr(goods?.existenceRolls),
    totals: arr(goods?.totals),
    partyMonths: arr(goods?.partyMonths),
    demand: arr(goods?.demand),
    demandOverrides: arr(goods?.demandOverrides),
    demandShifts: arr(goods?.demandShifts),
    imports: arr(goods?.imports),
  };
}

/** Drop rows from months other than `monthStart` (the ledger is monthly). */
const thisMonth = (rows, monthStart) => rows.filter((r) => Number(r.monthStartTime) === monthStart);

/** Find-or-append a row. */
function ensureRow(rows, pred, blank) {
  let row = rows.find(pred);
  if (!row) rows.push((row = blank));
  return row;
}

/** Masterwork gear is Judge-gated (RR §IV.6); the rule reads in `rules/goods.mjs`. */
export { isMasterwork };

/**
 * Merchandise category for demand pricing: explicit per-item flag override,
 * else weapons and armor fall in the book's weapons-and-armor demand category (RR p. 371); clothing subtype
 * maps to clothing; other mundane gear has no category and no demand step.
 */
export function categoryOf(itemData) {
  const flagged = itemData?.flags?.[MODULE_ID]?.[ITEM_FLAG]?.category;
  if (flagged) return flagged;
  if (itemData?.type === ITEM_TYPE.weapon || itemData?.type === ITEM_TYPE.armor) return "armorWeapons";
  if (itemData?.type === ITEM_TYPE.item && itemData?.system?.subtype === "clothing") return "clothing";
  return null;
}

/** Signed demand steps for a category on this market (0 when unset): its true demand. */
export function demandStepsFor(goods, category) {
  return demandFor(goods, category);
}

/**
 * The unit price of buying one item: the printed Tower price for a magic
 * item, else base cost with the category's demand steps and the Bargaining
 * swing (`bargain` names the winner). A price whose printed figures are not
 * imported comes back `{error: "printedMissing", table}`; nothing is guessed.
 *
 * @param {object} o
 * @param {object} o.itemData - the item's plain data (its category prices demand)
 * @param {number} o.costGp - the item's cost
 * @param {boolean} o.magic - whether it trades as magic stock
 * @param {number} o.magicBaseGp - base cost of a magic item
 * @param {object} o.goods - the market's goods (its demand layers, read by `trueDemand`)
 * @param {"party"|"merchant"|null} [o.bargain]
 * @param {number} [o.dearerPct] - the percent profiteers put on mundane goods here (`profiteersAt`)
 * @returns {{unitCp:number, breakdown:{label:string, cp:number}[]}|{error:string, table:string}}
 */
export function buyQuote({ itemData, costGp, magic, magicBaseGp, goods, bargain = null, dearerPct = 0 }) {
  if (magic) {
    const prices = magicPrices(["buyPct"]);
    if (!prices) return printedError("priceProse");
    const m = magicQuote({ baseCostGp: magicBaseGp, identified: "full", direction: "buy", buyPct: prices.buyPct });
    return { unitCp: m.unitCp, breakdown: [{ label: m.basis, cp: m.unitCp }] };
  }
  const swing = bargain ? bargaining() : null;
  if (bargain && !swing) return printedError("bargainingProse");
  const category = categoryOf(itemData);
  const priced = quote({
    costGp,
    direction: "buy",
    demandSteps: demandStepsFor(goods, category),
    stepFraction: stepFractionFor(category),
    bargain,
    bargainPct: swing ? { buy: swing.buyPct, sell: swing.sellPct } : null,
  });
  if (dearerPct === 0 || priced.error) return priced;
  const more = Math.round((priced.unitCp * dearerPct) / 100);
  return { ...priced, unitCp: priced.unitCp + more, breakdown: [...priced.breakdown, { label: "profiteers", cp: priced.unitCp + more }] };
}

/**
 * The percent war profiteers add to the price of mundane goods in the realm a market stands in (JJ 112).
 * @param {unknown} location
 * @returns {number}
 */
export function profiteersAt(location) {
  return /** @type {{at: (place: unknown, key: string) => number} | null} */ (/** @type {unknown} */ (services.get("troop-effects")))?.at(location, "pricePct") ?? 0;
}

const d100 = async () => (await new Roll("1d100").evaluate()).total;

/**
 * A whisper for the GM alone: roll records and diagnostics a receipt must not
 * carry. Blind from a Player's seat (the trade written there with no GM
 * connected), so the trader reads the receipt and not these lines.
 */
async function postGmNote({ location, trader, html }) {
  await postToJudges({
    content: marketCard(location, html),
    blind: !game.user.isGM,
    speaker: ChatMessage.getSpeaker({ actor: trader }),
  });
}

/** The GM-only lines behind a receipt: the scarce-goods roll record. */
const gmDetailLines = ({ existRow }) =>
  [existRow ? `${game.i18n.localize(`${LANG}.trade.existence`)}: ${existRow.detail}` : null].filter(Boolean);

/** Add a line to the market's ledger. */
function appendLog(logRows, entry) {
  logRows.push(entry);
  return logRows;
}

const err = (error, data = {}) => ({ error, ...data });

/**
 * The refusal a trader meets for not standing at this market, or null. Asked
 * before anything is rolled or written, so a trade that cannot be paid costs
 * no bargaining roll and removes no goods. The Judge's own act is never
 * refused here: the payment carries it and says so (`transferCoin`'s `judge`).
 * @param {string|null} requestUserId  The relayed sender, null for the seat's own act.
 * @returns {{error: string, name: string, market: string, scene: string}|null}
 */
export function awayFromMarket(trader, location, requestUserId = null) {
  if (judgeDeclares(requestUserId)) return null;
  const reach = coinReach(trader, location);
  if (reach.can) return null;
  const onMap = reach.reason === "notHere" && Boolean(reach.scene);
  return err(onMap ? "notAtMarket" : "noMarketAccess", { name: trader.name, market: location.name, scene: reach.scene ?? "" });
}

/**
 * Availability snapshot for one named item, for display and for the
 * pre-purchase check. Read-only: unrolled %-cells report `pending` rather
 * than rolling. A magic item passes `magic` and the value that picks its band
 * as `magicBaseGp` (base cost when buying, apparent-or-base value when selling,
 * as `salePlan` reports it); it reads the magic grid, and the result carries
 * `gridFallback` when only the equipment grid was available.
 */
export function availabilityFor(location, { itemName, costGp, trader = null, direction = "bought", magic = false, magicBaseGp = null }) {
  const goods = location.system.market?.goods;
  if (!goods) return { status: "noMarket" };
  const grid = bandGridFor(magic);
  const rules = marketRules(["marketTotalMultiplier"]);
  if (!grid || !rules) return { status: "tablesMissing" };
  const tag = (result) => (grid.fallback ? { ...result, gridFallback: true } : result);
  const band = priceBandOf(magic ? magicBaseGp ?? costGp : costGp, grid.rows);
  if (!band) return tag({ status: "untradeable" });
  const trueClass = location.system.marketClass;
  const marketClass = trader ? effectiveMarketClass(location, trader) : trueClass;
  // A market whose class is not known shows no label: the class is the one thing every cell reads by.
  if (marketClass == null) return { status: "tablesMissing" };
  const cell = cellFor(band, marketClass);
  const marketCell = cellFor(band, trueClass ?? marketClass);
  if (cell.kind === "none") return tag({ status: "unavailable", band: band.band });

  const monthStart = marketMonthStart();
  const key = itemKeyOf(itemName);
  const party = partyOf(trader);
  const ledgerRow = (goods.ledger ?? []).find(
    (r) => r.partyId === party.id && r.itemKey === key && Number(r.monthStartTime) === monthStart,
  );
  const totalsRow = (goods.totals ?? []).find((r) => r.itemKey === key && Number(r.monthStartTime) === monthStart);
  const partyMonth = (goods.partyMonths ?? []).find(
    (r) => r.partyId === party.id && Number(r.monthStartTime) === monthStart,
  );
  const existRow = (goods.existenceRolls ?? []).find(
    (r) => r.partyId === party.id && r.itemKey === key && Number(r.monthStartTime) === monthStart,
  );
  if (cell.kind === "pct" && !existRow) return tag({ status: "pending", band: band.band, chance: cell.chance });

  // A party that claimed the dedicated-shopping month reads its printed multiple.
  const crowd = partyMonth?.dedicated ? marketRules(["crowdMultiplier"]) : null;
  if (partyMonth?.dedicated && !crowd) return { status: "tablesMissing" };

  const { remaining, capParty, capMarket } = remainingFor({
    cell,
    marketCell,
    direction,
    ledgerRow,
    totalsRow,
    doubled: Boolean(partyMonth?.dedicated),
    crowdMultiplier: crowd?.crowdMultiplier,
    marketTotalMultiplier: rules.marketTotalMultiplier,
    extraSearchDays: Number(partyMonth?.searchDays ?? 0),
    exists: cell.kind === "qty" ? marketCell.kind !== "qty" : Boolean(existRow?.exists),
    pctStock: Number(totalsRow?.pctStock ?? 0),
  });
  return tag({ status: remaining > 0 ? "available" : "exhausted", band: band.band, remaining, capParty, capMarket });
}

/** The index fields a catalog read takes from a compendium: what `shopListable`, a row and its shelf read. */
export const CATALOG_INDEX_FIELDS = Object.freeze(["system.cost", "system.subtype", "system.category", "system.type", "flags"]);

/**
 * Whether item data can stand in the shop at all: a tradeable type other than
 * a bundle, priced above zero, and not a part minted for a class's starting
 * kit. The masterwork gate is the market's, applied apart.
 */
export function shopListable(data) {
  if (isTemplateCopy(data)) return false;
  if (!TRADE_TYPES.includes(data?.type) || data.type === ITEM_TYPE.bundle) return false;
  return Number(data.system?.cost ?? 0) > 0;
}

/**
 * The purchasable catalog: every distinct tradeable item the shop's sources
 * hold (`catalog-sources.mjs`) — world items first (a Judge's customisation
 * wins), then each Item compendium the shop lists, in `game.packs` order — priced
 * above zero, masterwork gated behind the market's contact, class-template
 * parts left out. One row per distinct item
 * key, the identity the ledger caps on, carrying the document it came from
 * (`sourceUuid`), which is what a buy of the row takes. Every row says
 * whether it trades as magic stock (`magic`, with the `magicBaseGp` its band
 * and price read; 0 when mundane). The market's own holdings follow: each
 * magic item a sale left embedded on the location is a row of its own
 * (`held`, `heldItemId`, `heldQty`), bought by moving that item rather than
 * copying a source. Every price on a row, its magic base included, is the
 * figure the seat building the catalog (`gm`, this client's user) reads, with
 * any concealed variation left out for a player (`costSeenFrom`); the purchase
 * charges the same figure for the same seat (`unitCostFor`).
 * @param {Actor} location
 * @param {{gm?: boolean}} [seat]
 */
export async function buildCatalog(location, { gm = Boolean(game.user?.isGM) } = {}) {
  const contact = Boolean(location.system.market?.goods?.masterworkContact);
  const excluded = excludedSources();
  const byKey = new Map();
  const rowOf = (from, costGp, extra = {}) => {
    const data = /** @type {{name: string, img: string, type: string, system?: {subtype?: string, category?: string, type?: string}, flags?: object}} */ (from);
    const { magic, baseGp } = magicBasisOf(data, costGp);
    return {
      key: itemKeyOf(data.name),
      name: data.name,
      img: data.img,
      type: data.type,
      costGp,
      system: { cost: costGp, subtype: data.system?.subtype, category: data.system?.category, type: data.system?.type },
      flags: data.flags ?? {},
      magic,
      magicBaseGp: baseGp,
      ...extra,
    };
  };
  const tradeable = (data, variations) => {
    if (!TRADE_TYPES.includes(data.type) || data.type === ITEM_TYPE.bundle) return 0;
    const costGp = costSeenFrom(data, variations ?? [], { gm });
    if (!(costGp > 0)) return 0;
    if (isMasterwork(data, variations) && !contact) return 0;
    return costGp;
  };
  const consider = (data, sourceUuid, variations) => {
    if (!shopListable(data)) return;
    const costGp = tradeable(data, variations);
    if (!costGp) return;
    const key = itemKeyOf(data.name);
    if (byKey.has(key)) return;
    byKey.set(key, rowOf(data, costGp, { sourceUuid }));
  };
  if (shopListsWorld(excluded)) {
    const held = variationsByBase(game.items);
    for (const item of game.items) consider(item.toObject(), item.uuid, held.get(item.id));
  }
  for (const pack of shopPacks(excluded)) {
    try {
      const index = await pack.getIndex({ fields: [...CATALOG_INDEX_FIELDS] });
      for (const e of index) consider(e, e.uuid ?? `Compendium.${pack.collection}.Item.${e._id}`);
    } catch (error) {
      console.warn(`${MODULE_ID} | catalog index failed for ${pack.collection}`, error);
    }
  }
  const held = [];
  const heldVariations = variationsByBase(location.items ?? []);
  for (const item of location.items ?? []) {
    if (ownerOf(item)) continue; // stored for a character: never the market's to sell
    const data = item.toObject();
    if (!magicBasisOf(data).magic) continue;
    const costGp = tradeable(data, heldVariations.get(item.id));
    if (!costGp) continue;
    held.push(rowOf(data, costGp, { held: true, heldItemId: item.id, heldQty: quantityOf(data)?.value ?? 1 }));
  }
  return [...byKey.values(), ...held].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The atomic purchase, run inside the market's write chain. A relayed request
 * acts for its user, who must own the buyer; `performPurchase` is the seat's
 * way in. Delivery is `deliverGoods`: a stackable merges into the buyer's
 * existing row, anything else arrives one row per unit. A purchase that went
 * over the month's cap with the world's setting allowing it reports `capWaived`
 * (the room that was left), for the asking seat to tell its user.
 * A `heldItemId` payload buys one of the market's own holdings (a magic item a
 * sale left on the location): the embedded item MOVES to the buyer, priced as
 * magic stock and outside the monthly grid — it is a physical thing on the
 * shelf, not a roll of the market.
 */
export const purchase = marketSets.trade.command((location, payload) => {
  return serializeMarketWrite(location, () => writePurchase(location, payload));
}, { refuse: refuseAnswer });

/**
 * The unit price a listed item (`listedSource`'s entry, or a held one's) is
 * charged at for the seat that asked: the Judge's, the item's own `system.cost`,
 * for a request no user relayed from a Judge's client; any other seat's, with
 * the concealed variations the entry holds left out. A relayed request prices as
 * the user who made it, whichever client runs it, so the catalog row's figure
 * and the charge are the one number.
 * @param {{data: object, variations?: object[]}} entry
 * @param {string|null} [requestUserId]
 */
export function unitCostFor(entry, requestUserId = null) {
  return costSeenFrom(entry.data, entry.variations ?? [], { gm: judgeDeclares(requestUserId) });
}

/**
 * The month's state a trade counts against (`resolveMonthlyAvailability`), or null where no availability is imported: there is no limit to keep then.
 * @param {unknown} location
 * @param {unknown} goods
 * @param {{magic?: boolean, itemData: unknown, bandValueGp: unknown, trader: unknown, direction: string, claimDedicated?: boolean}} asked
 * @returns {Promise<Awaited<ReturnType<typeof resolveMonthlyAvailability>> | null>}
 */
const monthsLimit = async (location, goods, { magic = false, ...item }) => (bandGridFor(magic) ? resolveMonthlyAvailability(location, goods, { magic, ...item }) : null);

/** `purchase` run inside the market's write chain. */
async function writePurchase(location, payload) {
  const {
    buyerUuid,
    itemName,
    qty: rawQty,
    dedicated = false,
    requestUserId = null,
    resolutionId = "",
    heldItemId = null,
    sourceUuid = "",
  } = payload;
  const { merchantRanks, merchantCha } = merchantFigures(payload, judgeDeclares(requestUserId));

  const qty = Math.max(1, Math.floor(Number(rawQty) || 1));
  const buyer = await actorAt(buyerUuid);
  if (!buyer) return err("noBuyer");
  if (!location?.system?.market?.goods) return err("noMarket");

  // A relayed request acts for its user: they must own the buyer.
  if (!senderOwns(requestUserId, buyer)) return err("notYours");
  const away = awayFromMarket(buyer, location, requestUserId);
  if (away) return away;

  // Idempotency: a resolution delivered twice (two GM windows) applies once.
  const log = (location.system.market.marketLog ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  if (alreadyWritten(location, resolutionId)) return err("duplicate");

  // A held row names an item already on the location: it must still be there
  // and never a character's stored goods.
  const held = heldItemId ? location.items.get(heldItemId) ?? null : null;
  if (heldItemId && (!held || ownerOf(held) || !magicBasisOf(held.toObject()).magic)) return err("heldGone");
  // A catalog row is bought as the document it was listed from; the item's
  // own name, not the request's, keys the month's rows and the ledger.
  const entry = held ? { data: held.toObject(), uuid: held.uuid, inCompendium: false, variations: variationDataOf(held) } : await listedSource({ sourceUuid, itemName });
  if (!entry) return err("noSource");
  const itemData = entry.data;
  if (!TRADE_TYPES.includes(itemData.type)) return err("untradeable");
  const costGp = unitCostFor(entry, requestUserId);
  if (!(costGp > 0)) return err("untradeable");
  const heldQty = held ? quantityOf(itemData)?.value ?? 1 : Infinity;
  if (qty > heldQty) return err("heldShort", { remaining: heldQty });

  // Masterwork needs the Judge's contact at this market (RR §IV.6).
  if (isMasterwork(itemData, entry.variations) && !location.system.market.goods.masterworkContact) return err("masterworkGated");

  // A magic item buys as Tower stock (JJ ch.4): banded by base cost on the
  // transaction grid, priced at the printed share of base, no demand or Bargaining.
  const { magic, baseGp: magicBaseGp } = magicBasisOf(itemData, costGp);
  const goods = goodsOf(location);
  let monthState = null;
  let capWaived = null;
  if (!held) {
    monthState = await monthsLimit(location, goods, {
      itemData,
      bandValueGp: magic ? magicBaseGp : costGp,
      magic,
      trader: buyer,
      direction: "bought",
      claimDedicated: dedicated,
    });
    if (monthState?.error) return monthState;
    const remaining = monthState?.room.remaining ?? Infinity;
    const verdict = capVerdict({ qty, remaining, enforce: Boolean(getSetting("marketsEnforceCaps")) });
    if (verdict === "exceeded") return err("capExceeded", { remaining });
    if (verdict === "waived") capWaived = remaining;
  }

  // Price: demand steps by category and the Bargaining swing — or, for a
  // magic item, the flat Tower price.
  const partyRanks = abilityRank(buyer, "Bargaining");
  const swing = !magic && (partyRanks > 0 || merchantRanks > 0) ? bargaining() : null;
  if (!magic && (partyRanks > 0 || merchantRanks > 0) && !swing) return printedError("bargainingProse");
  let opposed = null;
  if (swing && partyRanks > 0 && merchantRanks > 0) {
    opposed = await opposedBargain({ trader: buyer, partyRanks, merchantRanks, merchantCha, rankBonus: swing.rankBonus, payload });
  }
  const bargain = magic ? null : bargainWinner({ partyRanks, merchantRanks, opposedWinner: opposed?.winner ?? null });
  const priced = pricedByHand(buyQuote({ itemData, costGp, magic, magicBaseGp, goods, bargain, dearerPct: profiteersAt(location) }), payload);
  if (priced.error) return priced;
  const totalGp = toGp(priced.unitCp * qty);

  // A purchase is paid at this market: with coin on hand, or coin it keeps.
  const paid = await adapter.spendGold(buyer, totalGp, game.i18n.format(`${LANG}.trade.buyReason`, { qty, name: itemData.name }), { to: location, at: location, within: location, judge: judgeDeclares(requestUserId) });
  if (!paid) return err("insufficientGold");

  await deliverGoods(buyer, { entry, qty });
  if (held) await takeHeld(held, qty);
  else if (monthState) {
    monthState.ledgerRow.bought += qty;
    monthState.totalsRow.bought += qty;
  }
  const newLog = appendLog(log, {
    time: now(),
    type: "purchase",
    note: `${buyer.name}: ${qty}× ${itemData.name} @ ${toGp(priced.unitCp)}gp = ${totalGp}gp`,
    ref: resolutionId,
    actorUuid: buyer.uuid,
    gp: -totalGp,
  });

  await location.update(
    held
      ? { "system.market.marketLog": newLog }
      : {
          "system.market.goods.ledger": goods.ledger,
          "system.market.goods.existenceRolls": goods.existenceRolls,
          "system.market.goods.totals": goods.totals,
          "system.market.goods.partyMonths": goods.partyMonths,
          "system.market.marketLog": newLog,
        },
  );

  // The receipt reaches the buyer's owners, so it carries prices only; the
  // scarce-goods roll record and any grid diagnostic go to the GM alone.
  const lines = [
    `<strong>${game.i18n.format(`${LANG}.trade.boughtLine`, { buyer: buyer.name, qty, name: itemData.name, location: location.name })}</strong>`,
    ...priced.breakdown.filter((b) => b.label !== "demandUnpriced").map((b) => `${game.i18n.localize(`${LANG}.trade.stage.${b.label}`)}: ${toGp(b.cp)}gp`),
    opposed ? opposed.detail : null,
    `<strong>${game.i18n.format(`${LANG}.trade.totalLine`, { total: totalGp })}</strong>`,
  ].filter(Boolean);
  await postCard(location, buyer, lines.join("<br>"));
  const gridFallback = Boolean(monthState?.gridFallback);
  const gmLines = gmDetailLines({ existRow: monthState?.existRow });
  if (gmLines.length) await postGmNote({ location, trader: buyer, html: gmLines.join("<br>") });

  Hooks.callAll(HOOKS.PURCHASED, { location, buyer, itemName: itemData.name, qty, totalGp });
  return { ok: true, qty, unitGp: toGp(priced.unitCp), totalGp, ...(gridFallback ? { gridFallback } : {}), ...(capWaived != null ? { capWaived } : {}) };
}

/**
 * Remove `qty` units of a held item from the location: a stack loses the
 * units, anything else (or the whole stack) is deleted.
 */
function takeHeld(held, qty) {
  return inGoodsTurn(async () => {
    const row = held.parent?.items.get(held.id);
    if (!row) return;
    const stack = quantityOf(row.toObject());
    if (stack && stack.value > qty) await row.update({ [stack.path]: stack.value - qty });
    else await row.delete();
  });
}

/**
 * Hand purchased goods to their buyer through `lib/bundles.mjs`: `qty` counts
 * units and `goodsForRow` makes the rows: a Physical Item arrives as one row
 * holding `qty` (thirty swords are one row of thirty, as the system's own
 * bundle drop makes it) and folds into an identical resting row the buyer
 * carries, but gear with Active Effects of its own arrives as a row per unit,
 * each of them never folded. Never as a bundle: no actor sheet lists an
 * embedded one. The variations a source item held (`entry.variations`) are
 * delivered inside each row, so a masterwork sword is bought as one.
 */
export async function deliverGoods(buyer, { entry, qty }) {
  const data = foundry.utils.deepClone(entry.data);
  const unit = quantityOf(data);
  if (unit) foundry.utils.setProperty(data, unit.path, 1);
  const variations = entry.variations ?? [];
  const goods = withVariations(goodsForRow(data, qty), variations);
  return deliverItems(buyer, goods, variations.length ? { keepId: true } : {});
}

/**
 * Resolve one item's monthly market state — band, party/market cells at
 * effective vs true class, this month's rows (stale months pruned), the
 * cached %-rolls (party find first, then the town's stock), and the room
 * left in `direction`. Shared by purchases, sales, and directed searches;
 * mutates `goods` in place so the caller's write persists what was rolled.
 * `gridFallback` is true when a magic item was banded on the equipment grid
 * because the magic transaction grid is not imported.
 */
export const resolveMonthlyAvailability = marketSets.trade.command(async (location, goods, { itemData, bandValueGp, magic = false, trader, direction, claimDedicated = false }) => {
  await placesReady(location);
  await ensureMarketClass(location);
  const grid = bandGridFor(magic);
  if (!grid) return err("tablesMissing");
  const rules = marketRules(["marketTotalMultiplier"]);
  if (!rules) return printedError("marketRulesProse");
  const band = priceBandOf(bandValueGp, grid.rows);
  if (!band) return err("untradeable");
  // The party reads its cell at its EFFECTIVE class (mercantile networks);
  // the market total stays the town's TRUE class — a bigger share, not a
  // bigger market.
  const trueClass = location.system.marketClass;
  const marketClass = effectiveMarketClass(location, trader);
  // The market is here (its goods are read) and the tables are in hand, so a null class is one nobody set.
  if (marketClass == null) return err("noClass", { market: location.name });
  const cell = cellFor(band, marketClass);
  const marketCell = cellFor(band, trueClass ?? marketClass);
  if (cell.kind === "none") return err("unavailable");

  const monthStart = marketMonthStart();
  const key = itemKeyOf(itemData.name);
  const party = partyOf(trader);

  // Monthly rows: stale months prune on this write.
  goods.ledger = thisMonth(goods.ledger, monthStart);
  goods.existenceRolls = thisMonth(goods.existenceRolls, monthStart);
  goods.totals = thisMonth(goods.totals, monthStart);
  goods.partyMonths = thisMonth(goods.partyMonths, monthStart);

  const partyMonth = ensureRow(
    goods.partyMonths,
    (r) => r.partyId === party.id,
    { partyId: party.id, monthStartTime: monthStart, searchDays: 0, dedicated: false },
  );

  // The dedicated-shopping claim, checked against the printed head-count; a
  // month that holds the claim reads the printed multiple it earns.
  let crowdMultiplier;
  if ((claimDedicated && !partyMonth.dedicated) || partyMonth.dedicated) {
    const crowd = marketRules(["crowdSize", "crowdMultiplier"]);
    if (!crowd) return printedError("marketRulesProse");
    if (claimDedicated && !partyMonth.dedicated) {
      if (partySize(party.id) < crowd.crowdSize) return err("partyTooSmall", { crowd: crowd.crowdSize });
      partyMonth.dedicated = true;
    }
    crowdMultiplier = crowd.crowdMultiplier;
  }

  const totalsRow = ensureRow(
    goods.totals,
    (r) => r.itemKey === key,
    { itemKey: key, band: band.band, monthStartTime: monthStart, bought: 0, sold: 0, pctStock: 0, pctStockRolled: false, pctStockDetail: "" },
  );
  const ledgerRow = ensureRow(
    goods.ledger,
    (r) => r.partyId === party.id && r.itemKey === key,
    { partyId: party.id, itemKey: key, band: band.band, monthStartTime: monthStart, bought: 0, sold: 0 },
  );

  // %-cells: the party's own find (effective class), then the market's
  // all-parties stock (true class) — both rolled once per month and cached so a
  // re-ask can never re-roll.
  let existRow = null;
  if (cell.kind === "pct") {
    existRow = ensureRow(
      goods.existenceRolls,
      (r) => r.partyId === party.id && r.itemKey === key,
      { partyId: party.id, itemKey: key, monthStartTime: monthStart, exists: false, detail: "" },
    );
    if (!existRow.detail) {
      const roll = await d100();
      existRow.exists = roll <= cell.chance;
      existRow.detail = `d100 ${roll} vs ${cell.chance}%`;
    }
  }
  if (marketCell.kind === "pct" && !totalsRow.pctStockRolled) {
    // Party roll first (above): it floors the stock, and when the floor
    // already decides the answer no market roll is spent.
    const partyFound = Boolean(existRow?.exists);
    const { marketTotalMultiplier } = rules;
    let plan = pctMarketStock(marketCell.chance, { marketTotalMultiplier, partyFound });
    if (!plan) plan = pctMarketStock(marketCell.chance, { marketTotalMultiplier, partyFound, d100: await d100() });
    totalsRow.pctStock = plan.stock;
    totalsRow.pctStockRolled = true;
    totalsRow.pctStockDetail = plan.detail;
  }

  const room = remainingFor({
    cell,
    marketCell,
    direction,
    ledgerRow,
    totalsRow,
    doubled: Boolean(partyMonth.dedicated),
    crowdMultiplier,
    marketTotalMultiplier: rules.marketTotalMultiplier,
    extraSearchDays: Number(partyMonth.searchDays ?? 0),
    exists: cell.kind === "qty" ? marketCell.kind !== "qty" : Boolean(existRow?.exists),
    pctStock: Number(totalsRow.pctStock ?? 0),
  });
  return { band, cell, marketCell, monthStart, key, party, partyMonth, totalsRow, ledgerRow, existRow, room, gridFallback: grid.fallback };
}, { refuse: refuseAnswer });

const marketsFlag = marketsFlagOf;

/**
 * Sale pricing and band placement for one owned item. Mundane gear sells at
 * its condition-reduced value (the reduced value also picks its availability
 * band, RR §IV.7) with demand and Bargaining applied; a magic item trades by
 * identification — apparent value short of full identification, base cost
 * (a printed multiple if self-made) at full — on the JJ transaction grid,
 * which prints the equipment availability cells and substitutes for them when
 * a world has not imported it separately. The printed figures are read here;
 * `missing` names the imported table (`printedError`'s id) a price could not
 * be worked without, and the price is then zero. `costGp` is the unit cost
 * the seller's seat reads (`costSeenBy`): a preview and the payout pass the
 * same one, so a sale never pays what its preview did not show. Omitted, the
 * item data's own `system.cost`, which holds every variation; a seat that reads
 * no figure (null: a magic item it has not identified, with no apparent value
 * printed) prices at zero, never at the item's own `system.cost`.
 * @returns {{unitCp:number, basis:string, bandValueGp:number, magic:boolean, breakdown:object[], missing:string|null}}
 */
export function salePlan(itemData, { demandSteps = 0, bargain = null, costGp: seatCostGp } = {}) {
  const costGp = seatCostGp === undefined ? Number(itemData.system?.cost ?? 0) : Number(seatCostGp ?? 0);
  const flag = marketsFlag(itemData);
  if (flag.magic) {
    const m = magicQuote({
      baseCostGp: costGp,
      apparentValueGp: apparentValueOf(itemData) ?? 0,
      identified: flag.identified ?? "none",
      selfMade: Boolean(flag.selfMade),
      direction: "sell",
      selfMadeTimes: magicPrices(["selfMadeTimes"])?.selfMadeTimes ?? null,
    });
    return {
      unitCp: m.unitCp,
      basis: m.basis,
      bandValueGp: magicBandValueGp({ baseCostGp: costGp, apparentValueGp: apparentValueOf(itemData) ?? 0, identified: flag.identified ?? "none" }),
      magic: true,
      breakdown: [{ label: m.basis, cp: m.unitCp }],
      missing: m.unpriced ? "priceProse" : null,
    };
  }
  // `costGp` is the item's price after every layer, a scavenged condition's
  // resale fraction included (`recomputeItemFields`), so the fraction is not
  // applied again here.
  const swing = bargain ? bargaining() : null;
  const category = categoryOf(itemData);
  const priced = quote({
    costGp,
    direction: "sell",
    demandSteps,
    stepFraction: stepFractionFor(category),
    bargain: swing ? bargain : null,
    bargainPct: swing ? { buy: swing.buyPct, sell: swing.sellPct } : null,
  });
  return {
    unitCp: priced.unitCp,
    basis: "base",
    bandValueGp: costGp,
    magic: false,
    breakdown: priced.breakdown,
    missing: bargain && !swing ? "bargainingProse" : null,
  };
}

let gridFallbackWarned = false;

/**
 * The availability grid a trade prices volume on — `{rows, fallback}` — or
 * null when the world has not imported it: a market without its tables
 * answers null, never breaks the sheet. A magic trade whose own grid is
 * missing falls back to the equipment grid (`fallback: true`) and the console
 * is told once per session.
 */
export function bandGridFor(magic) {
  if (magic) {
    const t = optTable("magicItems", "transactionsByMarketClass");
    if (t?.rows?.length) return { rows: t.rows, fallback: false };
  }
  const rows = optTable("availability", "equipmentAvailability")?.rows;
  if (!rows?.length) return null;
  if (magic) noteGridFallback();
  return { rows, fallback: Boolean(magic) };
}

/** Warn the console once per session that magic trades are on the equipment grid. */
function noteGridFallback() {
  if (gridFallbackWarned) return;
  gridFallbackWarned = true;
  console.warn(`${MODULE_ID} | the magic-item transaction grid is not imported; magic trades use the equipment availability grid`);
}

/**
 * The atomic sale: same monthly cells as buying, charged to the independent
 * `sold` counters. The sold document is destroyed, a stack's count lowered
 * (docs/markets/DECISIONS.md, on what a sale destroys). Runs inside
 * the market's write chain; a relayed request acts for its user, who must own
 * the seller, and a sale over the month's cap that the world's setting allows
 * reports `capWaived` as a purchase does.
 */
export const sell = marketSets.trade.command((location, payload) => {
  return serializeMarketWrite(location, () => writeSale(location, payload));
}, { refuse: refuseAnswer });

/** `sell` run inside the market's write chain. */
async function writeSale(location, payload) {
  const {
    sellerUuid,
    itemId,
    qty: rawQty,
    requestUserId = null,
    resolutionId = "",
  } = payload;
  const { merchantRanks, merchantCha } = merchantFigures(payload, judgeDeclares(requestUserId));

  const seller = await actorAt(sellerUuid);
  if (!seller) return err("noBuyer");
  if (!location?.system?.market?.goods) return err("noMarket");
  if (!senderOwns(requestUserId, seller)) return err("notYours");
  const away = awayFromMarket(seller, location, requestUserId);
  if (away) return away;
  const item = seller.items.get(itemId);
  if (!item) return err("noItem");
  const itemData = item.toObject();
  if (![ITEM_TYPE.weapon, ITEM_TYPE.armor, ITEM_TYPE.item].includes(itemData.type)) return err("untradeable");
  // Merchandise loads trade as stones through the venture engine, never here.
  if (marketsFlag(itemData).merchandise) return err("untradeable");

  const log = (location.system.market.marketLog ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  if (alreadyWritten(location, resolutionId)) return err("duplicate");

  // A sale counts units off the row and makes no second row, so every row that
  // holds a count sells by it, one that cannot be divided included.
  const own = quantityOf(itemData);
  const carried = own ? own.value : 1;
  const qty = Math.min(Math.max(1, Math.floor(Number(rawQty) || 1)), Math.max(1, carried));

  // Price first (the plan also names the band value), then availability.
  const goods = goodsOf(location);
  const partyRanks = abilityRank(seller, "Bargaining");
  const flag = marketsFlag(itemData);
  const swing = !flag.magic && (partyRanks > 0 || merchantRanks > 0) ? bargaining() : null;
  if (!flag.magic && (partyRanks > 0 || merchantRanks > 0) && !swing) return printedError("bargainingProse");
  let opposed = null;
  if (swing && partyRanks > 0 && merchantRanks > 0) {
    opposed = await opposedBargain({ trader: seller, partyRanks, merchantRanks, merchantCha, rankBonus: swing.rankBonus, payload });
  }
  const bargain = flag.magic ? null : bargainWinner({ partyRanks, merchantRanks, opposedWinner: opposed?.winner ?? null });
  // The price is the one the requesting seat reads, whichever client runs the write.
  const treasure = treasureOf(location, seller, payload);
  const plan = pricedByHand(routePrice(salePlan(itemData, { demandSteps: demandStepsFor(goods, categoryOf(itemData)), bargain, costGp: costSeenBy(item, { gm: judgeDeclares(requestUserId) }) }), location, treasure), payload);
  if (plan.missing) return printedError(plan.missing);
  if (!(plan.unitCp > 0) || !(plan.bandValueGp > 0)) return err("untradeable");

  const monthState = await monthsLimit(location, goods, {
    itemData,
    bandValueGp: plan.bandValueGp,
    magic: plan.magic,
    trader: seller,
    direction: "sold",
  });
  if (monthState?.error) return monthState;
  const { existRow, ledgerRow, totalsRow, gridFallback } = monthState ?? {};
  const remaining = monthState?.room.remaining ?? Infinity;
  const verdict = capVerdict({ qty, remaining, enforce: Boolean(getSetting("marketsEnforceCaps")) });
  if (verdict === "exceeded") return err("capExceeded", { remaining });
  const capWaived = verdict === "waived" ? remaining : null;

  const totalGp = toGp(plan.unitCp * qty);
  // The proceeds are paid out here: onto the seller, or into coin this market keeps for them.
  // Goods leave the seller only once the coin has landed.
  const earned = await adapter.grantGold(seller, totalGp, { from: location, at: location, allowMint: true, within: location, judge: judgeDeclares(requestUserId) });
  if (!earned) return err("payoutRefused");

  // Sold mundane goods leave play. A MAGIC item is the exception: it is a
  // unique physical thing, so it passes into the market's own holdings —
  // embedded on the location actor, markets flag intact — where it remains a
  // real object a party could buy back or steal.
  if (plan.magic) {
    const kept = item.toObject();
    delete kept._id;
    const stack = quantityOf(kept);
    if (stack) foundry.utils.setProperty(kept, stack.path, qty);
    await location.createEmbeddedDocuments("Item", [kept]);
  }
  if (own && carried > qty) {
    await item.update({ [own.path]: carried - qty });
  } else {
    await item.delete();
  }

  if (monthState) {
    ledgerRow.sold += qty;
    totalsRow.sold += qty;
  }
  const newLog = appendLog(log, {
    time: now(),
    type: "sale",
    note: `${seller.name}: sold ${qty}× ${itemData.name} @ ${toGp(plan.unitCp)}gp = ${totalGp}gp`,
    ref: resolutionId,
    actorUuid: seller.uuid,
    gp: totalGp,
  });
  await location.update({
    "system.market.goods.ledger": goods.ledger,
    "system.market.goods.existenceRolls": goods.existenceRolls,
    "system.market.goods.totals": goods.totals,
    "system.market.goods.partyMonths": goods.partyMonths,
    ...(treasure ? { "system.market.goods.treasureSales": salesWith(location, treasure.partyId, plan.bandValueGp * qty) } : {}),
    "system.market.marketLog": newLog,
  });

  const lines = [
    `<strong>${game.i18n.format(`${LANG}.trade.soldLine`, { seller: seller.name, qty, name: itemData.name, location: location.name })}</strong>`,
    ...plan.breakdown.filter((b) => b.label !== "demandUnpriced").map((b) => `${game.i18n.localize(`${LANG}.trade.stage.${b.label}`)}: ${toGp(b.cp)}gp`),
    opposed ? opposed.detail : null,
    `<strong>${game.i18n.format(`${LANG}.trade.earnedLine`, { total: totalGp })}</strong>`,
  ].filter(Boolean);
  await postCard(location, seller, lines.join("<br>"));
  const gmLines = gmDetailLines({ existRow });
  if (gmLines.length) await postGmNote({ location, trader: seller, html: gmLines.join("<br>") });
  if (treasure) await officialAsks({ location, seller, treasure, goods: `${qty}× ${itemData.name}`, valueGp: plan.bandValueGp * qty });

  Hooks.callAll(HOOKS.SOLD, { location, seller, itemName: itemData.name, qty, totalGp });
  return { ok: true, qty, unitGp: toGp(plan.unitCp), totalGp, ...(gridFallback ? { gridFallback } : {}), ...(capWaived != null ? { capWaived } : {}) };
}

/**
 * Post one further dedicated day of searching the market (RR §VIII.6:
 * soliciting is a dedicated activity repeatable each day, setting-gated
 * here). Like every dedicated day it POSTS now and RESOLVES when its day
 * has passed — the due-work sweep then raises the party's per-item cap by
 * one base increment and takes a fresh look for scarce goods.
 */
export function postSearchDay(location, request) {
  return serializeMarketWrite(location, () => writeSearchDay(location, request));
}

/** `postSearchDay` run inside the market's write chain. */
async function writeSearchDay(location, { actorUuid, requestUserId = null, resolutionId = "" }) {
  if (!getSetting("marketsExtendedSearch")) return err("searchDisabled");
  if (!location?.system?.market?.goods) return err("noMarket");
  const trader = await actorAt(actorUuid);
  if (!trader) return err("noBuyer");
  if (!senderOwns(requestUserId, trader)) return err("notYours");
  const goods = location.system.market.goods;
  const actions = (goods.actions ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  if (resolutionId && actions.some((a) => a.id === resolutionId)) return err("duplicate");
  const t = now();
  const party = partyOf(trader);
  actions.push({
    id: resolutionId || foundry.utils.randomID(),
    kind: "extraSearch",
    partyId: party.id,
    actorUuid: trader.uuid,
    category: "",
    cargoSt: 0,
    postedTime: t,
    resolveTime: t + secondsPerDay(),
    status: "pending",
    detail: "",
  });
  const log = (location.system.market.marketLog ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  const newLog = appendLog(log, { time: t, type: "extraSearch", note: `${trader.name}: extended search day posted`, actorUuid: trader.uuid, gp: 0 });
  await location.update({ "system.market.goods.actions": actions, "system.market.marketLog": newLog });
  return { ok: true, resolveTime: t + secondsPerDay() };
}

/**
 * Resolve due extended-search days (called FIRST in the due-work sweep, as
 * its own write, so the rest of the sweep reads the raised caps). Each one
 * adds a base increment to the party's month and clears its failed %-finds
 * so the next ask re-rolls — successes stay found. It runs inside the
 * market's write chain, which `processImports` holds for the whole sweep.
 */
export async function resolveSearchDayActions(location, t = now()) {
  const goodsRaw = location.system.market?.goods;
  if (!goodsRaw) return 0;
  const actions = (goodsRaw.actions ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  const due = actions.filter((a) => a.kind === "extraSearch" && a.status === "pending" && Number(a.resolveTime) <= t);
  if (!due.length) return 0;
  const monthStart = marketMonthStart(t);
  const goods = goodsOf(location);
  goods.partyMonths = thisMonth(goods.partyMonths, monthStart);
  goods.existenceRolls = thisMonth(goods.existenceRolls, monthStart);
  const log = (location.system.market.marketLog ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  for (const action of due) {
    action.status = "done";
    const partyMonth = ensureRow(
      goods.partyMonths,
      (r) => r.partyId === action.partyId,
      { partyId: action.partyId, monthStartTime: monthStart, searchDays: 0, dedicated: false },
    );
    partyMonth.searchDays += 1;
    goods.existenceRolls = goods.existenceRolls.filter((r) => r.partyId !== action.partyId || r.exists);
    log.push({ time: t, type: "extraSearch", note: game.i18n.format(`${LANG}.trade.searchDayLog`, { party: action.partyId, days: partyMonth.searchDays }) });
    const trader = await actorAt(action.actorUuid);
    if (trader) {
      await postCard(location, trader, `<strong>${game.i18n.format(`${LANG}.trade.searchDayDone`, { name: trader.name, days: partyMonth.searchDays })}</strong>`);
    }
  }
  await location.update({
    "system.market.goods.actions": actions,
    "system.market.goods.partyMonths": goods.partyMonths,
    "system.market.goods.existenceRolls": goods.existenceRolls,
    "system.market.marketLog": log,
  });
  return due.length;
}

/* ------------------------- socket relays ------------------------- */

registerHandler("marketsPurchase", async ({ locationUuid, ...payload }) => {
  const location = await actorAt(locationUuid);
  if (!location) return err("noMarket");
  return purchase(location, payload);
});

registerHandler("marketsSale", async ({ locationUuid, ...payload }) => {
  const location = await actorAt(locationUuid);
  if (!location) return err("noMarket");
  return sell(location, payload);
});

registerHandler("marketsSearchDay", async ({ locationUuid, ...payload }) => {
  const location = await actorAt(locationUuid);
  if (!location) return err("noMarket");
  return postSearchDay(location, payload);
});

/**
 * Tell this seat's user that a purchase, sale or order went over the month's
 * availability cap with the world's setting allowing it. The engine runs on
 * the market's writer, which is not always this seat, so the result carries the
 * figure (`capWaived`) and the seat that asked says it.
 * @param {*} result  What the engine answered.
 * @returns {*} `result`, unchanged.
 */
export function noteCapWaived(result) {
  if (result?.capWaived != null) notifyGuidance("warn", game.i18n.format(`${LANG}.trade.capWaived`, { remaining: result.capWaived }));
  return result;
}

/**
 * Buy: relay to the connected GM's client, whoever asks; with no GM connected
 * write here when this seat owns the location and the buyer, else ask the GM.
 */
export async function performPurchase(location, payload) {
  if (writerElsewhere()) return noteCapWaived(await executeAsGM("marketsPurchase", { locationUuid: location.uuid, ...payload }));
  const canLocal = game.user.isGM || (location.isOwner && (await fromUuid(payload.buyerUuid).catch(() => null))?.isOwner);
  if (canLocal) return noteCapWaived(await purchase(location, { ...payload, requestUserId: game.user.isGM ? null : game.user.id }));
  return noteCapWaived(await executeAsGM("marketsPurchase", { locationUuid: location.uuid, ...payload }));
}

/** Sell, routed as `performPurchase` is, by the seller's ownership. */
export async function performSell(location, payload) {
  if (writerElsewhere()) return noteCapWaived(await executeAsGM("marketsSale", { locationUuid: location.uuid, ...payload }));
  const canLocal = game.user.isGM || (location.isOwner && (await fromUuid(payload.sellerUuid).catch(() => null))?.isOwner);
  if (canLocal) return noteCapWaived(await sell(location, { ...payload, requestUserId: game.user.isGM ? null : game.user.id }));
  return noteCapWaived(await executeAsGM("marketsSale", { locationUuid: location.uuid, ...payload }));
}

/** Post an extended-search day: relayed to the connected GM's client, else written here by a seat that owns the location. */
export async function performSearchDay(location, payload) {
  if (writerElsewhere()) return executeAsGM("marketsSearchDay", { locationUuid: location.uuid, ...payload });
  const canLocal = location.isOwner;
  if (canLocal) return postSearchDay(location, { ...payload, requestUserId: game.user.isGM ? null : game.user.id });
  return executeAsGM("marketsSearchDay", { locationUuid: location.uuid, ...payload });
}
