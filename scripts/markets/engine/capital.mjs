// @ts-check
/**
 * Coin borrowed from a market's merchants (RR p. 42): the loan, its monthly
 * interest, and the disrepute a missed payment brings, in which the market
 * counts as unknown to the borrower (`known-market.mjs`).
 */
import { LANG } from "../constants.mjs";
import * as adapter from "../../henchmen/acks-adapter.mjs";
import { now } from "../../henchmen/time.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { abilitiesNamed } from "../../lib/capabilities.mjs";
import { defineActs } from "../../lib/market-acts.mjs";
import { judgeDeclares } from "../../lib/sockets.mjs";
import { isPrimaryGM, makeLoc } from "../../lib/util.mjs";
import { monthsToDays, secondsPerDay } from "../../lib/world-time.mjs";
import { monthlyCeiling } from "../rules/investments.mjs";
import { asMarket, billMonths, err, personHere, pressOf, rowOwner, TRADE, unlessPassed, writeInTurn } from "./caster-market.mjs";
import { printedError } from "./printed.mjs";
import { capitalTerms } from "./printed-trade.mjs";
import { postCard } from "./receipt.mjs";
import { marketMonthStart, traderIn } from "./trade.mjs";

/**
 * @template R
 * @typedef {import("./market-writes.mjs").MarketTurn<R>} MarketTurn
 */

/**
 * @typedef {import("./caster-market.mjs").Market} Market
 * @typedef {import("./caster-market.mjs").Person} Person
 * @typedef {import("./caster-market.mjs").Answer} Answer
 * @typedef {import("./caster-market.mjs").LogRow} LogRow
 * @typedef {import("./caster-market.mjs").Request} Request
 * @typedef {{id: string, actorUuid: string, principalCp: number, pledge: string, borrowedTime: number, nextDueTime: number, monthlyCp: number, owedCp: number}} Loan
 * @typedef {{loans: Loan[], lent: {month: number | null, cp: number}}} CapitalGoods
 */

const LOAN_PREFIX = `${LANG}.loan`;
const loc = makeLoc(LOAN_PREFIX);
const esc = (/** @type {string} */ text) => foundry.utils.escapeHTML(text);

/** The class power that borrows from the merchants' guild. */
const CAPITAL_POWER = "Access to Capital";

/** A month of the world calendar in seconds, 0 where it has none and nothing falls due. */
export const monthSeconds = () => (monthsToDays(1) ?? 0) * secondsPerDay();

/** @type {(location: unknown) => CapitalGoods} a market saved with none of these fields has lent nothing */
const goodsOf = (location) => ({ loans: [], lent: { month: null, cp: 0 }, .../** @type {Partial<CapitalGoods>} */ (asMarket(location).system.market?.goods) });

/** @type {(location: unknown) => Loan[]} */
export const loansOf = (location) => foundry.utils.deepClone([...goodsOf(location).loans]);

/** @type {(location: unknown) => {marketClass: number, families: number}} */
export function sizeOf(location) {
  const { system } = asMarket(location);
  const { urbanFamilies = 0 } = /** @type {{urbanFamilies?: number}} */ (/** @type {unknown} */ (system.market ?? {}));
  return { marketClass: system.marketClass ?? 0, families: urbanFamilies };
}

/** @type {(loans: Loan[]) => Record<string, unknown>} */
const loansNow = (loans) => ({ "system.market.goods.loans": loans });

/** @type {(actorUuid: string, note: string, gp: number) => LogRow} */
const row = (actorUuid, note, gp) => ({ time: now(), type: "loan", note, actorUuid, gp });

/**
 * Whether a character has missed interest at this market.
 * @param {unknown} location
 * @param {unknown} actor
 * @returns {boolean}
 */
export function disreputableAt(location, actor) {
  const { system } = /** @type {{system?: {market?: {goods?: Partial<CapitalGoods>} | null}}} */ (location ?? {});
  const { uuid } = /** @type {{uuid?: string}} */ (actor ?? {});
  return (system?.market?.goods?.loans ?? []).some((loan) => loan.actorUuid === uuid && loan.owedCp > 0);
}

/**
 * What the market can still lend this month in gold pieces, or null where the page is not imported.
 * @param {unknown} location
 * @returns {number | null}
 */
export function capitalLeft(location) {
  const terms = capitalTerms();
  if (!terms) return null;
  const { lent } = goodsOf(location);
  return Math.max(0, monthlyCeiling(terms, sizeOf(location)) - (lent.month === marketMonthStart(now()) ? lent.cp / 100 : 0));
}

/**
 * Whether a character's own standing raises capital.
 * @param {unknown} actor
 * @returns {boolean}
 */
export const mayBorrow = (actor) => abilitiesNamed(/** @type {Actor.Implementation} */ (actor), CAPITAL_POWER).length > 0;

/** @type {(actor: Person) => import("../../lib/market-queue.mjs").Refusal | null} the rule against a character who may raise no capital */
export const borrowRule = (actor) => (mayBorrow(actor) ? null : err("noCapitalPower", { name: actor.name }));

/**
 * Lend a character coin.
 * @param {MarketTurn<Request & {actorUuid: string, gp: number, pledge?: string, ratePct?: number | null}>} turn `pledge` names the collateral, `ratePct` an interest typed over the page's
 * @returns {Promise<Answer>}
 */
async function writeBorrow({ location, request: { actorUuid, gp: asked, pledge = "", ratePct = null, requestUserId = null }, save }) {
  const terms = capitalTerms();
  if (!terms) return /** @type {Answer} */ (printedError("capitalProse"));
  const { person, refusal } = await personHere(location, actorUuid, requestUserId);
  if (!person) return refusal;
  const judge = judgeDeclares(requestUserId);
  const barred = unlessPassed(location, borrowRule(person));
  if (barred) return barred;
  const cp = Math.round(asked * 100);
  const left = capitalLeft(location) ?? 0;
  const short = err("noCapital", { remaining: gpText(left) });
  const over = cp < 1 ? short : unlessPassed(location, cp > left * 100 ? short : null);
  if (over) return over;
  const printed = pledge.trim() ? terms.pledgedPct : terms.openPct;
  const rate = ratePct !== null && judge ? ratePct : printed;
  const got = await adapter.grantGold(/** @type {never} */ (person), cp / 100, /** @type {never} */ ({ from: location, at: location, allowMint: true, within: location, judge }));
  if (!got) return err("payoutRefused");
  const t = now();
  const month = marketMonthStart(t);
  const { lent } = goodsOf(location);
  const loan = { id: foundry.utils.randomID(), actorUuid: person.uuid, principalCp: cp, pledge: pledge.trim(), borrowedTime: t, nextDueTime: t + monthSeconds(), monthlyCp: Math.round((cp * rate) / 100), owedCp: 0 };
  await save({ ...loansNow([...loansOf(location), loan]), "system.market.goods.lent": { month, cp: cp + (lent.month === month ? lent.cp : 0) } }, [row(person.uuid, `${person.name}: borrowed ${cp / 100}gp at ${rate}% a month`, cp / 100)]);
  await postCard(location, person, `<strong>${loc("borrowed", { name: esc(person.name), gp: gpText(cp / 100) })}</strong><br>${loc("interestLine", { gp: gpText(loan.monthlyCp / 100), pct: rate })}`);
  return { ok: true };
}

/**
 * Pay a loan: what interest is owed first, then the loan itself, its interest falling with it.
 * @param {MarketTurn<Request & {id: string, gp: number}>} turn
 * @returns {Promise<Answer>}
 */
async function writeRepay({ location, request: { id, gp, requestUserId = null }, save }) {
  const loans = loansOf(location);
  const loan = loans.find((held) => held.id === id);
  if (!loan) return err("noLoan");
  const { person, refusal } = await personHere(location, loan.actorUuid, requestUserId);
  if (!person) return refusal;
  const cp = Math.min(Math.round(gp * 100), loan.owedCp + loan.principalCp);
  if (cp < 1) return err("noLoan");
  const paid = await adapter.spendGold(/** @type {never} */ (person), cp / 100, loc("repayReason"), /** @type {never} */ ({ to: location, at: location, within: location, judge: judgeDeclares(requestUserId) }));
  if (!paid) return err("insufficientGold");
  const interest = Math.min(cp, loan.owedCp);
  const principalCp = loan.principalCp - (cp - interest);
  const monthlyCp = loan.principalCp ? Math.round((loan.monthlyCp * principalCp) / loan.principalCp) : 0;
  Object.assign(loan, { owedCp: loan.owedCp - interest, principalCp, monthlyCp });
  await save(loansNow(loans.filter((held) => held.principalCp + held.owedCp > 0)), [row(person.uuid, `${person.name}: paid ${cp / 100}gp on a loan, ${principalCp / 100}gp left`, -cp / 100)]);
  return { ok: true };
}

/**
 * Strike a loan off by the Judge's word.
 * @param {MarketTurn<Request & {id: string}>} turn
 * @returns {Promise<Answer>}
 */
async function writeForgive({ location, request: { id, requestUserId = null }, save }) {
  if (!judgeDeclares(requestUserId)) return err("notYours");
  const loans = loansOf(location);
  const loan = loans.find((held) => held.id === id);
  if (!loan) return err("noLoan");
  await save(loansNow(loans.filter((held) => held !== loan)), [row(loan.actorUuid, `a loan of ${loan.principalCp / 100}gp struck off`, 0)]);
  return { ok: true };
}

/**
 * Collect the interest that has fallen due, on the primary Judge's seat alone. A borrower who cannot pay is told so,
 * and the Judge where what is owed has passed the borrower's experience.
 * @param {Market} location
 * @param {number} t
 * @returns {Promise<number>} how many loans were settled
 */
export async function settleLoans(location, t) {
  const month = monthSeconds();
  if (!isPrimaryGM() || month <= 0) return 0;
  const loans = loansOf(location);
  const due = loans.filter(({ nextDueTime }) => nextDueTime <= t);
  if (!due.length) return 0;
  /** @type {LogRow[]} */
  const rows = [];
  for (const loan of due) {
    const { payer, dueGp, paid } = await billMonths(location, loan, { payerUuid: loan.actorUuid, reason: loc("interestReason"), t, month });
    if (payer && !paid) {
      await postCard(location, payer, `<strong>${loc("missed", { name: esc(payer.name), owed: gpText(loan.owedCp / 100), market: esc(location.name) })}</strong>`);
      const { details } = /** @type {{details?: {xp?: {value?: number}}}} */ (payer.system);
      if ((loan.owedCp + loan.principalCp) / 100 > (details?.xp?.value ?? 0)) await postCard(location, location, loc("hunted", { name: esc(payer.name), gp: gpText(loan.monthlyCp / 100) }));
    }
    rows.push({ ...row(loan.actorUuid, `${payer?.name ?? "?"}: loan interest, ${dueGp}gp ${paid ? "paid" : "owed"}`, paid ? -dueGp : 0), time: t });
  }
  await writeInTurn(location, loansNow(loans), rows);
  return due.length;
}

defineActs({
  "marketsLoan.borrow": { rules: TRADE, writes: traderIn("actorUuid"), run: writeBorrow },
  "marketsLoan.repay": { rules: TRADE, writes: rowOwner(loansOf, ({ actorUuid }) => actorUuid), run: writeRepay },
  "marketsLoan.forgive": { rules: TRADE, run: writeForgive },
});

/** Ask for a loan's act (`borrow`, `repay`, `forgive`) from any seat. */
export const performLoan = pressOf("marketsLoan");
