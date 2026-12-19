// @ts-check
/**
 * The Ventures tab: where the acting trader's venture stands, the entry form
 * or the visit's figures, and the work inside the market in two views,
 * arbitrage and demand. Drawn from what the tab already prepared and from the
 * market's own rows; every write is the engine's.
 */
import { LANG } from "../constants.mjs";
import { DASH, gpLabel } from "../../lib/figure-text.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { dayOfWorldTime } from "../../lib/world-time.mjs";
import { holdOf } from "../../vehicles/hold.mjs";
import { merchandiseFor } from "../engine/merchandise.mjs";
import { partyOf } from "../engine/parties.mjs";
import { marketMonthStart } from "../engine/trade.mjs";
import { loadsHeld, ventureVehicles } from "../engine/ventures.mjs";
import { goodGlyph } from "../glyphs.mjs";
import { inVenture, ventureKey } from "../rules/arbitrage.mjs";
import { canHaggle, haggledCp, haggleOf } from "../rules/haggle.mjs";
import { stayOwed } from "../rules/stay.mjs";
import { bindEntry, entryContext } from "./venture-entry.mjs";

const loc = makeLoc(LANG);

/**
 * @typedef {import("../rules/haggle.mjs").Haggle} Haggle
 * @typedef {import("./venture-entry.mjs").Holder} Holder
 * @typedef {import("./venture-entry.mjs").QuoteHtml} QuoteHtml
 * @typedef {{entered: boolean, entrantUuid: string, partyId: string, impact: number, cargoSt: number, effectiveClass: number | null, tollCp: number, tariffCp: number, stayCpPerDay: number, stayAt: string, staySettled: boolean, enteredTime: number}} Venture
 * @typedef {{partyId: string, entrantUuid: string}} Key
 * @typedef {Key & {category: string, stones: number, monthStartTime: number}} Solicitation
 * @typedef {{category: string, priceCp: number, monthStartTime: number}} MonthPrice
 * @typedef {{solicitations: Solicitation[], merchPrices: MonthPrice[], haggles: Haggle[], ventures: object[], actions: object[]}} Goods
 * @typedef {{category: string, label: string, modifier: string, tip?: string, pinned?: boolean, baseNote?: string}} DemandRow
 * @typedef {{label: string, tier: string, container: string, pricePerStoneGp: number, priceStepGp: number}} Merchandise
 * @typedef {{categoryKey: string, entrantKey: string, kind: string, etaDays: number}} QueuedDay
 * @typedef {{isGM: boolean, venture: Venture | null, ventureActions: QueuedDay[], demandRows: DemandRow[], merchOptions: Array<{key: string, label: string}>, desk?: object}} DeskContext
 * @typedef {import("./venture-entry.mjs").EntrySheet & {_ventureView?: string}} DeskSheet
 * @typedef {{uuid: string, label: string, selected: boolean}} Hold
 * @typedef {{goods: Goods, key: Key, monthStart: number, trader: Holder | null, entered: boolean, isGM: boolean, holders: Holder[], holds: Hold[], demandRows: DemandRow[], queued: QueuedDay[]}} Market
 */

/** The tab's views, in the order drawn. */
const VIEWS = Object.freeze(["arbitrage", "demand"]);

const CP_PER_GP = 100;
const SECONDS_NOW = () => Math.floor(game.time.worldTime);

/**
 * What the visit's stay has come to if it ended now, and who pays it; blank where nothing is owed.
 * @param {Venture} venture
 * @param {Holder | null} trader
 * @returns {string}
 */
function stayLine(venture, trader) {
  if (venture.stayCpPerDay <= 0 || venture.staySettled || !trader) return "";
  const owed = stayOwed({ cpPerDay: venture.stayCpPerDay, arrivalDay: dayOfWorldTime(venture.enteredTime), departureDay: dayOfWorldTime(SECONDS_NOW()) });
  return loc("ventures.leaveStay", { gp: owed.cp / CP_PER_GP, days: owed.days, name: trader.name });
}

/**
 * The entered venture's figures, each with where it came from.
 * @param {Venture} venture
 * @returns {Array<{label: string, value: string, tip: string}>}
 */
function tilesOf(venture) {
  const cls = venture.effectiveClass ?? DASH;
  const impactTip = loc("ventures.desk.impactTip", { stone: venture.cargoSt, cls });
  const tiles = [
    { label: loc("ventures.desk.cargo"), value: loc("ventures.desk.stone", { n: venture.cargoSt }), tip: loc("ventures.desk.cargoTip") },
    { label: loc("ventures.desk.impact"), value: String(venture.impact), tip: impactTip },
    { label: loc("ventures.desk.effectiveClass"), value: loc("trade.classLabel", { n: cls }), tip: impactTip },
    { label: loc("ventures.desk.paid"), value: gpLabel((venture.tollCp + venture.tariffCp) / CP_PER_GP), tip: loc("ventures.desk.paidTip", { toll: gpLabel(venture.tollCp / CP_PER_GP), tariff: gpLabel(venture.tariffCp / CP_PER_GP) }) },
  ];
  if (venture.stayCpPerDay > 0) {
    const where = loc(`ventures.stayAt.${venture.stayAt}`);
    tiles.push({ label: loc("ventures.desk.stay"), value: loc("ventures.desk.perDay", { gp: venture.stayCpPerDay / CP_PER_GP }), tip: loc("ventures.desk.stayTip", { where }) });
  }
  return tiles;
}

/**
 * Where the venture's loads go or come from: the trader's packs, or a vehicle
 * entered with, the first of those picked.
 * @param {Holder} trader
 * @param {Holder[]} vehicles
 * @returns {Hold[]}
 */
function holdsOf(trader, vehicles) {
  return [
    { uuid: trader.uuid, label: loc("ventures.holdPacks", { name: trader.name }), selected: !vehicles.length },
    ...vehicles.map((v, i) => {
      const room = /** @type {{free: number | null}} */ (holdOf(v)).free;
      return { uuid: v.uuid, label: room === null ? v.name : loc("ventures.holdVehicle", { name: v.name, free: Math.max(0, Math.floor(room)) }), selected: i === 0 };
    }),
  ];
}

/**
 * The haggling a row shows: what stands, and what may be done about it.
 * @param {Haggle | null} row
 * @param {{canTrade: boolean, isGM: boolean}} state
 * @returns {Record<string, unknown>}
 */
function haggleShown(row, { canTrade, isGM }) {
  return {
    label: row ? loc(`ventures.haggle.state.${row.state}`) : "",
    good: row?.state === "agreed",
    bad: row?.state === "outraged",
    canRoll: canTrade && canHaggle(row),
    again: row?.state === "continue",
    asked: canTrade && row?.state === "grudging",
    canClear: isGM && row !== null,
  };
}

/**
 * What the market's rows hold on one good this month for the trader's venture.
 * @param {string} category
 * @param {Market} market
 * @returns {{merch: Merchandise | null, open: number, held: number, row: Haggle | null, queued: QueuedDay | undefined, marketCp: number | null}}
 */
function goodState(category, { goods, key, monthStart, trader, entered, holders, queued }) {
  /** @type {unknown} */
  const found = merchandiseFor(category);
  /** @type {(row: {category: string, monthStartTime: number}) => boolean} */
  const ofMonth = (row) => row.category === category && row.monthStartTime === monthStart;
  const opened = entered ? goods.solicitations.find((s) => ofMonth(s) && inVenture(s, key)) : undefined;
  return {
    merch: /** @type {Merchandise | null} */ (found),
    open: Math.floor(opened?.stones ?? 0),
    held: holders.reduce((n, holder) => n + Number(loadsHeld(holder, category, trader?.uuid)), 0),
    row: trader && haggleOf(goods.haggles, { actorUuid: trader.uuid, category, monthStart }),
    queued: queued.find((a) => a.kind === "solicit" && a.categoryKey === category),
    marketCp: goods.merchPrices.find(ofMonth)?.priceCp ?? null,
  };
}

/**
 * What a good's row says of the good itself.
 * @param {Merchandise | null} merch
 * @returns {{tier: string, container: string, base: string, baseTip: string}}
 */
function bookShown(merch) {
  if (!merch) return { tier: "", container: "", base: DASH, baseTip: "" };
  return {
    tier: merch.tier ? loc(`ventures.desk.tier.${merch.tier}`) : "",
    container: merch.container,
    base: loc("ventures.desk.perStone", { gp: gpLabel(merch.pricePerStoneGp) }),
    baseTip: citeOf("mercantile", "merchandiseTypes") ?? "",
  };
}

/**
 * One good's row under Arbitrage. Its demand is the seat's own, so a figure
 * the trader has not learned stays unknown; the month's price shows once a
 * solicitation has opened the good, or to the Judge.
 * @param {{key: string, label: string}} option
 * @param {Market} market
 * @returns {Record<string, unknown> & {active: boolean}}
 */
function goodRow({ key: category, label }, market) {
  const { entered, isGM } = market;
  const { merch, open, held, row, queued, marketCp } = goodState(category, market);
  const canTrade = open > 0;
  const stepCp = Math.max(1, Math.round((merch?.priceStepGp ?? 0) * CP_PER_GP));
  const shownCp = marketCp !== null && (canTrade || isGM) ? haggledCp({ priceCp: marketCp, stepCp, row }) : null;
  const demand = market.demandRows.find((d) => d.category === category);
  const maySolicit = entered && !queued;
  return {
    key: category,
    label,
    glyph: goodGlyph(category),
    ...bookShown(merch),
    price: shownCp === null ? "" : loc("ventures.desk.perStone", { gp: gpLabel(shownCp / CP_PER_GP) }),
    demand: demand?.modifier ?? DASH,
    demandTip: demandTip(demand, isGM),
    openLabel: canTrade ? loc("ventures.desk.open", { stones: open }) : "",
    heldLabel: held > 0 ? loc("ventures.desk.held", { n: held }) : "",
    queuedLabel: queued ? `${loc("ventures.kind.solicit")}, ${loc("imports.etaDays", { days: queued.etaDays })}` : "",
    haggle: haggleShown(row, { canTrade, isGM }),
    open,
    selling: held > 0,
    holds: market.holds,
    canTrade,
    blocked: row?.state === "outraged" && !isGM,
    canSolicit: maySolicit && !canTrade,
    canSolicitMore: maySolicit && canTrade,
    active: [canTrade, queued, held > 0].some(Boolean),
  };
}

/**
 * Where a demand figure came from, or why there is none to show.
 * @param {DemandRow | undefined} row
 * @param {boolean} isGM
 * @returns {string}
 */
function demandTip(row, isGM) {
  if (row?.tip) return row.tip;
  if (row) return loc("ventures.desk.demandTip");
  return loc(isGM ? "ventures.desk.demandUnset" : "ventures.desk.demandUnknown");
}

/**
 * One good's row under Demand: the figure this seat may see and, for the
 * Judge, the value the controls beside it start from.
 * @param {{key: string, label: string}} option
 * @param {DeskContext} context
 * @returns {object}
 */
function demandRow({ key, label }, { demandRows, isGM }) {
  const row = demandRows.find((d) => d.category === key);
  return {
    key,
    label,
    glyph: goodGlyph(key),
    modifier: row?.modifier ?? DASH,
    value: row ? Number(row.modifier.replace("−", "-")) : "",
    tip: demandTip(row, isGM),
    pinned: Boolean(row?.pinned),
    baseNote: row?.baseNote ?? "",
    inputAria: loc("ventures.desk.setDemandGood", { label }),
    lowerAria: loc("ventures.desk.demandStep", { label, step: signed(-1) }),
    raiseAria: loc("ventures.desk.demandStep", { label, step: signed(1) }),
    pinAria: loc(row?.pinned ? "ventures.desk.unpinGood" : "ventures.desk.pinGood", { label }),
  };
}

/**
 * The goods both views list: those on offer to this seat, and any a demand or
 * a solicitation names that the catalogue no longer offers.
 * @param {DeskContext} context
 * @param {Solicitation[]} opened
 * @returns {Array<{key: string, label: string}>}
 */
function goodsListed({ merchOptions, demandRows }, opened) {
  const named = [...demandRows, ...opened.map(({ category }) => {
    /** @type {unknown} */
    const merch = merchandiseFor(category);
    return { category, label: /** @type {Merchandise | null} */ (merch)?.label ?? category };
  })].map(({ category, label }) => ({ key: category, label }));
  return [...new Map([...named, ...merchOptions].map((good) => [good.key, good])).values()];
}

/**
 * How the trader's venture stands.
 * @param {boolean} entered
 * @param {QueuedDay[]} queued
 * @returns {"entered" | "entering" | "notEntered"}
 */
function standing(entered, queued) {
  if (entered) return "entered";
  return queued.some((a) => a.kind === "enter") ? "entering" : "notEntered";
}

/**
 * The venture the trader acts in this month: whose it is, its queued days, the vehicles it came with.
 * @param {DeskSheet} sheet
 * @param {Holder | null} trader
 * @param {DeskContext} context
 * @returns {Market}
 */
function marketOf(sheet, trader, { venture, isGM, ventureActions, demandRows }) {
  const goods = /** @type {Goods} */ (/** @type {unknown} */ (sheet.actor.system.market.goods));
  /** @type {number} */
  const monthStart = marketMonthStart();
  const entered = Boolean(venture?.entered);
  const key = trader ? ventureKey(goods, { partyId: String(partyOf(trader).id), actorUuid: trader.uuid, monthStart }) : { partyId: "", entrantUuid: "" };
  /** @type {unknown} */
  const docs = entered ? ventureVehicles(venture) : [];
  const vehicles = /** @type {Holder[]} */ (docs);
  return {
    goods, key, monthStart, trader, entered, isGM, demandRows,
    queued: ventureActions.filter((a) => a.entrantKey === `${key.partyId}|${key.entrantUuid}`),
    holders: trader ? [trader, ...vehicles] : [],
    holds: trader ? holdsOf(trader, vehicles) : [],
  };
}

/**
 * Add the venture panel, the entry form and the two views (`desk`) to the tab's render context.
 * @param {DeskSheet} sheet
 * @param {Holder | null} trader
 * @param {DeskContext} context
 * @param {QuoteHtml} quoteHtml
 */
export function prepareVentures(sheet, trader, context, quoteHtml) {
  const market = marketOf(sheet, trader, context);
  const status = standing(market.entered, market.queued);
  const listed = goodsListed(context, market.entered ? market.goods.solicitations : []);
  const rows = listed.map((good) => goodRow(good, market));
  const visit = market.entered ? context.venture : null;
  context.desk = {
    status,
    entered: market.entered,
    statusLabel: loc(`ventures.${status}`),
    intro: trader ? loc("ventures.desk.intro", { name: trader.name }) : "",
    entry: trader && status === "notEntered" ? entryContext(sheet, trader, quoteHtml) : null,
    tiles: visit ? tilesOf(visit) : [],
    leaveStay: visit ? stayLine(visit, trader) : "",
    goods: [...rows.filter((r) => r.active), ...rows.filter((r) => !r.active)],
    demand: listed.map((good) => demandRow(good, context)),
    views: VIEWS.map((view) => ({ view, label: loc(`ventures.desk.view.${view}`) })),
  };
}

/**
 * Show one view and mark its button.
 * @param {HTMLElement} desk
 * @param {string} view
 */
function showView(desk, view) {
  for (const button of desk.querySelectorAll("[data-venture-view]")) button.setAttribute("aria-pressed", String(button.getAttribute("data-venture-view") === view));
  for (const panel of desk.querySelectorAll("[data-venture-panel]")) panel.toggleAttribute("hidden", panel.getAttribute("data-venture-panel") !== view);
}

/**
 * Wire the desk after a render: the entry form, the view buttons, and the
 * questions asked in place before a day or a visit is given up.
 * @param {DeskSheet} sheet
 * @param {Holder | null} trader
 * @param {QuoteHtml} quoteHtml
 */
export function bindVentures(sheet, trader, quoteHtml) {
  bindEntry(sheet, trader, quoteHtml);
  const desk = /** @type {HTMLElement | null} */ (sheet.element.querySelector("[data-venture-desk]"));
  if (!desk) return;
  showView(desk, sheet._ventureView ?? "arbitrage");
  for (const button of /** @type {NodeListOf<HTMLElement>} */ (desk.querySelectorAll("[data-venture-view]"))) {
    button.addEventListener("click", () => {
      const view = button.dataset["ventureView"] ?? "arbitrage";
      sheet._ventureView = view;
      showView(desk, view);
    });
  }
  for (const ask of /** @type {NodeListOf<HTMLElement>} */ (desk.querySelectorAll("[data-ask]"))) {
    const question = /** @type {HTMLElement | null} */ (ask.nextElementSibling);
    const asking = (/** @type {boolean} */ on) => {
      ask.hidden = on;
      if (question) question.hidden = !on;
      (on ? question?.querySelector("button") : ask)?.focus();
    };
    ask.addEventListener("click", () => {
      asking(true);
    });
    question?.querySelector("[data-ask-no]")?.addEventListener("click", () => {
      asking(false);
    });
  }
}
