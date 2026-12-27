// @ts-check
/**
 * The Ventures tab's Goods view: every good with where it stands for the
 * trader this month, and the work on the one picked above the table.
 */
import { LANG } from "../constants.mjs";
import { DASH, gpLabel } from "../../lib/figure-text.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { dateLabel, secondsPerDay } from "../../lib/world-time.mjs";
import { now } from "../../henchmen/time.mjs";
import { merchandiseFor } from "../engine/merchandise.mjs";
import { cargoHandling } from "../engine/printed-trade.mjs";
import { tradeFavour } from "../engine/trade-terms.mjs";
import { loadsHeld } from "../engine/ventures.mjs";
import { goodGlyph } from "../glyphs.mjs";
import { openedStones } from "../rules/arbitrage.mjs";
import { handlingTime, labourCp } from "../rules/handling.mjs";
import { canHaggle, haggleOf, tradedCp } from "../rules/haggle.mjs";

const loc = makeLoc(LANG);
const CP_PER_GP = 100;

/**
 * @typedef {import("./ventures-desk.mjs").Market} Market
 * @typedef {import("./ventures-desk.mjs").DeskSheet} DeskSheet
 * @typedef {import("./ventures-desk.mjs").DemandRow} DemandRow
 * @typedef {import("./ventures-desk.mjs").QueuedDay} QueuedDay
 * @typedef {import("../rules/haggle.mjs").Haggle} Haggle
 * @typedef {{label: string, tier: string, container: string, pricePerStoneGp: number, priceStepGp: number}} Merchandise
 * @typedef {{icon: string, text: string, tone: string, tip: string}} Stand
 * @typedef {{key: string, active: boolean, canTrade: boolean, picked: boolean, buyCp: number, sellCp: number} & Record<string, unknown>} GoodRow
 */

/**
 * What the market's rows hold on one good this month for the trader's venture.
 * @param {string} category
 * @param {Market} market
 * @returns {{merch: Merchandise | null, opened: number, asked: boolean, open: number, held: number, row: Haggle | null, queued: QueuedDay | undefined, marketCp: number | null}}
 */
function goodState(category, { goods, key, monthStart, trader, entered, holders, queued }) {
  /** @type {unknown} */
  const found = merchandiseFor(category);
  /** @type {(row: {category: string, monthStartTime: number}) => boolean} */
  const ofMonth = (row) => row.category === category && row.monthStartTime === monthStart;
  const { stones: opened, asked } = entered ? openedStones(goods.solicitations, key, { category, monthStart }) : { stones: 0, asked: false };
  return {
    merch: /** @type {Merchandise | null} */ (found),
    opened,
    asked,
    open: Math.floor(opened),
    held: holders.reduce((n, holder) => n + Number(loadsHeld(holder, category, trader?.uuid)), 0),
    row: trader && haggleOf(goods.haggles, { actorUuid: trader.uuid, category, monthStart }),
    queued: queued.find((a) => a.kind === "solicit" && a.categoryKey === category),
    marketCp: goods.merchPrices.find(ofMonth)?.priceCp ?? null,
  };
}

/**
 * What a good's row says of the good itself, and its base price's page.
 * @param {Merchandise | null} merch
 * @returns {{about: string, baseTip: string}}
 */
function bookShown(merch) {
  if (!merch) return { about: "", baseTip: "" };
  const base = `${loc("ventures.desk.base")} ${loc("ventures.desk.perStone", { gp: gpLabel(merch.pricePerStoneGp) })}`;
  return { about: [merch.tier ? loc(`ventures.desk.tier.${merch.tier}`) : "", merch.container, base].filter(Boolean).join(" · "), baseTip: citeOf("mercantile", "merchandiseTypes") ?? "" };
}

/**
 * Where a demand figure came from, or why there is none to show.
 * @param {DemandRow | undefined} row
 * @param {boolean} isGM
 * @returns {string}
 */
export function demandTip(row, isGM) {
  if (row?.tip) return row.tip;
  if (row) return loc("ventures.desk.demandTip");
  return loc(isGM ? "ventures.desk.demandUnset" : "ventures.desk.demandUnknown");
}

/**
 * Where a good stands for the trader, in a word.
 * @param {{queued: QueuedDay | undefined, row: Haggle | null, open: number, opened: number, entered: boolean}} state
 * @returns {Stand}
 */
function standOf({ queued, row, open, opened, entered }) {
  const talks = row && open > 0 ? { text: loc(`ventures.haggle.state.${row.state}`), tone: { grudging: "warn", outraged: "neg", agreed: "gold" }[/** @type {string} */ (row.state)] ?? "plain", icon: "", tip: loc("goods.talksTip") } : null;
  if (queued) return { icon: "fa-hourglass-half acks-extras-gi--hourglass", text: loc("goods.asking", { days: queued.etaDays }), tone: "", tip: loc("tip.eta") };
  if (talks) return talks;
  if (open > 0) return { icon: "", text: loc("goods.open"), tone: "", tip: loc("ventures.desk.openTip") };
  if (opened > 0) return { icon: "", text: loc("goods.gathering"), tone: "", tip: loc("goods.gatheringTip") };
  return { icon: "", text: entered ? loc("goods.notAsked") : "", tone: "", tip: "" };
}

/**
 * One good's row. Its demand is the seat's own, so a figure the trader has not
 * learned stays unknown; the month's price shows once the trader has
 * solicited the good, or to the Judge.
 * @param {{key: string, label: string}} option
 * @param {Market} market
 * @param {string} picked
 * @returns {GoodRow}
 */
function goodRow({ key: category, label }, market, picked) {
  const { entered, isGM, trader } = market;
  const state = goodState(category, market);
  const { merch, opened, asked, open, held, row, queued, marketCp } = state;
  const canTrade = open > 0;
  const stepCp = Math.max(1, Math.round((merch?.priceStepGp ?? 0) * CP_PER_GP));
  const { favour, route, charter } = trader ? tradeFavour({ uuid: market.marketUuid }, trader, { key: category }) : { favour: 0, route: "", charter: "" };
  const cpAt = (/** @type {string} */ direction) => tradedCp({ priceCp: marketCp ?? 0, stepCp, row, direction, favour });
  const priced = marketCp !== null && (asked || isGM);
  const [buyCp, sellCp] = [cpAt("buy"), cpAt("sell")];
  const demand = market.demandRows.find((d) => d.category === category);
  return {
    key: category,
    label,
    glyph: goodGlyph(category),
    ...bookShown(merch),
    price: priced ? [...new Set([buyCp, sellCp])].map((cp) => gpLabel(cp / CP_PER_GP)).join(" / ") : DASH,
    priceTip: loc(favour > 0 ? "goods.bothTip" : "ventures.desk.priceTip"),
    route,
    charter,
    demand: demand?.modifier ?? DASH,
    demandTip: demandTip(demand, isGM),
    open: opened > 0 ? loc("ventures.desk.stone", { n: opened }) : DASH,
    held: held > 0 ? loc("ventures.desk.stone", { n: held }) : DASH,
    stand: standOf({ queued, row, open, opened, entered }),
    queued,
    canTrade,
    canSolicit: entered && !queued,
    active: [opened > 0, queued, held > 0].some(Boolean),
    picked: category === picked && canTrade,
    buyCp,
    sellCp,
    stonesOpen: open,
    stonesHeld: held,
    row,
  };
}

/**
 * The work on the picked good: what is open, which way, where the load goes, the talks, and the trade.
 * @param {GoodRow} good
 * @param {Market} market
 * @param {string} way
 * @returns {object}
 */
function pickedContext(good, market, way) {
  const row = /** @type {Haggle | null} */ (good["row"] ?? null);
  const held = Number(good["stonesHeld"]);
  const open = Number(good["stonesOpen"]);
  const handling = cargoHandling();
  return {
    ...good,
    line: loc("goods.line", { open, price: String(good["price"]), held }),
    ways: ["buy", "sell"].map((value) => ({ value, label: loc(value === "buy" ? "ventures.buy" : "ventures.sellLoads"), on: value === way })),
    max: open,
    stones: way === "sell" && held > 0 ? Math.min(open, held) : 1,
    holds: market.holds,
    canRoll: canHaggle(row),
    again: row?.state === "continue",
    asked: row?.state === "grudging",
    canClear: market.isGM && row !== null,
    blocked: row?.state === "outraged" && !market.isGM,
    stand: good["stand"],
    handling: handling !== null,
    outside: market.outside,
    warehouse: market.marketUuid,
    handlingTip: citeOf("mercantile", "cargoHandlingProse"),
    labourTip: citeOf("mercantile", "warehouseProse"),
  };
}

/**
 * What the Goods view draws.
 * @param {DeskSheet} sheet
 * @param {Array<{key: string, label: string}>} listed
 * @param {Market} market
 * @returns {object}
 */
export function goodsContext(sheet, listed, market) {
  const first = listed.map((good) => goodRow(good, market, "")).find(({ canTrade }) => canTrade)?.key ?? "";
  const picked = sheet._venturePick ?? first;
  const rows = listed.map((good) => goodRow(good, market, picked));
  const good = rows.find((row) => row.picked);
  const way = sheet._ventureWay ?? (Number(good?.["stonesHeld"] ?? 0) > 0 ? "sell" : "buy");
  const actives = rows.filter(({ active }) => active);
  return {
    entered: market.entered,
    rows: [...actives, ...rows.filter(({ active }) => !active)],
    all: rows.length,
    picked: good ? pickedContext(good, market, way) : null,
  };
}

/**
 * Write the picked good's button and its account of handling from what the panel holds now.
 * @param {HTMLElement} panel
 * @param {Market["marketUuid"]} marketUuid
 */
function tell(panel, marketUuid) {
  /** @type {(name: string) => string} */
  const value = (name) => /** @type {HTMLInputElement | null} */ (panel.querySelector(`[data-offer="${name}"]`))?.value ?? "";
  const way = /** @type {HTMLButtonElement | null} */ (panel.querySelector('[data-offer-way][aria-pressed="true"]'))?.value ?? "buy";
  const stones = Math.max(1, Math.floor(Number(value("stones")) || 1));
  const stored = value("hold") === marketUuid;
  const printed = cargoHandling();
  const labour = stored && printed ? labourCp(stones, printed.stonesPerGp) : 0;
  const cp = Number(panel.dataset[way === "sell" ? "sellCp" : "buyCp"]) * stones + (way === "sell" ? -labour : labour);
  /** @type {(name: string, text: string) => void} */
  const write = (name, text) => {
    const at = panel.querySelector(`[data-offer-text="${name}"]`);
    if (at) at.textContent = text;
  };
  write("act", loc(`goods.${way}`, { n: stones, gp: gpLabel(Math.max(0, cp) / CP_PER_GP) }));
  write("hold", loc(way === "sell" ? "goods.outOf" : "goods.into"));
  write("labour", labour ? loc("goods.labour", { gp: gpLabel(labour / CP_PER_GP) }) : "");
  if (!printed) return;
  const times = panel.dataset["outside"] === "true" && !stored ? printed.outsideTimes : 1;
  const { hours, days } = handlingTime({ stones, ...printed, times });
  write("handled", loc("goods.handled", { hours: Math.max(1, Math.round(hours)), date: dateLabel(now() + days * secondsPerDay()) }));
}

/**
 * Wire the view after a render: which good is picked, which way it trades, and which goods are listed.
 * @param {DeskSheet} sheet
 * @param {HTMLElement} desk
 */
export function bindGoods(sheet, desk) {
  const view = /** @type {HTMLElement | null} */ (desk.querySelector('[data-venture-panel="goods"]'));
  if (!view) return;
  for (const button of /** @type {NodeListOf<HTMLElement>} */ (view.querySelectorAll("[data-good-pick]"))) {
    button.addEventListener("click", () => {
      sheet._venturePick = button.dataset["goodPick"] ?? "";
      delete sheet._ventureWay;
      sheet.render();
    });
  }
  bindList(sheet, view);
  const panel = /** @type {HTMLElement | null} */ (view.querySelector("[data-good]"));
  if (!panel) return;
  const retell = () => {
    tell(panel, sheet.actor.uuid);
  };
  for (const button of /** @type {NodeListOf<HTMLButtonElement>} */ (panel.querySelectorAll("[data-offer-way]"))) {
    button.addEventListener("click", () => {
      sheet._ventureWay = button.value;
      for (const other of panel.querySelectorAll("[data-offer-way]")) other.setAttribute("aria-pressed", String(other === button));
      retell();
    });
  }
  for (const control of panel.querySelectorAll("[data-offer]")) control.addEventListener("input", retell);
  retell();
}

/**
 * Follow the search box and the pair beside it, which hide rows and draw nothing again.
 * @param {DeskSheet} sheet
 * @param {HTMLElement} view
 */
function bindList(sheet, view) {
  const find = /** @type {HTMLInputElement | null} */ (view.querySelector("[data-goods-find]"));
  const scopes = /** @type {HTMLElement[]} */ ([...view.querySelectorAll("[data-goods-scope]")]);
  const rows = /** @type {HTMLElement[]} */ ([...view.querySelectorAll("[data-good-row]")]);
  const list = () => {
    const words = find?.value.trim().toLowerCase() ?? "";
    const scope = sheet._goodsScope ?? (rows.some((row) => row.dataset["active"] === "true") ? "active" : "all");
    for (const button of scopes) button.setAttribute("aria-pressed", String(button.dataset["goodsScope"] === scope));
    for (const row of rows) row.hidden = words ? !(row.dataset["label"] ?? "").toLowerCase().includes(words) : scope === "active" && row.dataset["active"] !== "true";
  };
  find?.addEventListener("input", list);
  for (const button of scopes) {
    button.addEventListener("click", () => {
      sheet._goodsScope = button.dataset["goodsScope"] ?? "all";
      list();
    });
  }
  list();
}
