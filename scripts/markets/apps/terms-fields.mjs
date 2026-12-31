// @ts-check
/**
 * The figures the Buy and Sell windows let a hand type over: the price of one,
 * the merchant's side of the Bargaining and the trader's change to it. Only
 * what was changed is sent, so the engine's own figures stand elsewhere. The
 * price follows who trades, how many and who bargains until a hand types one.
 */
import { keepEntry, mayEditThrows, savedChange } from "../../lib/throw-dialog.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { actorOfUuid, makeLoc } from "../../lib/util.mjs";
import { LANG } from "../constants.mjs";
import { bargainAt } from "../engine/bargain.mjs";
import { BARGAIN_THROW } from "../engine/by-hand.mjs";
import { toGp, totalCpOf } from "../rules/pricing.mjs";
import { typedOver } from "./figures-form.mjs";

/**
 * @typedef {{unitGp?: unknown, merchantRanks?: unknown, merchantCha?: unknown, bargainBy?: unknown, keepBargain?: unknown}} Typed
 * @typedef {{editable: boolean, unitGp: number | null, unitTip: string, bargainBy: number, typed: boolean}} Terms `typed` once a hand has set the price
 * @typedef {{unitCp: number, exactCp?: number}} Priced
 * @typedef {{trader: {name: string} | null, kind: import("../engine/bargain.mjs").Kind, priceAt: (bargain: "party" | "merchant" | null) => Priced | null, fixed?: boolean}} Trade `priceAt` answers null where no price can be worked out; `fixed` is a price no Bargaining moves
 */

const TERMS_PREFIX = `${LANG}.terms`;
const loc = makeLoc(TERMS_PREFIX);

/**
 * What a trade comes to in words, with whose Bargaining is in it, or between what a throw will settle it.
 * @param {Trade} trade
 * @param {number} qty
 * @param {number} merchantRanks
 * @returns {{unitGp: number | null, line: string}}
 */
export function workedPrice({ trader, kind, priceAt, fixed = false }, qty, merchantRanks) {
  const { winner, opposed, missing } = fixed ? { winner: null, opposed: false, missing: false } : bargainAt({ actor: trader, kind, merchantRanks });
  const priced = priceAt(winner);
  if (!priced) return { unitGp: null, line: "" };
  const unitGp = toGp(priced.unitCp);
  const total = (/** @type {Priced | null} */ at) => (at ? toGp(totalCpOf(at, qty)) : 0);
  const worked = loc("line", { unit: gpText(unitGp), total: gpText(total(priced)) });
  if (missing) return { unitGp, line: loc("lineMissing") };
  if (opposed) {
    const [low, high] = [total(priceAt("party")), total(priceAt("merchant"))].toSorted((a, b) => a - b);
    return { unitGp, line: loc("lineOpposed", { unit: gpText(unitGp), low: gpText(low), high: gpText(high) }) };
  }
  if (!winner) return { unitGp, line: worked };
  return { unitGp, line: `${worked} ${winner === "party" ? loc("withTrader", { name: trader?.name ?? "" }) : loc("withMerchant")}` };
}

/**
 * Keep the drawn form's price and the line under it on what the fields say; a price a hand typed stays.
 * @param {HTMLElement} root
 * @param {Terms} opened
 * @param {() => Trade} tradeNow
 */
export function followTerms(root, opened, tradeNow) {
  const named = (/** @type {string} */ name) => /** @type {HTMLInputElement | null} */ (root.querySelector(`[name="${name}"]`));
  const [unit, line] = [named("unitGp"), root.querySelector("[data-trade-line]")];
  const show = () => {
    const qty = Math.max(1, Math.floor(Number(named("qty")?.value)) || 1);
    const worked = workedPrice(tradeNow(), qty, Number(named("merchantRanks")?.value) || 0);
    opened.unitGp = worked.unitGp;
    if (unit && !opened.typed) unit.value = String(worked.unitGp ?? "");
    if (line) line.textContent = opened.typed && unit ? loc("lineTyped", { total: gpText(Number(unit.value) * qty) }) : worked.line;
  };
  root.addEventListener("input", ({ target }) => {
    if (target === unit) opened.typed = true;
    show();
  });
  root.addEventListener("change", ({ target }) => {
    const field = /** @type {HTMLInputElement | null} */ (target);
    if (field?.matches('[name="route"], [name="found"]') || (field === unit && !unit?.value)) opened.typed = false;
    show();
  });
  show();
}

/**
 * What the fields open on.
 * @param {unknown} trader whose kept change to the Bargaining throw is shown
 * @param {number | null} unitGp the worked price, null where none could be worked out
 * @param {string} unitTip the lang key of where that price comes from
 * @returns {Terms}
 */
export const termsFields = (trader, unitGp, unitTip) => ({ editable: mayEditThrows(game.user), unitGp, unitTip, bargainBy: savedChange(trader, BARGAIN_THROW)?.modifier ?? 0, typed: false });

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
    unitGp: opened.typed ? unit : null,
    bargainBy: by === opened.bargainBy ? null : by,
  };
}
