// @ts-check
/**
 * The month's limit on the magic items a market buys (TT p. 27): counted by
 * rarity over every seller there, with what each covenant sold kept apart. A
 * chance of one more is rolled when a sale first needs it, or by the press of
 * whoever owns the place. A limit or a count typed by hand stands over the worked one.
 */
import { effectiveMarketClass } from "../../henchmen/engine/recruitment.mjs";
import { ensureMarketClass } from "../../henchmen/rules/availability.mjs";
import { now } from "../../henchmen/time.mjs";
import { costSeenBy } from "../../equipment/properties.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { apparentValueOf, magicKnowledge } from "../../lib/item-model.mjs";
import { defineActs } from "../../lib/market-acts.mjs";
import { placesReady } from "../../lib/place.mjs";
import { quantityOf } from "../../lib/storage-logic.mjs";
import { optTable } from "../../lib/tables.mjs";
import { actorOfUuid } from "../../lib/util.mjs";
import { monthStart } from "../../lib/world-time.mjs";
import { capVerdict, marketsFlagOf } from "../rules/goods.mjs";
import { rarityOf, soldIn, standingOf, withLimit, withSold } from "../rules/magic-sales.mjs";
import { magicBandValueGp } from "../rules/pricing.mjs";
import { getSetting } from "../settings.mjs";
import { err, pressOf, TRADE, unlessPassed } from "./market-writes.mjs";
import { partyOf } from "./parties.mjs";
import { printedError } from "./printed.mjs";

/**
 * @typedef {import("../rules/magic-sales.mjs").RarityRow} RarityRow
 * @typedef {import("../rules/magic-sales.mjs").SoldRow} SoldRow
 * @typedef {import("../rules/magic-sales.mjs").LimitRow} LimitRow
 * @typedef {import("../rules/magic-sales.mjs").Standing} Standing
 * @typedef {import("./market-writes.mjs").Answer} Answer
 * @typedef {{magicSales?: SoldRow[], magicLimits?: LimitRow[], magicStock?: {divisor: number | null}, salesDivisor?: number | null}} SalesGoods
 * @typedef {{name: string, system: {marketClass: number | null, market: {goods: SalesGoods} | null}}} Place
 * @typedef {{items: {get: (id: string) => {toObject: () => object} | undefined}}} Seller
 * @typedef {{sellerUuid?: string, itemId?: string, qty?: number, requestUserId?: string | null}} SaleAsk
 * @typedef {{standing: Standing, counted: Record<string, unknown>, waived: number | null, detail: string}} Counted a sale that may go on: the market's changes that count it, the room it went over by leave of the setting, and the Judge's roll record
 */

const SOLD = "system.market.goods.magicSales";
const LIMITS = "system.market.goods.magicLimits";
const D100 = "1d100";

/** A percent to two decimals: a share of the market leaves chances under one in a hundred. */
export const percentOf = (/** @type {number} */ chance) => Number(chance.toFixed(2));

const d100 = async () => /** @type {number} */ ((await new Roll(D100).evaluate()).total);

/** @type {(chance: number) => Promise<number>} a throw to set against a chance; one with a fraction takes a second pair of dice for the hundredths */
const throwFor = async (chance) => (Number.isInteger(chance) ? d100() : percentOf(await d100() - 1 + await d100() / 100));

/** @type {() => number} the start of the market month */
const month = () => monthStart(now()) ?? 0;

/** @type {(place: unknown) => Place} */
const asPlace = (place) => /** @type {Place} */ (place);

/** @type {(trader: unknown) => string} the id a trader's covenant is counted under, "" for no trader */
const covenantOf = (trader) => (trader ? /** @type {{id: string}} */ (partyOf(trader)).id : "");

/** @type {(place: Place) => SalesGoods} */
const goodsAt = (place) => place.system.market?.goods ?? {};

/** @type {<R extends object>(rows: R[] | undefined) => R[]} */
const plain = (rows = []) => rows.map((row) => ({ ...(/** @type {{toObject?: () => typeof row}} */ (row).toObject?.() ?? row) }));

/**
 * The imported grid, or null where it is not imported or the automation is off.
 * @returns {RarityRow[] | null}
 */
export function salesRows() {
  if (!automationOn("marketsMagicSales")) return null;
  const table = /** @type {{rows?: RarityRow[]} | null} */ (/** @type {unknown} */ (optTable("magicItems", "transactionsByRarity")));
  return table?.rows?.length ? table.rows : null;
}

/**
 * Every rarity's month at a market, at the class a trader sells at there, and
 * what the trader's covenant sold of it; null with no grid or no class.
 * @param {unknown} location
 * @param {unknown} trader
 * @returns {(Standing & {own: number, row: RarityRow})[] | null}
 */
export function salesStandings(location, trader) {
  const rows = salesRows();
  const place = asPlace(location);
  /** @type {unknown} */
  const found = trader ? effectiveMarketClass(/** @type {never} */ (place), /** @type {never} */ (trader)) : place.system.marketClass;
  const marketClass = /** @type {number | null} */ (found);
  if (!rows || marketClass === null) return null;
  const { magicSales, magicLimits, magicStock, salesDivisor } = goodsAt(place);
  const at = { marketClass, divisor: salesDivisor ?? magicStock?.divisor ?? null, month: month(), sold: magicSales ?? [], limits: magicLimits ?? [] };
  const partyId = covenantOf(trader);
  return rows.map((row) => ({ ...standingOf(row, at), own: soldIn(at.sold, { rarity: row.rarity, month: at.month, partyId }), row }));
}

/**
 * One value's month at a market, as a trader sells there.
 * @param {unknown} location
 * @param {unknown} trader
 * @param {number} valueGp
 */
function standingFor(location, trader, valueGp) {
  const all = salesStandings(location, trader);
  const row = all && rarityOf(valueGp, all.map((one) => one.row));
  return all?.find((one) => one.row === row) ?? null;
}

/**
 * What the sale window says of the room left, null where the month's limit does not count a sale.
 * @param {unknown} location
 * @param {unknown} trader
 * @param {number} valueGp
 * @returns {{status: string, rarity: string, remaining: number, chance: number} | null}
 */
export function salesRoom(location, trader, valueGp) {
  const at = standingFor(location, trader, valueGp);
  if (!at) return null;
  const none = at.pending ? "buysChance" : "buysNone";
  return { status: at.room > 0 ? "buysMore" : none, rarity: rarityName(at.rarity), remaining: at.room, chance: percentOf(at.chance) };
}

/** @type {(rarity: string) => string} */
export const rarityName = (rarity) => game.i18n.localize(`ACKS-MARKETS.magic.rarities.${rarity}`);

/** @type {(at: Standing) => {error: string, [detail: string]: unknown}} */
const refusal = ({ rarity, room, limit }) => err(room > 0 ? "salesShort" : "salesSpent", { rarity: rarityName(rarity), remaining: room, limit });

/** @type {(qty: number, remaining: number) => "ok" | "waived" | "exceeded"} */
const verdictOf = (qty, remaining) => capVerdict({ qty, remaining, enforce: Boolean(getSetting("marketsEnforceCaps")) });

/** @type {(item: object, gm: boolean) => boolean} whether a seat knows an item is magic; what it does not know sells as any other goods, and the limit does not give it away */
export const foundBy = (item, gm) => /** @type {{known: boolean}} */ (magicKnowledge(/** @type {never} */ (item), { isGM: gm })).known;

/**
 * The rule against so many of one value, undefined where the month's limit does not count a sale. A chance not thrown
 * yet refuses nobody: the sale throws it.
 * @param {unknown} location
 * @param {unknown} trader
 * @param {{valueGp: number, qty: number}} sale
 * @returns {ReturnType<typeof refusal> | null | undefined}
 */
export function salesRule(location, trader, { valueGp, qty }) {
  const at = standingFor(location, trader, valueGp);
  return at ? ruleAt(at, qty) : undefined;
}

/** @type {(at: Standing, qty: number) => ReturnType<typeof refusal> | null} */
const ruleAt = (at, qty) => (!at.pending && verdictOf(qty, at.room) === "exceeded" ? refusal(at) : null);

/**
 * The same rule for a press on the seller's own item, or null.
 * @param {unknown} location
 * @param {SaleAsk} request
 * @returns {Answer | null}
 */
export function salesLimitRule(location, { sellerUuid = "", itemId = "", qty = 1, requestUserId = null }) {
  const seller = /** @type {Seller | null} */ (/** @type {unknown} */ (actorOfUuid(sellerUuid)));
  const item = seller?.items.get(itemId);
  if (!item) return null;
  const data = item.toObject();
  /** @type {unknown} */
  const kept = marketsFlagOf(data);
  const flag = /** @type {{magic?: boolean, identified?: string}} */ (kept);
  const gm = !requestUserId && game.user.isGM;
  if (!foundBy(data, gm)) return null;
  /** @type {unknown} */
  const cost = costSeenBy(/** @type {never} */ (item), { gm });
  const valueGp = magicBandValueGp({ baseCostGp: Number(cost ?? 0), apparentValueGp: apparentValueOf(data) ?? 0, identified: flag.identified ?? "none" });
  return salesRule(location, seller, { valueGp, qty: Math.min(Math.max(1, Math.floor(qty)), Math.max(1, quantityOf(data)?.value ?? 1)) }) ?? null;
}

/**
 * Count a sale against the month, throwing the market's chance of one more
 * where the sale needs it. A refused sale leaves the throw for the month.
 * Null where the limit does not count sales here.
 * @param {import("../../lib/market-acts.mjs").Turn} turn
 * @param {{trader: unknown, valueGp: number, qty: number}} sale
 * @returns {Promise<Counted | {error: string, [detail: string]: unknown} | null>}
 */
export async function countSale({ location, keep }, { trader, valueGp, qty }) {
  if (!salesRows()) return null;
  await placesReady(/** @type {never} */ (location));
  await ensureMarketClass(/** @type {never} */ (location));
  let at = standingFor(location, trader, valueGp);
  if (!at) return asPlace(location).system.marketClass === null ? err("noClass", { market: location.name }) : null;
  const goods = goodsAt(asPlace(location));
  let detail = "";
  if (at.pending && qty > at.room) {
    const roll = await throwFor(at.chance);
    const limits = withLimit(plain(goods.magicLimits), { rarity: at.rarity, month: month(), roll });
    keep({ [LIMITS]: limits });
    detail = rollText(roll, at.chance);
    const worked = at.worked + (roll <= at.chance ? 1 : 0);
    at = { ...at, roll, pending: false, worked, limit: worked, room: Math.max(0, worked - at.sold) };
  }
  const refused = unlessPassed(location, ruleAt(at, qty));
  if (refused) return refused;
  const sold = withSold(plain(goods.magicSales), { rarity: at.rarity, partyId: covenantOf(trader), monthStartTime: month(), sold: at.own + qty });
  return { standing: at, counted: { [SOLD]: sold }, waived: verdictOf(qty, at.room) === "waived" ? at.room : null, detail };
}

/** @type {(roll: number, chance: number) => string} a throw against a chance, as the Judge reads it */
export const rollText = (roll, chance) => `${D100}: ${roll} / ${percentOf(chance)}%`;

/**
 * Throw a market's chance of buying one more this month.
 * @param {import("./market-writes.mjs").MarketTurn<{rarity: string, rolled?: number | null, again?: boolean}>} turn
 * @returns {Promise<Answer>}
 */
async function rollChance({ location, request: { rarity, rolled = null, again = false }, save }) {
  await ensureMarketClass(/** @type {never} */ (location));
  const at = salesStandings(location, null)?.find((one) => one.rarity === rarity);
  if (!at) return printedError("transactionsByRarity");
  if (at.roll !== null && !again) return err("salesRolled", { rarity: rarityName(rarity) });
  const roll = rolled ?? await throwFor(at.chance);
  await save({ [LIMITS]: withLimit(plain(goodsAt(asPlace(location)).magicLimits), { rarity, month: month(), roll }) }, [{ type: "magicSales", note: `${rarityName(rarity)}, ${rollText(roll, at.chance)}` }]);
  return { ok: true, roll };
}

/**
 * Write the figures typed for a rarity: the limit, blank for the grid's, and what one covenant sold this month.
 * @param {import("./market-writes.mjs").MarketTurn<{rarity: string, typed: number | null, partyId: string, sold: number | null}>} turn
 * @returns {Promise<Answer>}
 */
async function writeFigures({ location, request: { rarity, typed, partyId, sold }, save }) {
  const { magicSales, magicLimits } = goodsAt(asPlace(location));
  const whole = (/** @type {number} */ figure) => Math.max(0, Math.floor(figure));
  await save({
    [LIMITS]: withLimit(plain(magicLimits), { rarity, month: month(), typed: typed === null ? null : whole(typed) }),
    ...(sold === null ? {} : { [SOLD]: withSold(plain(magicSales), { rarity, partyId, monthStartTime: month(), sold: whole(sold) }) }),
  }, [{ type: "magicSales", note: rarityName(rarity) }]);
  return { ok: true };
}

/** @type {import("../../lib/market-acts.mjs").Act["yours"]} */
const thePlace = (location) => Promise.resolve([location]);

defineActs({
  "marketsMagicSales.roll": /** @type {import("../../lib/market-acts.mjs").Act} */ (/** @type {unknown} */ ({ rules: TRADE, yours: thePlace, run: rollChance })),
  "marketsMagicSales.figures": /** @type {import("../../lib/market-acts.mjs").Act} */ (/** @type {unknown} */ ({ yours: thePlace, run: writeFigures })),
});

/** What the owner of a place does to its month's limits: `roll` a chance, or write the `figures` typed. */
export const performMagicSales = pressOf("marketsMagicSales");
