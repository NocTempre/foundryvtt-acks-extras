// @ts-check
/**
 * Passive investments made at a market (RR pp. 383-386): the coin put out, the
 * fortune the Judge settles for each month, the return collected there, and
 * the wait to cash one in.
 */
import { LANG } from "../constants.mjs";
import * as adapter from "../../henchmen/acks-adapter.mjs";
import { now } from "../../henchmen/time.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { judgeDeclares } from "../../lib/sockets.mjs";
import { abilityRank } from "../../lib/capabilities.mjs";
import { defineActs } from "../../lib/market-acts.mjs";
import { actorAt, actorOfUuid, makeLoc } from "../../lib/util.mjs";
import { afterFortune, INVESTMENT_KINDS, monthlyCeiling, pastLimit } from "../rules/investments.mjs";
import { MERCHANT_PROFESSION } from "../rules/reports.mjs";
import { monthSeconds, sizeOf } from "./capital.mjs";
import { err, personHere, pressOf, rowOwner, TRADE, unlessPassed, writeInTurn } from "./caster-market.mjs";
import { printedError } from "./printed.mjs";
import { guildhousesOf } from "./guildhouses.mjs";
import { cashInMonths, investmentTerms, riskLevels } from "./printed-trade.mjs";
import { postCard } from "./receipt.mjs";
import { routeItems } from "./steady-routes.mjs";
import { marketMonthStart, traderIn } from "./trade.mjs";

/**
 * @template R
 * @typedef {import("./market-writes.mjs").MarketTurn<R>} MarketTurn
 */

/**
 * @typedef {import("./caster-market.mjs").Market} Market
 * @typedef {import("./caster-market.mjs").Person} Person
 * @typedef {import("../../lib/capabilities.mjs").AbilityHolder} AbilityHolder
 * @typedef {import("./caster-market.mjs").Answer} Answer
 * @typedef {import("./caster-market.mjs").LogRow} LogRow
 * @typedef {import("./caster-market.mjs").Request} Request
 * @typedef {import("../rules/investments.mjs").Fortune} Fortune
 * @typedef {import("../rules/investments.mjs").Standing & {id: string, actorUuid: string, name: string, kind: string, risk: number, madeTime: number, nextDueTime: number, closesTime: number | null}} Investment
 */

const INVEST_PREFIX = `${LANG}.invest`;
const loc = makeLoc(INVEST_PREFIX);
const esc = (/** @type {string} */ text) => foundry.utils.escapeHTML(text);

/** @type {(location: unknown) => Investment[]} */
export const investmentsOf = (location) => {
  const { investments = [] } = /** @type {{investments?: Investment[]}} */ (/** @type {unknown} */ (/** @type {{system: {market?: {goods?: object} | null}}} */ (location).system.market?.goods ?? {}));
  return foundry.utils.deepClone([...investments]);
};

/** @type {(investments: Investment[]) => Record<string, unknown>} */
const investmentsNow = (investments) => ({ "system.market.goods.investments": investments });

/** @type {(actorUuid: string, note: string, gp: number) => LogRow} */
const row = (actorUuid, note, gp) => ({ time: now(), type: "investment", note, actorUuid, gp });

/**
 * What a character may still invest here this month, in gold pieces, or null where the page is not imported.
 * @param {unknown} location
 * @param {string} actorUuid
 * @returns {number | null}
 */
export function investmentLeft(location, actorUuid) {
  const terms = investmentTerms();
  if (!terms) return null;
  const since = marketMonthStart(now());
  const made = investmentsOf(location).filter((held) => held.actorUuid === actorUuid && held.madeTime >= since).reduce((sum, { worthCp }) => sum + worthCp, 0);
  return Math.max(0, monthlyCeiling(terms, sizeOf(location)) - made / 100);
}

/**
 * How many investments a character holds everywhere, and what lets them look after more, or null where the page is
 * not imported. The proficiencies of a business's own trade are the Judge's to count.
 * @param {string} actorUuid
 * @returns {{count: number, past: number, free: number, merchant: number, housed: number, expedition: number} | null}
 */
export function investmentRoom(actorUuid) {
  const terms = investmentTerms();
  const actor = /** @type {AbilityHolder | null} */ (actorOfUuid(actorUuid));
  if (!terms || !actor) return null;
  /** @type {Record<string, number>} */
  const held = {};
  let housed = 0;
  for (const place of game.actors) {
    for (const { actorUuid: owner, kind, closed } of investmentsOf(place)) if (owner === actorUuid && !closed) held[kind] = (held[kind] ?? 0) + 1;
    for (const { actorUuid: owner, worthCp } of guildhousesOf(place)) if (owner === actorUuid) housed += Math.floor(worthCp / 100 / (monthlyCeiling(terms, sizeOf(place)) || Infinity));
  }
  const merchant = [...actor.items ?? []].filter(({ type, name }) => type === "ability" && MERCHANT_PROFESSION.test(name ?? "")).length;
  const expedition = Math.max(abilityRank(actor, "Driving"), abilityRank(actor, "Seafaring")) + routeItems(actor).length;
  const free = terms.freeCount;
  return { count: Object.values(held).reduce((sum, n) => sum + n, 0), past: pastLimit(held, { free: free + merchant + housed, extra: { expedition } }), free, merchant, housed, expedition };
}

/**
 * What a character's investments past those they can look after take off each fortune, 0 where unread.
 * @param {string} actorUuid
 * @returns {number}
 */
export const fortunePenalty = (actorUuid) => (investmentTerms()?.overPenalty ?? 0) * (investmentRoom(actorUuid)?.past ?? 0);

/**
 * Put coin into an investment.
 * @param {MarketTurn<Request & {actorUuid: string, name?: string, kind: string, risk: number, gp: number, ratePct?: number | null}>} turn `ratePct` a monthly return typed over the page's
 * @returns {Promise<Answer>}
 */
async function writeInvest({ location, request: { actorUuid, name = "", kind, risk, gp, ratePct = null, requestUserId = null }, save }) {
  const terms = investmentTerms();
  const level = riskLevels().find((one) => one.risk === risk);
  if (!terms || !level) return /** @type {Answer} */ (printedError("investmentProse"));
  const { person, refusal } = await personHere(location, actorUuid, requestUserId);
  if (!person) return refusal;
  const judge = judgeDeclares(requestUserId);
  const left = investmentLeft(location, person.uuid) ?? 0;
  const over = err("overInvested", { remaining: gpText(left) });
  const tooMuch = gp < 1 || !INVESTMENT_KINDS.includes(kind) ? over : unlessPassed(location, gp > left ? over : null);
  if (tooMuch) return tooMuch;
  const worthCp = Math.round(gp * 100);
  const paid = await adapter.spendGold(/** @type {never} */ (person), worthCp / 100, loc("reason"), /** @type {never} */ ({ to: location, at: location, within: location, judge }));
  if (!paid) return err("insufficientGold");
  const t = now();
  const days = Math.max(1, Math.ceil(gp / terms.dayGp));
  const title = name.trim() || loc(`kind.${kind}`);
  const made = {
    id: foundry.utils.randomID(), actorUuid: person.uuid, name: title, kind, risk, worthCp, ratePct: ratePct !== null && judge ? ratePct : level.ratePct, madeTime: t, nextDueTime: t + monthSeconds(),
    waiting: 0, accruedCp: 0, factorPct: 100, factorMonths: 0, idleMonths: 0, closesTime: null, closed: false, note: "",
  };
  await save(investmentsNow([...investmentsOf(location), made]), [row(person.uuid, `${person.name}: invested ${gp}gp in ${title}`, -worthCp / 100)]);
  await postCard(location, person, `<strong>${loc("made", { name: esc(person.name), gp: gpText(gp), what: esc(title) })}</strong><br>${loc("madeLine", { pct: made.ratePct, risk: esc(level.label), days })}`);
  return { ok: true };
}

/**
 * Settle one waiting month of an investment by its fortune: the Judge's word.
 * @param {MarketTurn<Request & {id: string, waiting: number, fortune: Fortune, rolled?: string}>} turn `waiting` the months that waited when it was asked, so two Judges at one month settle it once; `rolled` the line that says what was rolled
 * @returns {Promise<Answer>}
 */
async function writeFortune({ location, request: { id, waiting, fortune, rolled = "", requestUserId = null }, save }) {
  if (!judgeDeclares(requestUserId)) return err("notYours");
  const investments = investmentsOf(location);
  const held = investments.find((one) => one.id === id);
  if (!held) return err("noInvestment");
  if (waiting < 1 || held.waiting < waiting) return err("notPending");
  const { row: after, returnCp } = afterFortune(held, fortune);
  investments[investments.indexOf(held)] = after;
  await save(investmentsNow(investments), [row(held.actorUuid, `${held.name}: ${fortune.note || "return"}, ${returnCp / 100}gp, now worth ${after.worthCp / 100}gp`, 0)]);
  const owner = /** @type {Person | null} */ (await actorAt(held.actorUuid));
  const lines = [rolled, loc("returned", { gp: gpText(returnCp / 100) }), after.worthCp === held.worthCp ? "" : loc("worthNow", { gp: gpText(after.worthCp / 100) }), after.closed ? loc("closedLine") : ""];
  await postCard(location, owner ?? location, `<strong>${esc(held.name)}${fortune.note ? `: ${esc(fortune.note)}` : ""}</strong>${lines.filter(Boolean).map((line) => `<br>${line}`).join("")}`);
  return { ok: true };
}

/**
 * Take the return that waits, and what the investment is worth once it has been cashed in.
 * @param {MarketTurn<Request & {id: string}>} turn
 * @returns {Promise<Answer>}
 */
async function writeCollect({ location, request: { id, requestUserId = null }, save }) {
  const investments = investmentsOf(location);
  const held = investments.find((one) => one.id === id);
  if (!held) return err("noInvestment");
  const { person, refusal } = await personHere(location, held.actorUuid, requestUserId);
  if (!person) return refusal;
  const ended = held.closed && held.waiting === 0;
  const cp = held.accruedCp + (ended ? held.worthCp : 0);
  if (!cp && !ended) return err("nothingToCollect");
  if (cp) {
    const got = await adapter.grantGold(/** @type {never} */ (person), cp / 100, /** @type {never} */ ({ from: location, at: location, allowMint: true, within: location, judge: judgeDeclares(requestUserId) }));
    if (!got) return err("payoutRefused");
  }
  held.accruedCp = 0;
  await save(investmentsNow(ended ? investments.filter((one) => one !== held) : investments), [row(person.uuid, `${person.name}: collected ${cp / 100}gp from ${held.name}${ended ? ", cashed in" : ""}`, cp / 100)]);
  await postCard(location, person, `<strong>${loc("collected", { name: esc(person.name), gp: gpText(cp / 100), what: esc(held.name) })}</strong>`);
  return { ok: true };
}

/**
 * Begin cashing an investment in; it pays and risks its fortunes until its wait is over.
 * @param {MarketTurn<Request & {id: string}>} turn
 * @returns {Promise<Answer>}
 */
async function writeCashIn({ location, request: { id, requestUserId = null }, save }) {
  const investments = investmentsOf(location);
  const held = investments.find((one) => one.id === id);
  if (!held) return err("noInvestment");
  if (held.closesTime !== null || held.closed) return err("notPending");
  const formula = cashInMonths(held.risk);
  if (formula === null) return /** @type {Answer} */ (printedError("liquidationProse"));
  const { person, refusal } = await personHere(location, held.actorUuid, requestUserId);
  if (!person) return refusal;
  const months = (await new Roll(formula).evaluate()).total;
  held.closesTime = now() + months * monthSeconds();
  held.closed = months === 0;
  await save(investmentsNow(investments), [row(person.uuid, `${person.name}: cashing in ${held.name}, ${months} months`, 0)]);
  await postCard(location, person, `<strong>${loc("cashingIn", { name: esc(person.name), what: esc(held.name) })}</strong><br>${loc(months ? "cashingMonths" : "cashingNow", { months })}`);
  return { ok: true };
}

/**
 * Count the months that have passed for each investment, and close those whose wait is over.
 * @param {Market} location
 * @param {number} t
 * @returns {Promise<number>} how many were settled
 */
export async function settleInvestments(location, t) {
  const month = monthSeconds();
  const investments = investmentsOf(location);
  const due = month > 0 ? investments.filter((held) => !held.closed && (held.nextDueTime <= t || (held.closesTime !== null && held.closesTime <= t))) : [];
  if (!due.length) return 0;
  for (const held of due) {
    const last = Math.min(t, held.closesTime ?? t);
    while (held.nextDueTime <= last) {
      if (held.idleMonths > 0) held.idleMonths--;
      else held.waiting++;
      held.nextDueTime += month;
    }
    held.closed = held.closesTime !== null && held.closesTime <= t;
  }
  await writeInTurn(location, investmentsNow(investments));
  await postCard(location, location, `<strong>${loc("due", { n: due.length })}</strong>`);
  return due.length;
}

defineActs({
  "marketsInvestment.invest": { rules: TRADE, writes: traderIn("actorUuid"), run: writeInvest },
  "marketsInvestment.fortune": { rules: TRADE, thrown: ["fortune", "rolled"], run: writeFortune },
  "marketsInvestment.collect": { rules: TRADE, writes: rowOwner(investmentsOf, ({ actorUuid }) => actorUuid), run: writeCollect },
  "marketsInvestment.cashIn": { rules: TRADE, writes: rowOwner(investmentsOf, ({ actorUuid }) => actorUuid), run: writeCashIn },
});

/** Ask for an investment's act (`invest`, `fortune`, `collect`, `cashIn`) from any seat. */
export const performInvestment = pressOf("marketsInvestment");
