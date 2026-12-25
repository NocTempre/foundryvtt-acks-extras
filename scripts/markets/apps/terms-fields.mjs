// @ts-check
/**
 * The figures the Buy and Sell windows let a hand type over: the price of one,
 * the merchant's side of the Bargaining and the trader's change to it. Only
 * what was changed is sent, so the engine's own figures stand elsewhere.
 */
import { keepEntry, mayEditThrows, savedChange } from "../../lib/throw-dialog.mjs";
import { actorOfUuid } from "../../lib/util.mjs";
import { BARGAIN_THROW } from "../engine/by-hand.mjs";
import { typedOver } from "./figures-form.mjs";

/**
 * @typedef {{unitGp?: unknown, merchantRanks?: unknown, merchantCha?: unknown, bargainBy?: unknown, keepBargain?: unknown}} Typed
 * @typedef {{editable: boolean, unitGp: number | null, unitTip: string, bargainBy: number}} Terms
 */

/**
 * What the fields open on.
 * @param {unknown} trader whose kept change to the Bargaining throw is shown
 * @param {number | null} unitGp the worked price, null where none could be worked out
 * @param {string} unitTip the lang key of where that price comes from
 * @returns {Terms}
 */
export const termsFields = (trader, unitGp, unitTip) => ({ editable: mayEditThrows(game.user), unitGp, unitTip, bargainBy: savedChange(trader, BARGAIN_THROW)?.modifier ?? 0 });

/**
 * The typed figures as the trade is asked for with them, the change to the throw kept first where its box is ticked.
 * @param {Typed} data
 * @param {Terms} opened
 * @param {unknown} trader the trader, or their uuid
 * @returns {Promise<{merchantRanks: number, merchantCha: number | null, unitGp: number | null, bargainBy: number | null}>}
 */
export async function termsTyped(data, opened, trader) {
  const [unit, by] = [typedOver(data.unitGp), typedOver(data.bargainBy)];
  if (data.keepBargain && by !== null) await keepEntry(typeof trader === "string" ? actorOfUuid(trader) : trader, BARGAIN_THROW, by === 0 ? null : { modifier: by });
  return {
    merchantRanks: Number(data.merchantRanks) || 0,
    merchantCha: typedOver(data.merchantCha),
    unitGp: unit === opened.unitGp ? null : unit,
    bargainBy: by === opened.bargainBy ? null : by,
  };
}
