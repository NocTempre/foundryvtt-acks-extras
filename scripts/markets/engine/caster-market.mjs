// @ts-check
/**
 * What the services a market sells by the month share: the bill. Who may ask
 * and the writer each ask runs on are `market-writes.mjs`'s, handed on from here.
 */
import * as adapter from "../../henchmen/acks-adapter.mjs";
import { actorAt } from "../../lib/util.mjs";

export { asMarket, err, personHere, pressOf, rowOwner, TRADE, unlessPassed, writeInTurn } from "./market-writes.mjs";

/**
 * @typedef {import("./market-writes.mjs").LogRow} LogRow
 * @typedef {import("./market-writes.mjs").Market} Market
 * @typedef {import("./market-writes.mjs").Person} Person
 * @typedef {import("./market-writes.mjs").Answer} Answer
 * @typedef {import("./market-writes.mjs").Request} Request
 */

/**
 * Take a monthly charge for each month that has passed its due time; what the payer cannot pay is owed on the row.
 * The charge falls due wherever the payer is, so it is never gated on reach.
 * @param {Market} location
 * @param {{nextDueTime: number, monthlyCp: number, owedCp: number}} row changed in place
 * @param {{payerUuid: string, reason: string, t: number, month: number}} bill `month` the calendar's, in seconds
 * @returns {Promise<{payer: Person | null, dueGp: number, paid: boolean}>}
 */
export async function billMonths(location, row, { payerUuid, reason, t, month }) {
  const payer = /** @type {Person | null} */ (await actorAt(payerUuid));
  const months = Math.floor((t - row.nextDueTime) / month) + 1;
  row.nextDueTime += months * month;
  const dueCp = row.monthlyCp * months;
  const paid = Boolean(payer && (await adapter.spendGold(/** @type {never} */ (payer), dueCp / 100, reason, /** @type {never} */ ({ to: location, at: location, within: location, gate: false }))));
  if (!paid) row.owedCp += dueCp;
  return { payer, dueGp: dueCp / 100, paid };
}
