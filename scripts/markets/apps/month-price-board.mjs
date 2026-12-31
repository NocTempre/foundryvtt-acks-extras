// @ts-check
/** The Judge's die for a good's price this month (RR p. 375): a click rolls it before anyone solicits, a right click opens its figures. */
import { LANG } from "../constants.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { askBoard, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";
import { performMonthPrice } from "../engine/month-price.mjs";
import { report } from "./carriage-desk.mjs";

const PRICE_PREFIX = `${LANG}.monthPrice`;
const loc = makeLoc(PRICE_PREFIX);

/** @typedef {{actor: {uuid: string}, render: () => unknown}} Sheet */
/** @typedef {{name: string, value: string, step: string, min?: number}} Field */
/** @typedef {{rolled: number | null, other: number, priceGp: number | null}} Typed */

/**
 * One figure of the board and what it does.
 * @param {Field} field
 * @returns {string}
 */
const fieldHtml = ({ name, value, step, min }) => `<div class="form-group"><label for="month-price-${name}">${esc(loc(`field.${name}`))}</label>
  <input type="number" id="month-price-${name}" name="${name}" step="${step}" ${min === undefined ? "" : `min="${min}"`} value="${esc(value)}">
  <p class="hint">${esc(loc(`fieldHint.${name}`))}</p></div>`;

/**
 * Open the figures of a good's price: "Roll once" rolls it with the dice and steps given, "Save changes" writes the price typed.
 * @param {Sheet} sheet
 * @param {{category: string, label: string, priceGp: string}} good
 */
async function openPrice(sheet, { category, label, priceGp }) {
  const asked = await /** @type {(opts: Parameters<typeof askBoard<Typed>>[0]) => Promise<Typed | null>} */ (askBoard)({
    title: loc("boardTitle", { good: label }),
    content: `<p class="hint">${esc(loc("boardHint"))}</p>${[
      { name: "rolled", value: "", step: "1" },
      { name: "other", value: "0", step: "1" },
      { name: "priceGp", value: priceGp, step: "any", min: 0 },
    ].map(fieldHtml).join("")}`,
    read: (valueOf) => ({ rolled: numOrNull(valueOf("rolled")), other: Math.trunc(numOrNull(valueOf("other")) ?? 0), priceGp: numOrNull(valueOf("priceGp")) }),
    save: async (said) => {
      if (said.priceGp !== null) await report(/** @type {never} */ (sheet), performMonthPrice(sheet.actor, "price", { category, priceGp: said.priceGp }));
    },
  });
  if (asked) await rollPrice(sheet, { category, rolled: asked.rolled, other: asked.other, again: true });
}

/**
 * Roll the price and say what it came to.
 * @param {Sheet} sheet
 * @param {import("../engine/month-price.mjs").PriceAsk} ask
 */
const rollPrice = (sheet, ask) => report(/** @type {never} */ (sheet), performMonthPrice(sheet.actor, "price", ask));

/** The press on the place sheet's Ventures tab. */
export const MONTH_PRICE_ACTIONS = {
  monthPrice: rollAction(/** @type {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>} */ (async function monthPrice(event, target) {
    if (!game.user.isGM) return;
    const { category = "", label = "", priceCp = "" } = target.dataset;
    await (asksBoard(event) ? openPrice(this, { category, label, priceGp: priceCp && gpText(Number(priceCp) / 100) }) : rollPrice(this, { category }));
  })),
};
