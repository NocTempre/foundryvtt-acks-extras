// @ts-check
/**
 * The Trade tab's shop browser: what `templates/markets/shop-browser.hbs`
 * draws, and the shelf, search, sort and stock controls over it. Every row is
 * drawn once; the controls show, hide and order them in the DOM, and the
 * choices stay on the sheet (`sheet._shopView`) across its redraws.
 */
import { LANG } from "../constants.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { gpLabel } from "../../lib/figure-text.mjs";
import { onPress, passOf } from "../../lib/greyed.mjs";
import { spendableGp } from "../../lib/money.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { refusalText } from "../engine/refusal.mjs";
import { performAskScarce } from "../engine/scarce-goods.mjs";
import { bargainAt } from "../engine/bargain.mjs";
import { buyQuote } from "../engine/trade.mjs";
import { bindStockBar, stockBar } from "./magic-stock-bar.mjs";
import { refreshShopItems } from "./shop-item.mjs";
import { swungCp, toGp } from "../rules/pricing.mjs";
import { shelfGlyph } from "../glyphs.mjs";
import { SHELVES, MAGIC_SHELF, groupsOf, outOfStock, shelfOf } from "../rules/shelves.mjs";

const loc = makeLoc(LANG);

/**
 * A catalog row as the Trade tab prepares it.
 * @typedef {import("../rules/shelves.mjs").ShelvedRow & {
 *   rowKey: string, img: string, costGp: number, magicBaseGp: number, held?: boolean, heldItemId?: string, sourceUuid?: string,
 *   availability?: {status: string, band?: string}, availabilityLabel: string, canBuy: boolean, whyBuy: string,
 * }} TradeRow
 * @typedef {{shelf: string, group: string, query: string, sort: string, showOut: boolean}} ShopView
 * @typedef {import("./shop-item.mjs").ItemSheetHost & {element: HTMLElement, _shopView?: ShopView, _shopBuyer?: string, _askingScarce?: boolean, actor: {uuid: string}, render: () => unknown}} ShopSheet
 * @typedef {Parameters<typeof spendableGp>[0]} Holder
 * @typedef {{tradeRows: TradeRow[], tradeActor: {name: string, uuid: string} | null, tradeClass?: {effectiveLabel: string}, shop?: object, magicStock?: object | null, tradePurse?: object | null}} TradeContext
 */

/** How the goods may be ordered. */
const SORTS = Object.freeze(["name", "priceUp", "priceDown"]);

/**
 * @param {string} shelf
 * @returns {string}
 */
const shelfLabel = (shelf) => loc(`shop.shelf.${shelf}`);

/**
 * A group's label, in the words the equipment sheets use.
 * @param {string} shelf
 * @param {string} group
 * @returns {string}
 */
function groupLabel(shelf, group) {
  if (shelf === MAGIC_SHELF) return shelfLabel(group);
  return game.i18n.localize(`ACKS-LIB.${shelf === "weapon" ? "weaponCat" : "armour"}.${group}`);
}

/**
 * @param {string} text
 * @param {string | null} cite
 * @returns {string}
 */
const cited = (text, cite) => (cite ? `${text} (${cite})` : text);

/**
 * Where a row was listed from: the market's own shelf, a compendium or the world.
 * @param {TradeRow} row
 * @returns {string}
 */
function sourceLabel(row) {
  if (row.held) return loc("shop.sourceHeld");
  const { collection } = foundry.utils.parseUuid(row.sourceUuid ?? "");
  const pack = /** @type {{metadata?: {label?: string}} | null | undefined} */ (collection);
  return pack?.metadata?.label ?? loc("shop.sourceWorld");
}

/**
 * What a row costs its buyer, their Bargaining in it, and what the figure is
 * made of. Magic stock reads the market's buying price where it is imported,
 * else the item's own cost.
 * @param {TradeRow} row
 * @param {{name: string} | null} buyer
 * @param {object} goods the market's goods
 * @returns {{priceGp: number, priceTip: string}}
 */
function priceOf(row, buyer, goods) {
  const source = sourceLabel(row);
  const { swing, winner } = bargainAt({ actor: buyer, kind: row.magic ? "magic" : "goods" });
  const quote = row.magic ? buyQuote({ itemData: row, costGp: row.costGp, magic: true, magicBaseGp: row.magicBaseGp, goods, bargain: winner }) : null;
  const unpriced = !quote || "error" in quote;
  const theirs = winner && !(row.magic && unpriced) ? ` ${loc("terms.withTrader", { name: buyer?.name ?? "" })}` : "";
  if (unpriced) {
    const cp = theirs && swing ? swungCp(row.costGp * 100, { direction: "buy", bargain: "party", bargainPct: { buy: swing.buyPct, sell: swing.sellPct } }) : row.costGp * 100;
    return { priceGp: toGp(Math.round(cp)), priceTip: `${loc("shop.costTip", { source })}.${theirs}` };
  }
  const tip = loc("shop.magicCostTip", { base: gpLabel(row.magicBaseGp), source });
  return { priceGp: toGp(quote.unitCp), priceTip: `${cited(tip, citeOf("magicItems", "priceProse"))}.${theirs}` };
}

/**
 * What an availability answer was read from.
 * @param {TradeRow} row
 * @param {string} classLabel the class the buyer trades at
 * @returns {string}
 */
function availabilityTip(row, classLabel) {
  if (row.held) return loc("shop.heldTip");
  if (!row.availability?.band) return "";
  const cite = row.magic ? citeOf("magicItems", "transactionsByMarketClass") : null;
  return cited(loc("shop.availabilityTip", { classLabel }), cite ?? citeOf("availability", "equipmentAvailability"));
}

/**
 * Add the browser (`shop`) and the buyer's coin (`tradePurse`) to the tab's
 * render context, and write each row's shelf, price and tooltips onto the row.
 * @param {ShopSheet} sheet
 * @param {TradeContext} context
 */
export function prepareShop(sheet, context) {
  const { actor: place } = sheet;
  const { tradeRows: rows, tradeActor: buyer, tradeClass } = context;
  const { goods } = place.system.market;
  const classLabel = tradeClass?.effectiveLabel ?? "";
  sheet._tradeRows = /** @type {import("./shop-item.mjs").ShopRow[]} */ (rows);
  sheet._shopView ??= { shelf: "", group: "", query: "", sort: "name", showOut: false };
  const view = sheet._shopView;
  sheet._shopBuyer = buyer?.uuid ?? "";
  context.tradePurse = buyer && {
    name: buyer.name,
    label: gpLabel(spendableGp(/** @type {Holder} */ (/** @type {unknown} */ (buyer)), { within: /** @type {Holder} */ (/** @type {unknown} */ (place)) })),
    tip: loc("shop.purseTip", { name: buyer.name, location: place.name }),
  };
  /** @type {Set<string>} */
  const held = new Set();
  const stock = stockBar(/** @type {import("./magic-stock-bar.mjs").StockSheet} */ (/** @type {unknown} */ (sheet)));
  context.magicStock = stock;
  if (stock && "on" in stock && stock.on) held.add(MAGIC_SHELF);
  const shown = rows.map((row, index) => {
    const { shelf, group } = shelfOf(row);
    held.add(shelf).add(`${shelf}.${group}`);
    const { priceGp, priceTip } = priceOf(row, buyer, goods);
    return Object.assign(row, {
      index, shelf, group, priceGp, priceTip,
      priceLabel: gpLabel(priceGp),
      shelfLabel: group ? `${shelfLabel(shelf)}: ${groupLabel(shelf, group)}` : shelfLabel(shelf),
      availabilityTip: availabilityTip(row, classLabel),
      out: outOfStock(row.availability?.status),
    });
  });
  if (view.shelf && !held.has(view.shelf)) Object.assign(view, { shelf: "", group: "" });
  if (view.group && !held.has(`${view.shelf}.${view.group}`)) view.group = "";
  context.shop = {
    rows: shown,
    scarce: buyer ? unaskedCount(rows) : 0,
    asking: Boolean(sheet._askingScarce),
    view,
    allGlyph: shelfGlyph(""),
    shelves: SHELVES.filter((shelf) => held.has(shelf)).map((shelf) => ({
      shelf,
      label: shelfLabel(shelf),
      glyph: shelfGlyph(shelf),
      groups: groupsOf(shelf).filter((group) => held.has(`${shelf}.${group}`)).map((group) => ({ shelf, group, label: groupLabel(shelf, group), glyph: shelfGlyph(shelf, group) })),
    })),
    sorts: SORTS.map((value) => ({ value, label: loc(`shop.sort.${value}`), selected: value === view.sort })),
  };
}

/**
 * How many mundane goods the buyer has yet to ask this market for.
 * @param {TradeRow[]} rows
 * @returns {number}
 */
const unaskedCount = (rows) => rows.filter((row) => row.availability?.status === "pending" && !row.magic).length;

/**
 * Ask the market for every scarce good, and say what turned up.
 * @param {ShopSheet} sheet
 * @param {Event} event
 */
async function askAll(sheet, event) {
  const buyer = sheet._shopBuyer;
  if (!buyer || sheet._askingScarce) return;
  sheet._askingScarce = true;
  sheet.render();
  try {
    const place = /** @type {Parameters<typeof performAskScarce>[0]} */ (/** @type {unknown} */ (sheet.actor));
    const answer = await performAskScarce(place, { actorUuid: buyer, ...passOf(event) });
    if (answer && "error" in answer) notifyGuidance("warn", refusalText(answer.error, answer));
    else if (answer) notifyGuidance("info", loc("shop.askedScarce", { found: answer.found, asked: answer.asked }));
  } finally {
    sheet._askingScarce = false;
    sheet.render();
  }
}

/**
 * Show or hide each drawn row by the view, and count what matches: goods by
 * shelf and by `shelf.group` (all of them under ""), the rows shown, and the
 * out-of-stock goods left out or marked.
 * @param {HTMLElement[]} rows
 * @param {ShopView} view
 * @returns {{counts: Map<string, number>, visible: number, out: number}}
 */
function sieveRows(rows, view) {
  const clean = foundry.applications.ux.SearchFilter.cleanQuery;
  const query = clean(view.query).toLowerCase();
  /** @type {Map<string, number>} */
  const counts = new Map();
  let [visible, out] = [0, 0];
  for (const row of rows) {
    const { shelf = "", group = "", name = "" } = row.dataset;
    const matches = clean(name).toLowerCase().includes(query);
    const onShelf = ["", shelf].includes(view.shelf) && ["", group].includes(view.group);
    const none = "out" in row.dataset;
    const listed = matches && (view.showOut || !none);
    if (listed) for (const key of ["", shelf, `${shelf}.${group}`]) counts.set(key, (counts.get(key) ?? 0) + 1);
    if (matches && onShelf && none) out += 1;
    row.hidden = !(listed && onShelf);
    if (!row.hidden) visible += 1;
  }
  return { counts, visible, out };
}

/**
 * Put the drawn rows in the view's order; goods of one cost stay by name. Rows
 * already in order are never moved: the search field's change comes while the
 * press that left it is down, and a moved row loses that press.
 * @param {HTMLElement[]} rows
 * @param {string} sort
 */
function orderRows(rows, sort) {
  /** @type {(row: HTMLElement, key: string) => number} */
  const figure = (row, key) => Number(row.dataset[key]);
  const way = { name: 0, priceUp: 1, priceDown: -1 }[sort] ?? 0;
  const ordered = rows.toSorted((a, b) => way * (figure(a, "price") - figure(b, "price")) || figure(a, "index") - figure(b, "index"));
  if (ordered.some((row, at) => row !== rows[at])) rows[0]?.parentElement?.append(...ordered);
}

/**
 * Show, order and count the drawn rows by the view.
 * @param {HTMLElement} shop
 * @param {ShopView} view
 */
function applyView(shop, view) {
  const rows = /** @type {HTMLElement[]} */ ([...shop.querySelectorAll("[data-shop-row]")]);
  const { counts, visible, out } = sieveRows(rows, view);
  orderRows(rows, view.sort);
  for (const button of /** @type {NodeListOf<HTMLElement>} */ (shop.querySelectorAll("[data-shop-shelf]"))) {
    const { shopShelf: shelf = "", shopGroup: group = "" } = button.dataset;
    button.setAttribute("aria-pressed", String(shelf === view.shelf && group === view.group));
    const count = counts.get(group ? `${shelf}.${group}` : shelf) ?? 0;
    button.querySelector("[data-shop-count]")?.replaceChildren(String(count));
  }
  for (const list of shop.querySelectorAll("[data-shop-groups]")) list.toggleAttribute("hidden", list.getAttribute("data-shop-groups") !== view.shelf);
  shop.querySelector("[data-shop-out-count]")?.replaceChildren(String(out));
  shop.querySelector("[data-shop-table]")?.toggleAttribute("hidden", !visible);
  shop.querySelector("[data-magic-stock]")?.toggleAttribute("hidden", view.shelf !== MAGIC_SHELF);
  shop.querySelector("[data-shop-empty]")?.toggleAttribute("hidden", visible > 0);
}

/**
 * Wire the browser's controls after a render. They touch no document, so each
 * event stops here and the sheet's submit-on-change form never sees it. The
 * item windows open over the shop redraw with it.
 * @param {ShopSheet} sheet
 */
export function bindShop(sheet) {
  refreshShopItems(sheet);
  bindStockBar(/** @type {import("./magic-stock-bar.mjs").StockSheet} */ (/** @type {unknown} */ (sheet)));
  const shop = /** @type {HTMLElement | null} */ (sheet.element.querySelector("[data-shop]"));
  const view = sheet._shopView;
  if (!shop || !view) return;
  /** @type {(selector: string, type: string, read: (el: HTMLInputElement) => Partial<ShopView>) => void} */
  const on = (selector, type, read) => {
    for (const el of /** @type {NodeListOf<HTMLInputElement>} */ (shop.querySelectorAll(selector))) {
      el.addEventListener(type, (event) => {
        event.stopPropagation();
        Object.assign(view, read(el));
        applyView(shop, view);
      });
    }
  };
  on("[data-shop-shelf]", "click", ({ dataset: { shopShelf: shelf = "", shopGroup: group = "" } }) => ({ shelf, group }));
  on("[data-shop-search]", "input", (el) => ({ query: el.value }));
  on("[data-shop-search]", "change", (el) => ({ query: el.value }));
  on("[data-shop-sort]", "change", (el) => ({ sort: el.value }));
  on("[data-shop-out]", "change", (el) => ({ showOut: el.checked }));
  const ask = /** @type {HTMLElement | null} */ (shop.querySelector("[data-shop-ask]"));
  if (ask) {
    onPress(ask, (event) => {
      askAll(sheet, event).catch((/** @type {unknown} */ error) => {
        console.error("acks-extras | the market's scarce goods could not be rolled", error);
      });
    });
  }
  // Enter in a form's field submits the form.
  shop.querySelector("[data-shop-search]")?.addEventListener("keydown", (event) => {
    if (/** @type {KeyboardEvent} */ (event).key === "Enter") event.preventDefault();
  });
  applyView(shop, view);
}
