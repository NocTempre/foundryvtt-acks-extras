// @ts-check
/**
 * The controls over a market's monthly magic items, on the shop's magic
 * shelf: how the market stocks them, the share of it that is counted, a fresh
 * roll, and the rolls that name no item to sell. Drawn to a seat that owns the
 * place. A month that has come due is rolled when the shop is first drawn.
 */
import { LANG } from "../constants.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { performStockMagic, stockDue, stockRows } from "../engine/magic-stock.mjs";
import { refusalText } from "../engine/refusal.mjs";
import { marketMonthStart } from "../engine/trade.mjs";
import { MAGIC_STOCK_MODES } from "../rules/magic-stock.mjs";

const loc = makeLoc(LANG);

/**
 * @typedef {Parameters<typeof performStockMagic>[0]} Market
 * @typedef {Parameters<typeof performStockMagic>[1]} Request
 * @typedef {{element: HTMLElement, actor: Market, render: () => unknown, _tradeCatalog?: unknown, _magicAsked?: string, _magicBusy?: boolean}} StockSheet
 */

/**
 * What the bar draws, or null where there is no grid to roll by or the seat does not own the place.
 * @param {StockSheet} sheet
 * @returns {object | null}
 */
export function stockBar(sheet) {
  const { actor: place } = sheet;
  if (!place.isOwner || !stockRows()) return null;
  const { mode, divisor, unlisted } = place.system.market.goods.magicStock;
  return {
    modes: MAGIC_STOCK_MODES.map((value) => ({ value, label: loc(`magicStock.mode.${value || "grid"}`), selected: value === mode })),
    on: mode !== "",
    busy: Boolean(sheet._magicBusy),
    divisor,
    cite: citeOf("magicItems", "availabilityByType") ?? "",
    unlisted: unlisted.map(({ name, qty }) => (qty > 1 ? `${name} ×${qty}` : name)),
  };
}

/**
 * Roll the market's items and redraw the shop with them. A roll nobody pressed says why it could not be made to the Judge alone.
 * @param {StockSheet} sheet
 * @param {Request} [request]
 */
async function roll(sheet, request) {
  if (sheet._magicBusy) return;
  sheet._magicBusy = true;
  try {
    const answer = await performStockMagic(sheet.actor, request);
    const text = (request?.force || game.user.isGM) && answer && "error" in answer ? refusalText(answer.error, answer) : "";
    if (text) notifyGuidance("warn", text);
  } finally {
    sheet._magicBusy = false;
    sheet._tradeCatalog = null;
    sheet.render();
  }
}

/**
 * Wire the bar after a render, and ask once a month and market class for the items that have come due.
 * @param {StockSheet} sheet
 */
export function bindStockBar(sheet) {
  const { actor: place, element } = sheet;
  /** @type {(work: Promise<unknown>) => void} */
  const run = (work) => {
    work.catch((/** @type {unknown} */ error) => {
      console.error("acks-extras | the market's magic items could not be rolled", error);
    });
  };
  const asked = `${marketMonthStart()} ${place.system.marketClass}`;
  if (stockDue(place) && sheet._magicAsked !== asked) {
    sheet._magicAsked = asked;
    run(roll(sheet));
  }
  /** @type {(selector: string, change: (value: string) => Promise<unknown>) => void} */
  const on = (selector, change) => {
    element.querySelector(selector)?.addEventListener("change", (event) => {
      event.stopPropagation();
      run(change(/** @type {HTMLInputElement} */ (event.target).value));
    });
  };
  on("[data-stock-mode]", async (mode) => {
    await place.update({ "system.market.goods.magicStock.mode": mode });
    sheet._tradeCatalog = null;
    sheet.render();
  });
  on("[data-stock-divisor]", (value) => place.update({ "system.market.goods.magicStock.divisor": value === "" ? null : Math.max(1, Math.floor(Number(value) || 1)) }));
  element.querySelector("[data-stock-roll]")?.addEventListener("click", () => {
    run(roll(sheet, { force: true }));
  });
}
