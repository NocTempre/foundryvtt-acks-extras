// @ts-check
/**
 * Spellcasting services at a market (RR 172-173): the month's count of castings
 * for sale, a casting or a perpetual spell hired, a character's day of selling
 * their own, and the monthly fees of the perpetual spells the market sustains.
 * Every write runs on the market's one writer, inside its write chain.
 */
import { LANG } from "../constants.mjs";
import * as adapter from "../../henchmen/acks-adapter.mjs";
import { rollAvailability } from "../../henchmen/rules/dice.mjs";
import { ensureMarketClass } from "../../henchmen/rules/availability.mjs";
import { now } from "../../henchmen/time.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { judgeDeclares, senderOwns } from "../../lib/sockets.mjs";
import { isMissingRow, optTable } from "../../lib/tables.mjs";
import { actorAt, isPrimaryGM } from "../../lib/util.mjs";
import { monthsToDays, secondsPerDay } from "../../lib/world-time.mjs";
import { slotsOfSystem } from "../../magic/repertoire.mjs";
import { marketSets, refuseQuiet } from "../rules.mjs";
import { castingsLeft, dailySaleCap, daySales, takeCastings } from "../rules/spell-services.mjs";
import { typedCp } from "./by-hand.mjs";
import { asMarket, billMonths, err, logged, marketWriter, personHere } from "./caster-market.mjs";
import { printedError } from "./printed.mjs";
import { postCard } from "./receipt.mjs";
import { marketMonthStart } from "./trade.mjs";
import { alreadyWritten } from "./market-ledger.mjs";

/**
 * @typedef {import("../rules/spell-services.mjs").ServiceRow} ServiceRow
 * @typedef {import("../rules/spell-services.mjs").StockRow} StockRow
 * @typedef {import("../rules/spell-services.mjs").PerpetualRow} PerpetualRow
 * @typedef {{id: string, actorUuid: string, kind: string, resolveTime: number}} SellingDay
 * @typedef {{id: string, buyerUuid: string, spell: string, service: string, qty: number, monthlyCp: number, nextDueTime: number, owedCp: number}} Sustained
 * @typedef {{month: number | null, marketClass: number | null, stock: StockRow[], days: SellingDay[], perpetual: Sustained[]}} SpellState
 * @typedef {import("./caster-market.mjs").LogRow} LogRow
 * @typedef {import("./caster-market.mjs").Market} Market
 * @typedef {import("./caster-market.mjs").Person} Person
 * @typedef {import("./caster-market.mjs").Answer} Answer
 * @typedef {import("./caster-market.mjs").Request} Request
 * @typedef {Request & {buyerUuid: string, service: string, spell?: string, qty?: number, doubled?: boolean, perpetual?: boolean, feeGp?: number | null, monthlyGp?: number | null}} HireRequest
 * @typedef {Request & {actorUuid: string, kind: string}} SellRequest
 * @typedef {Request & {id: string, act: "pay" | "end"}} SustainRequest
 */

/** @type {(key: string, data?: Record<string, string | number>) => string} */
const say = (key, data = {}) => game.i18n.format(`${LANG}.spells.${key}`, /** @type {Record<string, string>} */ (data));

/** A month of the world calendar in seconds, 0 where it has none and no monthly fee falls due. */
const monthSeconds = () => (monthsToDays(1) ?? 0) * secondsPerDay();

/** The world clock's day number. */
const dayNow = () => Math.floor(now() / secondsPerDay());

/**
 * The rows of one of the availability document's tables, less those the page did not yield.
 * @template Row
 * @param {string} table
 * @returns {Row[]}
 */
function rowsOf(table) {
  /** @type {unknown} */
  const read = optTable("availability", table);
  const { rows = [] } = /** @type {{rows?: Row[]}} */ (read ?? {});
  return rows.filter((row) => !isMissingRow(/** @type {never} */ (row)));
}

/** @returns {ServiceRow[]} the imported services, empty where none are imported */
export const serviceRows = () => rowsOf("spellAvailability");

/** @returns {PerpetualRow[]} the imported perpetual fees by spell level */
const perpetualRows = () => rowsOf("perpetualSpellFees");

/**
 * A caster's printed figures for a day of selling, or null.
 * @returns {{sellsOn: number, dailyMaxFrom: number, saleDie: string} | null}
 */
export function sellingFigures() {
  /** @type {unknown} */
  const read = optTable("availability", "spellSellingProse");
  const { sellsOn = null, dailyMaxFrom = null, saleDie = "" } = /** @type {{sellsOn?: number | null, dailyMaxFrom?: number | null, saleDie?: string}} */ (read ?? {});
  return sellsOn === null || dailyMaxFrom === null || !saleDie ? null : { sellsOn, dailyMaxFrom, saleDie };
}

/**
 * How many times the fee a caster of another faith charges, or 1 where it is not imported.
 * @returns {number}
 */
export function otherFaithTimes() {
  /** @type {unknown} */
  const read = optTable("availability", "spellSellingProse");
  return /** @type {{otherFaithTimes?: number} | null} */ (read)?.otherFaithTimes ?? 1;
}

/**
 * The market's spell state as plain rows to change and write back.
 * @param {Market} location
 * @returns {SpellState}
 */
function stateOf(location) {
  const { month = null, marketClass = null, stock = [], days = [], perpetual = [] } = location.system.market?.goods.spells ?? {};
  return { month, marketClass, ...foundry.utils.deepClone({ stock: [...stock], days: [...days], perpetual: [...perpetual] }) };
}

/**
 * Write the state, with the ledger rows an act adds.
 * @param {Market} location
 * @param {SpellState} state
 * @param {LogRow[]} [rows]
 */
async function save(location, state, rows = []) {
  await location.update({
    "system.market.goods.spells": state,
    ...logged(location, rows),
  });
}

/**
 * The castings of each service here, and how many are left today.
 * @param {unknown} location
 * @returns {Array<ServiceRow & {left: number, total: number, detail: string}>} empty until the month's are rolled
 */
export function servicesAt(location) {
  const state = stateOf(asMarket(location));
  if (state.month !== marketMonthStart()) return [];
  const day = dayNow();
  return serviceRows().map((row) => {
    const stock = state.stock.find(({ service }) => service === row.service);
    return { ...row, left: castingsLeft(stock, day), total: stock?.total ?? 0, detail: stock?.detail ?? "" };
  });
}

/**
 * Whether the month's castings are still to be rolled: none are yet, or they were rolled at another market class and none has been hired.
 * @param {unknown} location
 * @returns {boolean}
 */
export function servicesDue(location) {
  const { marketClass } = asMarket(location).system;
  if (!serviceRows().length || marketClass === null) return false;
  const state = stateOf(asMarket(location));
  if (state.month !== marketMonthStart()) return true;
  return automationOn("marketsFollowClass") && state.marketClass !== null && state.marketClass !== marketClass && state.stock.every(({ used }) => used === 0);
}

/**
 * Roll how many castings of each service the market has a day, for the month (RR 172).
 * @param {SpellState} state
 * @param {number} marketClass
 */
async function rollStock(state, marketClass) {
  /** @type {StockRow[]} */
  const stock = [];
  for (const { service, byMarketClass } of serviceRows()) {
    const { quantity, detail } = await rollAvailability(byMarketClass[marketClass - 1] ?? "-", async (formula) => (await new Roll(formula).evaluate()).total);
    stock.push({ service, total: quantity, detail, day: 0, used: 0 });
  }
  state.month = marketMonthStart();
  state.marketClass = marketClass;
  state.stock = stock;
}

/**
 * Roll the month's castings where they are due, or again (`force`) for a seat that owns the place.
 * @param {Market} location
 * @param {Request & {force?: boolean}} request
 * @returns {Promise<Answer>}
 */
async function writeStock(location, { force = false, requestUserId = null }) {
  if (force && !senderOwns(requestUserId, /** @type {never} */ (location))) return err("notYours");
  await ensureMarketClass(/** @type {never} */ (location));
  const { marketClass } = location.system;
  if (marketClass === null) return err("noCharacteristics");
  if (!serviceRows().length) return printedError("spellAvailability");
  if (!force && !servicesDue(location)) return { ok: true };
  const state = stateOf(location);
  await rollStock(state, marketClass);
  await save(location, state);
  return { ok: true };
}

/**
 * A hire's terms as asked: whole castings, and the castings paid for where a caster of another faith charges more.
 * @param {HireRequest} request
 * @returns {{spell: string, qty: number, times: number, perpetual: boolean}}
 */
function hireTerms({ spell = "", qty: asked = 1, doubled = false, perpetual = false }) {
  const qty = Math.max(1, Math.floor(asked) || 1);
  return { spell: spell.trim(), qty, times: qty * (doubled ? otherFaithTimes() : 1), perpetual };
}

/**
 * What a hire costs at once and, for a perpetual spell, by the month, in gp.
 * @param {ServiceRow} row
 * @param {{times: number, perpetual: boolean}} hire `times` is the castings paid for, a doubled fee counted
 * @returns {{totalGp: number, monthlyGp: number} | null} null where the perpetual fees are not imported
 */
export function hirePrice({ level, costGp }, { times, perpetual }) {
  if (!perpetual) return { totalGp: costGp * times, monthlyGp: 0 };
  const fees = perpetualRows().find((row) => row.level === level);
  return fees ? { totalGp: fees.upfrontGp * times, monthlyGp: fees.monthlyGp * times } : null;
}

/**
 * Hire castings of one service: a spell cast now, or a perpetual one with its fee each month.
 * @param {Market} location
 * @param {HireRequest} request
 * @returns {Promise<Answer>}
 */
async function writeHire(location, request) {
  const { buyerUuid, service, requestUserId = null, resolutionId = "" } = request;
  const { spell, qty, times, perpetual } = hireTerms(request);
  const { person: buyer, refusal } = await personHere(location, buyerUuid, requestUserId);
  if (!buyer) return refusal;
  if (alreadyWritten(location, resolutionId)) return err("duplicate");
  const row = serviceRows().find((r) => r.service === service);
  if (!row) return printedError("spellAvailability");
  const state = stateOf(location);
  const day = dayNow();
  const left = state.month === marketMonthStart() ? castingsLeft(state.stock.find((r) => r.service === service), day) : 0;
  // The Judge may call on more casters than the market rolled.
  if (qty > left && !judgeDeclares(requestUserId)) return err("spellsTaken", { remaining: left });
  const worked = hirePrice(row, { times: 1, perpetual });
  // A fee a hand typed is a casting's, so the number hired and another faith's multiple still count.
  /** @type {(gp: unknown, figured: number) => number} */
  const fee = (gp, figured) => (typedCp(gp, Math.round(figured * 100), requestUserId) * times) / 100;
  const price = worked && { totalGp: fee(request.feeGp, worked.totalGp), monthlyGp: perpetual ? fee(request.monthlyGp, worked.monthlyGp) : 0 };
  if (!price) return printedError("perpetualSpellFees");
  const { totalGp, monthlyGp } = price;
  const name = spell || serviceName(row);
  const paid = await adapter.spendGold(/** @type {never} */ (buyer), totalGp, say("payReason", { qty, name }), /** @type {never} */ ({ to: location, at: location, within: location, judge: judgeDeclares(requestUserId) }));
  if (!paid) return err("insufficientGold");
  const t = now();
  state.stock = takeCastings(state.stock, service, day, qty);
  if (perpetual) {
    state.perpetual.push({ id: foundry.utils.randomID(), buyerUuid: buyer.uuid, spell: name, service, qty, monthlyCp: Math.round(monthlyGp * 100), nextDueTime: t + monthSeconds(), owedCp: 0 });
  }
  await save(location, state, [{ time: t, type: "spellHired", note: `${buyer.name}: ${qty}× ${name} = ${totalGp}gp`, ref: resolutionId, actorUuid: buyer.uuid, gp: -totalGp }]);
  const esc = foundry.utils.escapeHTML;
  const line = say(perpetual ? "perpetualLine" : "castLine", { buyer: esc(buyer.name), qty, name: esc(name), total: totalGp, monthly: monthlyGp });
  await postCard(location, buyer, `<strong>${line}</strong>`);
  return { ok: true, totalGp };
}

/**
 * A service's name as the module words it, such as "Divine, level 3".
 * @param {{kind: string, level: number}} row
 * @returns {string}
 */
export const serviceName = ({ kind, level }) => say("service", { kind: say(`kind.${kind === "divine" ? "divine" : "arcane"}`), level });

/**
 * Post a character's dedicated day of selling their own spells; it resolves once the day has passed.
 * @param {Market} location
 * @param {SellRequest} request
 * @returns {Promise<Answer>}
 */
async function writeSellingDay(location, { actorUuid, kind, requestUserId = null, resolutionId = "" }) {
  const { person: seller, refusal } = await personHere(location, actorUuid, requestUserId);
  if (!seller) return refusal;
  if (!sellingFigures()) return printedError("spellSellingProse");
  if (!slotsOfSystem(seller.system.spells)) return err("noSpells", { name: seller.name });
  const state = stateOf(location);
  if (state.days.some((day) => day.id === resolutionId)) return err("duplicate");
  if (state.days.some((day) => day.actorUuid === seller.uuid)) return err("spellDayPosted", { name: seller.name });
  const t = now();
  state.days.push({ id: resolutionId || foundry.utils.randomID(), actorUuid: seller.uuid, kind, resolveTime: t + secondsPerDay() });
  await save(location, state, [{ time: t, type: "spellDay", note: `${seller.name}: a day of selling spells posted`, actorUuid: seller.uuid, gp: 0 }]);
  return { ok: true };
}

/**
 * Resolve one day of selling: a die for each spell the character can cast, and the fees of those sold (RR 172).
 * @param {Market} location
 * @param {SellingDay} day
 * @returns {Promise<LogRow | null>} null where the character is gone or has nothing to sell
 */
async function resolveSellingDay(location, { actorUuid, kind }) {
  const seller = /** @type {Person | null} */ (await actorAt(actorUuid));
  const figures = sellingFigures();
  const slots = /** @type {Record<string, number> | null} */ (seller && slotsOfSystem(seller.system.spells));
  const { marketClass } = location.system;
  if (!seller || !slots || !figures || marketClass === null) return null;
  const levels = [];
  for (const { level, costGp } of serviceRows().filter((row) => row.kind === kind)) {
    const count = slots[level] ?? 0;
    if (!count) continue;
    const roll = await new Roll(`${count}${figures.saleDie.slice(figures.saleDie.indexOf("d"))}`).evaluate();
    const dice = roll.dice.flatMap((die) => die.results.map(({ result }) => result));
    levels.push({ level, feeGp: costGp, cap: dailySaleCap({ from: figures.dailyMaxFrom, marketClass, level }), dice });
  }
  const { sold, totalGp } = daySales(levels, figures.sellsOn);
  const paid = totalGp ? await adapter.grantGold(/** @type {never} */ (seller), totalGp, /** @type {never} */ ({ from: location, at: location, allowMint: true, within: location, gate: false })) : 0;
  const list = sold.map(({ level, count }) => say("soldLevel", { level, count })).join(", ");
  const name = foundry.utils.escapeHTML(seller.name);
  await postCard(location, seller, `<strong>${sold.length ? say("soldLine", { name, list, total: totalGp }) : say("soldNone", { name })}</strong>${totalGp && !paid ? `<br>${say("soldUnpaid")}` : ""}`);
  return { time: now(), type: "spellsSold", note: `${seller.name}: sold ${list || "no spells"} = ${totalGp}gp`, actorUuid: seller.uuid, gp: paid ? totalGp : 0 };
}

/**
 * Collect a perpetual spell's fee for each month that has passed; a month the buyer cannot pay is owed.
 * @param {Market} location
 * @param {Sustained} spell changed in place
 * @param {number} t
 * @returns {Promise<LogRow[]>}
 */
async function collectFees(location, spell, t) {
  const { payer: buyer, dueGp, paid } = await billMonths(location, spell, { payerUuid: spell.buyerUuid, reason: say("monthlyReason", { name: spell.spell }), t, month: monthSeconds() });
  if (buyer && !paid) await postCard(location, buyer, `<strong>${say("owedLine", { name: foundry.utils.escapeHTML(spell.spell), buyer: foundry.utils.escapeHTML(buyer.name), owed: spell.owedCp / 100 })}</strong>`);
  return [{ time: t, type: "spellFee", note: `${buyer?.name ?? "?"}: ${spell.spell}, ${dueGp}gp ${paid ? "paid" : "owed"}`, actorUuid: spell.buyerUuid, gp: paid ? -dueGp : 0 }];
}

/**
 * Settle the market's due selling days and perpetual fees, called in the due-work sweep inside the write chain.
 * Fees are taken on the primary Judge's seat alone, which takes coin unasked.
 * @type {(location: unknown, t: number) => Promise<number | null>}
 */
export const resolveSpellWork = /** @type {never} */ (/** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["trade"]).command(
  /** @type {(location: Market, t: number) => Promise<number>} */
  (async (location, t) => {
    const state = stateOf(location);
    const days = state.days.filter(({ resolveTime }) => resolveTime <= t);
    const fees = isPrimaryGM() && monthSeconds() > 0 ? state.perpetual.filter(({ nextDueTime }) => nextDueTime <= t) : [];
    if (!days.length && !fees.length) return 0;
    await ensureMarketClass(/** @type {never} */ (location));
    /** @type {LogRow[]} */
    const rows = [];
    for (const day of days) {
      const row = await resolveSellingDay(location, day);
      if (row) rows.push(row);
    }
    for (const spell of fees) rows.push(...(await collectFees(location, spell, t)));
    state.days = state.days.filter((day) => !days.includes(day));
    await save(location, state, rows);
    return days.length + fees.length;
  }),
  { refuse: refuseQuiet },
));

/**
 * Pay what a perpetual spell owes, or stop paying for it, which ends it.
 * @param {Market} location
 * @param {SustainRequest} request
 * @returns {Promise<Answer>}
 */
async function writeSustain(location, { id, act, requestUserId = null }) {
  const state = stateOf(location);
  const spell = state.perpetual.find((row) => row.id === id);
  if (!spell) return err("noSpell");
  const buyer = /** @type {Person | null} */ (await actorAt(spell.buyerUuid));
  if (!senderOwns(requestUserId, /** @type {never} */ (buyer ?? location))) return err("notYours");
  const gp = spell.owedCp / 100;
  if (act === "end") state.perpetual = state.perpetual.filter((row) => row !== spell);
  else {
    const { person, refusal } = await personHere(location, spell.buyerUuid, requestUserId);
    if (!person) return refusal;
    const paid = await adapter.spendGold(/** @type {never} */ (person), gp, say("monthlyReason", { name: spell.spell }), /** @type {never} */ ({ to: location, at: location, within: location, judge: judgeDeclares(requestUserId) }));
    if (!paid) return err("insufficientGold");
    spell.owedCp = 0;
  }
  await save(location, state, [{ time: now(), type: "spellFee", note: `${buyer?.name ?? "?"}: ${spell.spell}, ${act === "end" ? "ended" : `${gp}gp paid`}`, actorUuid: spell.buyerUuid, gp: act === "end" ? 0 : -gp }]);
  return { ok: true };
}

const write = marketWriter("marketsSpells", { stock: writeStock, hire: writeHire, sell: writeSellingDay, sustain: writeSustain });

/**
 * Run a spell write (`stock`, `hire`, `sell`, `sustain`) on the market's one writer. The month's castings wait where no seat here may roll them.
 * @type {typeof write}
 */
export const performSpells = async (place, act, request = {}) => (act === "stock" && !asMarket(place).isOwner && !game.users.activeGM ? undefined : write(place, act, request));
