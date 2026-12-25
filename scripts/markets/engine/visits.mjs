// @ts-check
/**
 * A visit that outlasts its month: its row is copied into the new month, so
 * the party pays no second toll and its days of work go on. The stay is
 * settled month by month (`engine/ventures.mjs`), and what a solicitation
 * opened stays with the month it was worked in.
 */
import { LANG } from "../constants.mjs";
import { actorAt, makeLoc } from "../../lib/util.mjs";
import { coinReach } from "../../lib/money.mjs";
import { getSetting } from "../settings.mjs";
import { nextMonthStart } from "../../lib/world-time.mjs";
import { asMarket } from "./caster-market.mjs";
import { postCard } from "./receipt.mjs";
import { visitOf } from "../rules/venture-days.mjs";

/** The switch over the whole step. */
export const SETTING_CONTINUE_VISITS = "marketsContinueVisits";

/**
 * @typedef {import("../rules/handled-goods.mjs").Batch} Batch
 * @typedef {{partyId: string, entrantUuid: string, monthStartTime: number, entered: boolean, enteredTime: number, stayFromTime?: number | null, payerUuid: string, tollCp: number, tariffCp: number, stayDays: number, stayPaidCp: number, staySettled: boolean, handled?: Batch[]}} VisitRow
 * @typedef {{time: number, type: string, note: string, actorUuid: string, gp: number}} LogRow
 */

/** @type {(row: VisitRow, uuid: string) => boolean} whether the row's party has since entered another market */
const movedOn = ({ partyId, entrantUuid, enteredTime }, uuid) => [...game.actors].some((actor) => {
  const { ventures = [] } = /** @type {{ventures?: VisitRow[]}} */ (/** @type {unknown} */ (asMarket(actor).system.market?.goods ?? {}));
  return actor.uuid !== uuid && ventures.some((row) => row.partyId === partyId && row.entrantUuid === entrantUuid && row.entered && row.enteredTime > enteredTime);
});

/**
 * Carry each visit still standing at a month's end into the month that follows.
 * @param {unknown} place
 * @param {{ventures: VisitRow[], log: LogRow[], t: number, monthStart: number}} month `ventures` and `log` changed in place
 * @returns {Promise<number>} how many went on
 */
export async function continueVisits(place, { ventures, log, t, monthStart }) {
  if (!getSetting(SETTING_CONTINUE_VISITS)) return 0;
  const location = asMarket(place);
  const standing = ventures.filter((row) => row.entered && nextMonthStart(row.monthStartTime) === monthStart && !visitOf(ventures, row, monthStart));
  let count = 0;
  for (const row of standing) {
    const payer = /** @type {import("./caster-market.mjs").Person | null} */ (await actorAt(row.payerUuid));
    if (!payer || !coinReach(/** @type {never} */ (payer), /** @type {never} */ (location)).can || movedOn(row, location.uuid)) continue;
    const { handled = [] } = row;
    row.handled = [];
    ventures.push({ ...row, monthStartTime: monthStart, stayFromTime: monthStart, tollCp: 0, tariffCp: 0, stayDays: 0, stayPaidCp: 0, staySettled: false, handled });
    log.push({ time: t, type: "ventureStayedOn", note: `${payer.name}: the visit goes on into the new month`, actorUuid: payer.uuid, gp: 0 });
    await postCard(location, payer, `<strong>${makeLoc(LANG)("ventures.staysOn", { name: foundry.utils.escapeHTML(payer.name), location: foundry.utils.escapeHTML(location.name) })}</strong>`);
    count++;
  }
  return count;
}
