// @ts-check
/**
 * A good's price for the month in one market (RR p. 375): the roll that makes it, the Judge's
 * press that makes it before anyone solicits, and the price a Judge types in its place. Its steps
 * hold the market's demand, so only a Judge is shown them.
 */
import { LANG } from "../constants.mjs";
import { worldSeason } from "../../formation/season.mjs";
import { ensureMarketClass } from "../../henchmen/rules/availability.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { gpLabel } from "../../lib/figure-text.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { defineActs } from "../../lib/market-acts.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { traceLine } from "../../lib/roll-dialog.mjs";
import { judgeDeclares } from "../../lib/sockets.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { merchMarketPriceCp } from "../rules/arbitrage.mjs";
import { err, pressOf, TRADE } from "./caster-market.mjs";
import { demandFor, merchandiseFor } from "./merchandise.mjs";
import { priceShifts, printedError } from "./printed.mjs";
import { marketMonthStart } from "./trade.mjs";

/**
 * @template R
 * @typedef {import("./market-writes.mjs").MarketTurn<R>} MarketTurn
 */

const PRICE_PREFIX = `${LANG}.monthPrice`;
const loc = makeLoc(PRICE_PREFIX);
const CP_PER_GP = 100;

/**
 * @typedef {import("./price-drift.mjs").PriceRow} PriceRow
 * @typedef {{key: string, label: string, pricePerStoneGp: number, priceStepGp: number}} Good
 * @typedef {{stepDie: string, stepLess: number, largeClassEdge: number, largeClassShift: number, smallClassEdge: number, smallClassShift: number, sowingShift: number, harvestShift: number}} Shifts
 * @typedef {{key: string, value: number}} StepPart
 * @typedef {{row: PriceRow, good: Good, parts: StepPart[], steps: number, roll: Roll | null}} RolledPrice
 * @typedef {{category: string, priceGp?: number | null, rolled?: number | null, other?: number, again?: boolean, requestUserId?: string | null}} PriceAsk `rolled` and `other` are the dice and the steps a hand gave the roll, `again` rolls over a price that stands
 * @typedef {import("./caster-market.mjs").Market} Market
 * @typedef {import("./caster-market.mjs").Answer} Answer
 */

/** @type {(category: string) => Good | null} */
const goodOf = (category) => /** @type {Good | null} */ (/** @type {unknown} */ (merchandiseFor(category)));

/**
 * Roll one good's price for a month.
 * @param {unknown} goods the market's goods record
 * @param {{category: string, marketClass: number | null, monthStart: number, rolled?: number | null, other?: number}} ask
 * @returns {Promise<RolledPrice | null>} null where the class, the good or the printed roll is missing
 */
async function rollPrice(goods, { category, marketClass, monthStart, rolled = null, other = 0 }) {
  const good = goodOf(category);
  const shifts = /** @type {Shifts | null} */ (priceShifts());
  if (marketClass === null || !good || !shifts) return null;
  const roll = rolled === null ? await new Roll(shifts.stepDie).evaluate() : null;
  const dice = roll?.total ?? rolled ?? 0;
  const grain = category === "grainVegetables";
  const season = grain ? worldSeason()?.key ?? "" : "";
  const demand = demandFor(/** @type {never} */ (goods), category);
  const stepCp = Math.max(1, Math.round(good.priceStepGp * CP_PER_GP));
  const basePriceCp = Math.round(good.pricePerStoneGp * CP_PER_GP);
  const { priceCp, steps } = merchMarketPriceCp({ ...shifts, basePriceCp, stepCp, rolled: dice, dm: demand + other, marketClass, grain, season });
  const thrown = dice - shifts.stepLess;
  const parts = [
    { key: "dice", value: thrown },
    { key: "demand", value: demand },
    { key: "place", value: steps - thrown - demand - other },
    { key: "other", value: other },
  ];
  const detail = `${shifts.stepDie} - ${shifts.stepLess}: ${thrown} → ${signed(steps)} steps${season ? `, ${season}` : ""}`;
  return { row: { category, monthStartTime: monthStart, priceCp, detail }, good, parts, steps, roll };
}

/**
 * The month's price of a good, rolled onto the list it is given where the month has none yet.
 * @param {unknown} goods
 * @param {PriceRow[]} prices changed in place
 * @param {string} category
 * @param {number | null} marketClass
 * @param {number} monthStart
 * @returns {Promise<PriceRow | null>}
 */
export async function ensureMerchPrice(goods, prices, category, marketClass, monthStart) {
  const standing = prices.find((row) => row.category === category && row.monthStartTime === monthStart);
  if (standing) return standing;
  const made = await rollPrice(goods, { category, marketClass, monthStart });
  if (made) prices.push(made.row);
  return made?.row ?? null;
}

/** Whether a price rolls itself when a day of soliciting or a city's duty first needs it. */
export const priceRollsItself = () => automationOn("marketsMonthPrice");

/**
 * The month's price of the good a day of soliciting or a city's duty asks after: rolled onto the list where none stands and prices roll themselves.
 * @param {unknown} location
 * @param {unknown} action the day, or the good alone
 * @param {unknown} list the month's prices, changed in place
 * @param {number} monthStart
 * @returns {Promise<PriceRow | null>}
 */
export async function monthPriceOf(location, action, list, monthStart) {
  const { category } = /** @type {{category: string}} */ (action);
  const { marketClass, market } = /** @type {Market} */ (location).system;
  const prices = /** @type {PriceRow[]} */ (list);
  if (priceRollsItself()) return ensureMerchPrice(market?.goods, prices, category, marketClass, monthStart);
  return prices.find((row) => row.category === category && row.monthStartTime === monthStart) ?? null;
}

/**
 * Tell the Judges what a price was rolled from.
 * @param {{name: string}} place
 * @param {RolledPrice} made
 */
async function tellJudges(place, { row, good, parts, steps, roll }) {
  const said = parts.filter(({ key, value }) => key === "dice" || value !== 0).map(({ key, value }) => `${loc(`part.${key}`)} ${signed(value)}`).join(", ");
  await postToJudges({
    content: renderRollCard({
      title: loc("cardTitle"),
      subtitle: place.name,
      sections: [{ rows: [{ name: good.label, detail: said, trace: roll ? traceLine(roll) : "", total: signed(steps), outcome: loc("perStone", { gp: gpLabel(row.priceCp / CP_PER_GP) }), emphasis: "neutral" }] }],
      lines: [loc("cardLine", { gp: gpLabel(good.pricePerStoneGp) })],
      labels: { total: loc("steps") },
    }),
    speaker: { alias: place.name },
    ...(roll ? { rolls: [roll] } : {}),
  });
}

/**
 * Write a good's price for the month: the one typed, else a roll. A roll writes over a price that stands only when asked `again`.
 * @param {MarketTurn<PriceAsk>} turn
 * @returns {Promise<Answer>}
 */
async function writePrice({ location, request: { category, priceGp = null, rolled = null, other = 0, again = false, requestUserId = null }, save }) {
  if (!judgeDeclares(requestUserId)) return err("priceJudge");
  const good = goodOf(category);
  if (!good) return err("noCategory");
  await ensureMarketClass(/** @type {never} */ (location));
  const goods = /** @type {{merchPrices: Array<PriceRow & {toObject?: () => PriceRow}>}} */ (/** @type {unknown} */ (location.system.market?.goods));
  const monthStart = marketMonthStart();
  const rows = goods.merchPrices.map((row) => row.toObject?.() ?? foundry.utils.deepClone(row));
  const others = rows.filter((row) => !(row.category === category && row.monthStartTime === monthStart));
  if (priceGp === null && others.length < rows.length && !again) return err("priceStands", { good: good.label });
  const typed = priceGp === null ? null : { category, monthStartTime: monthStart, priceCp: Math.max(0, Math.round(priceGp * CP_PER_GP)), detail: loc("byHand") };
  const made = typed ? null : await rollPrice(goods, { category, marketClass: location.system.marketClass, monthStart, rolled, other });
  const row = typed ?? made?.row;
  if (!row) return priceShifts() ? err("noClass", { market: location.name }) : printedError("priceShiftProse");
  await save({ "system.market.goods.merchPrices": [...others, row] }, [{ type: "priceSet", note: good.label }]);
  if (made) await tellJudges(location, made);
  return { ok: true, good: good.label, gp: gpLabel(row.priceCp / CP_PER_GP) };
}

defineActs({
  "marketsMonthPrice.price": { rules: TRADE, run: writePrice },
});

/** The Judge's act on a good's price for the month (`price`, asked as `PriceAsk`). */
export const performMonthPrice = pressOf("marketsMonthPrice");
