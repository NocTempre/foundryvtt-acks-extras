// @ts-check
/**
 * A magic item commissioned from a spellcaster at a market (JJ 131): its
 * material and component costs paid at the start, the days it takes at the
 * caster's research rate, and the throw that makes it or loses it. The research
 * cost is charged when it is made, and an item not paid for waits at the market.
 */
import { LANG } from "../constants.mjs";
import * as adapter from "../../henchmen/acks-adapter.mjs";
import { ensureMarketClass } from "../../henchmen/rules/availability.mjs";
import { now } from "../../henchmen/time.mjs";
import { magicKindOf } from "../../lib/item-model.mjs";
import { defineActs } from "../../lib/market-acts.mjs";
import { judgeDeclares, senderOwns } from "../../lib/sockets.mjs";
import { optTable } from "../../lib/tables.mjs";
import { actorAt, isPrimaryGM } from "../../lib/util.mjs";
import { secondsPerDay } from "../../lib/world-time.mjs";
import { footnoteNames, isAutoFail, readLadder, readResearchProse, RESEARCH_DOC_ID, researchRateAt } from "../../magic/research-tables.mjs";
import { magicBasisOf } from "../rules/goods.mjs";
import { enchantPlan, levelFor } from "../rules/magic-commission.mjs";
import { byHand, typedCp } from "./by-hand.mjs";
import { asMarket, err, personHere, pressOf, rowOwner, TRADE, unlessPassed, writeInTurn } from "./caster-market.mjs";
import { listedSource, orderedSource } from "./catalog-sources.mjs";
import { printedError } from "./printed.mjs";
import { postCard } from "./receipt.mjs";
import { deliverGoods, traderIn, unitCostFor } from "./trade.mjs";

/**
 * @template R
 * @typedef {import("./market-writes.mjs").MarketTurn<R>} MarketTurn
 */

/**
 * @typedef {import("./caster-market.mjs").Market} Market
 * @typedef {import("./caster-market.mjs").Person} Person
 * @typedef {import("./caster-market.mjs").Answer} Answer
 * @typedef {import("./caster-market.mjs").LogRow} LogRow
 * @typedef {import("../rules/magic-commission.mjs").ResearchRow} ResearchRow
 * @typedef {{id: string, buyerUuid: string, itemName: string, sourceUuid: string, level: number, target: number, researchCp: number, completionTime: number, made: boolean}} Enchanting
 * @typedef {{uuid: string, data: object, variations?: object[]}} Source
 * @typedef {import("./caster-market.mjs").Request & {buyerUuid: string, itemName: string, sourceUuid?: string, level?: number, harder?: number, ownComponents?: boolean}} EnchantRequest
 * @typedef {{rows: ResearchRow[], levels: {smallItemLevel: number, itemLevel: number}, prose: object, smallestClass: number}} Figures
 */

/** @type {(key: string, data?: Record<string, string | number>) => string} */
const say = (key, data = {}) => game.i18n.format(`${LANG}.enchanting.${key}`, /** @type {Record<string, string>} */ (data));

/**
 * Every printed figure a magic commission reads, or null where one is not imported.
 * @returns {Figures | null}
 */
function enchantFigures() {
  const ladder = /** @type {{rungs: {level: number}[]}} */ (readLadder());
  /** @type {unknown} */
  const named = footnoteNames(/** @type {never} */ (ladder), "item");
  const rows = ladder.rungs.flatMap(({ level }) => {
    const at = /** @type {ResearchRow | null} */ (researchRateAt(ladder, level, { named: /** @type {never} */ (named) }));
    return typeof at?.throw === "number" ? [{ level, rate: at.rate, throw: at.throw }] : [];
  });
  const prose = readResearchProse();
  const levels = /** @type {{smallItemLevel?: number, itemLevel?: number} | null} */ (/** @type {unknown} */ (optTable(RESEARCH_DOC_ID, "enchanterProse")));
  const market = /** @type {{smallestClass?: number} | null} */ (/** @type {unknown} */ (optTable("magicItems", "commissionProse")));
  if (!rows.length || !prose.autoFail || !levels?.smallItemLevel || !levels.itemLevel || !market?.smallestClass) return null;
  return { rows, levels: { smallItemLevel: levels.smallItemLevel, itemLevel: levels.itemLevel }, prose, smallestClass: market.smallestClass };
}

/**
 * The rule against a magic commission at a market too small for an enchanter, or null.
 * @param {unknown} place
 */
export function enchanterRule(place) {
  const { marketClass } = asMarket(place).system;
  return marketClass === null || marketClass > (enchantFigures()?.smallestClass ?? Infinity) ? err("noEnchanter") : null;
}

/**
 * The spellcasters who could make an item here, lowest level first. A player is
 * offered the lowest that can; a Judge any of them. Whether the market is large enough is `enchanterRule`'s.
 * @param {object} itemData
 * @param {boolean} judge
 * @returns {ResearchRow[] | null} null where the figures are not imported, empty where none is able
 */
export function enchantersFor(itemData, judge) {
  const figures = enchantFigures();
  if (!figures) return null;
  const least = levelFor(magicKindOf(itemData), figures.levels);
  const able = figures.rows.filter(({ level }) => level >= least).sort((a, b) => a.level - b.level);
  return judge ? able : able.slice(0, 1);
}

/** @type {(location: Market) => Enchanting[]} */
const ordersOf = (location) => foundry.utils.deepClone([...(location.system.market?.goods.enchanting ?? [])]);

/** @type {(enchanting: Enchanting[]) => Record<string, unknown>} */
const enchantingNow = (enchanting) => ({ "system.market.goods.enchanting": enchanting });

/**
 * The magic item a commission names and what it costs to make, as the asking seat sees it.
 * @param {EnchantRequest} request
 * @returns {Promise<{entry: Source, costCp: number, refusal: null} | {entry: null, costCp: 0, refusal: Answer}>}
 */
async function magicSource({ sourceUuid = "", itemName, requestUserId = null }) {
  const entry = /** @type {Source | null} */ (await listedSource({ sourceUuid, itemName }));
  if (!entry) return { entry: null, costCp: 0, refusal: err("noSource") };
  const costGp = unitCostFor(entry, requestUserId);
  if (!magicBasisOf(entry.data, costGp).magic || costGp <= 0) return { entry: null, costCp: 0, refusal: err("untradeable") };
  return { entry, costCp: Math.round(costGp * 100), refusal: null };
}

/**
 * Commission a magic item and pay its material cost, and its component cost unless the buyer brings the components.
 * @param {MarketTurn<EnchantRequest>} turn
 * @returns {Promise<Answer>}
 */
async function writeOrder({ location, request, save }) {
  const { buyerUuid, level = 0, harder = 0, ownComponents = false, requestUserId = null, resolutionId = "" } = request;
  const { person: buyer, refusal } = await personHere(location, buyerUuid, requestUserId);
  if (!buyer) return refusal;
  const orders = ordersOf(location);
  if (orders.some(({ id }) => id === resolutionId)) return err("duplicate");
  const source = await magicSource(request);
  if (!source.entry) return source.refusal;
  await ensureMarketClass(/** @type {never} */ (location));
  const judge = judgeDeclares(requestUserId);
  const small = unlessPassed(location, enchanterRule(location));
  if (small) return small;
  const casters = enchantersFor(source.entry.data, judge);
  if (!casters) return printedError("researchLadder");
  const row = casters.find((caster) => caster.level === level) ?? casters[0];
  if (!row) return err("noEnchanter");
  const plan = enchantPlan({ costCp: source.costCp, row, harder: Math.max(0, Math.floor(harder) || 0), ownComponents });
  if (!plan) return err("untradeable");
  const { name: itemName } = /** @type {{name: string}} */ (source.entry.data);
  const gp = plan.upfrontCp / 100;
  const paid = await adapter.spendGold(/** @type {never} */ (buyer), gp, say("payReason", { name: itemName }), /** @type {never} */ ({ to: location, at: location, within: location, judge }));
  if (!paid) return err("insufficientGold");
  const t = now();
  const id = resolutionId || foundry.utils.randomID();
  orders.push({ id, buyerUuid: buyer.uuid, itemName, sourceUuid: source.entry.uuid, level: row.level, target: plan.target, researchCp: plan.researchCp, completionTime: t + plan.days * secondsPerDay(), made: false });
  await save(enchantingNow(orders), [{ type: "enchanting", note: `${buyer.name}: commissioned ${itemName} (level ${row.level}, ${plan.days} days)`, actorUuid: buyer.uuid, gp: -gp }]);
  const esc = foundry.utils.escapeHTML;
  const line = say("placedLine", { buyer: esc(buyer.name), name: esc(itemName), days: plan.days, gp, later: plan.researchCp / 100 });
  await postCard(location, buyer, `<strong>${line}</strong>${ownComponents ? `<br>${say("ownComponentsLine")}` : ""}`);
  return { ok: true, days: plan.days, gp };
}

/**
 * Charge the research cost of an item that is made, and hand it over.
 * @param {Market} location
 * @param {Enchanting} order
 * @param {boolean} judge
 * @returns {Promise<LogRow | Answer>} the ledger's row once it is handed over, else why not
 */
async function handOver(location, { buyerUuid, itemName, sourceUuid, researchCp }, judge) {
  const buyer = /** @type {Person | null} */ (await actorAt(buyerUuid));
  if (!buyer) return err("noBuyer");
  const entry = /** @type {Source | null} */ (await orderedSource({ sourceUuid, itemName }));
  if (!entry) return err("noSource");
  const gp = researchCp / 100;
  const paid = await adapter.spendGold(/** @type {never} */ (buyer), gp, say("payReason", { name: itemName }), /** @type {never} */ ({ to: location, at: location, within: location, judge }));
  if (!paid) return err("insufficientGold");
  await deliverGoods(/** @type {never} */ (buyer), /** @type {never} */ ({ entry, qty: 1 }));
  const esc = foundry.utils.escapeHTML;
  await postCard(location, buyer, `<strong>${say("doneLine", { buyer: esc(buyer.name), name: esc(itemName), gp })}</strong>`);
  return { time: now(), type: "enchanted", note: `${buyer.name}: ${itemName} made`, actorUuid: buyer.uuid, gp: -gp };
}

/**
 * Pay for an item that is made and take it.
 * @param {MarketTurn<import("./caster-market.mjs").Request & {id: string}>} turn
 * @returns {Promise<Answer>}
 */
async function writeCollect({ location, request: { id, requestUserId = null }, save }) {
  const orders = ordersOf(location);
  const order = orders.find((row) => row.id === id && row.made);
  if (!order) return err("notPending");
  const { person, refusal } = await personHere(location, order.buyerUuid, requestUserId);
  if (!person) return refusal;
  const done = await handOver(location, order, judgeDeclares(requestUserId));
  if (!("time" in done)) return /** @type {Answer} */ (done);
  await save(enchantingNow(orders.filter((row) => row !== order)), [/** @type {LogRow} */ (done)]);
  return { ok: true };
}

/**
 * Withdraw a commission. What was paid stays paid.
 * @param {MarketTurn<import("./caster-market.mjs").Request & {id: string}>} turn
 * @returns {Promise<Answer>}
 */
async function writeDrop({ location, request: { id, requestUserId = null }, save }) {
  const orders = ordersOf(location);
  const order = orders.find((row) => row.id === id);
  if (!order) return err("notPending");
  const buyer = await actorAt(order.buyerUuid);
  if (!senderOwns(requestUserId, /** @type {never} */ (buyer ?? location))) return err("notYours");
  await save(enchantingNow(orders.filter((row) => row !== order)), [{ type: "enchanting", note: `${order.itemName}: commission withdrawn`, actorUuid: order.buyerUuid, gp: 0 }]);
  return { ok: true };
}

/**
 * Change an order before its throw is made: the number it needs, the days left and what is still to pay.
 * @param {MarketTurn<import("./caster-market.mjs").Request & {id: string, target?: number | null, days?: number | null, researchGp?: number | null}>} turn
 * @returns {Promise<Answer>}
 */
async function writeAdjust({ location, request: { id, target = null, days = null, researchGp = null, requestUserId = null }, save }) {
  const orders = ordersOf(location);
  const order = orders.find((row) => row.id === id && !row.made);
  if (!order) return err("notPending");
  const buyer = await actorAt(order.buyerUuid);
  if (!senderOwns(requestUserId, /** @type {never} */ (buyer ?? location))) return err("notYours");
  const t = now();
  const [aim, left] = [byHand(target, requestUserId), byHand(days, requestUserId)];
  const before = { target: order.target, completionTime: order.completionTime, researchCp: order.researchCp };
  Object.assign(order, {
    target: aim ?? before.target,
    completionTime: left === null ? before.completionTime : t + left * secondsPerDay(),
    researchCp: typedCp(researchGp, before.researchCp, requestUserId),
  });
  const note = `${order.itemName}: set by hand to ${order.target}+, ${left === null ? "days as they were" : `${left} days`}, ${order.researchCp / 100}gp to pay (from ${before.target}+, ${before.researchCp / 100}gp)`;
  await save(enchantingNow(orders), [{ type: "enchanting", note, actorUuid: order.buyerUuid, gp: 0 }]);
  return { ok: true };
}

/**
 * End the commission whose days have passed: the throw is made, and the item handed over, held for its price, or lost.
 * @param {Market} location
 * @param {Enchanting} order marked `made` where the item waits for its price
 * @param {object} prose the printed failures of the unmodified die
 * @returns {Promise<LogRow>}
 */
async function finish(location, order, prose) {
  const { itemName, target, researchCp, buyerUuid } = order;
  const roll = await new Roll("1d20").evaluate();
  const made = !isAutoFail(/** @type {never} */ (prose), roll.total) && roll.total >= target;
  const esc = foundry.utils.escapeHTML;
  const buyer = /** @type {Person | null} */ (await actorAt(buyerUuid));
  /** @type {(text: string) => Promise<unknown>} */
  const card = async (text) => buyer && postCard(location, buyer, `<strong>${text}</strong>`);
  if (!made) {
    await card(say("lostLine", { name: esc(itemName), roll: roll.total, target }));
    return { time: now(), type: "enchanted", note: `${itemName}: failed (${roll.total} against ${target}+)`, actorUuid: buyerUuid, gp: 0 };
  }
  const done = await handOver(location, order, false);
  if ("time" in done) return /** @type {LogRow} */ (done);
  order.made = true;
  await card(say("waitsLine", { name: esc(itemName), gp: researchCp / 100 }));
  return { time: now(), type: "enchanted", note: `${itemName}: made, waiting to be paid for`, actorUuid: buyerUuid, gp: 0 };
}

/**
 * End every commission whose days have passed, called in the due-work sweep inside the write chain. The primary
 * Judge's seat alone does it, which takes coin unasked.
 * @param {Market} location
 * @param {number} t
 * @returns {Promise<number>} how much was settled
 */
export async function resolveEnchanting(location, t) {
  const orders = ordersOf(location);
  const due = orders.filter(({ made, completionTime }) => !made && completionTime <= t);
  const figures = enchantFigures();
  if (!due.length || !figures || !isPrimaryGM()) return 0;
  /** @type {LogRow[]} */
  const rows = [];
  for (const order of due) rows.push(await finish(location, order, figures.prose));
  await writeInTurn(location, enchantingNow(orders.filter((order) => order.made || !due.includes(order))), rows);
  return due.length;
}

defineActs({
  "marketsEnchanting.order": { rules: TRADE, writes: traderIn("buyerUuid"), run: writeOrder },
  "marketsEnchanting.collect": { rules: TRADE, writes: rowOwner(ordersOf, ({ buyerUuid }) => buyerUuid), run: writeCollect },
  "marketsEnchanting.drop": { rules: TRADE, writes: rowOwner(ordersOf, ({ buyerUuid }) => buyerUuid), run: writeDrop },
  "marketsEnchanting.adjust": { rules: TRADE, writes: rowOwner(ordersOf, ({ buyerUuid }) => buyerUuid), run: writeAdjust },
});

/** Ask for a magic commission's act (`order`, `collect`, `drop`, `adjust`) from any seat. */
export const performEnchanting = pressOf("marketsEnchanting");
