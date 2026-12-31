// @ts-check
/**
 * The Ventures tab: where the acting trader's venture stands, the entry form
 * or the visit's figures, what waits on the trader, and the work inside the market in five views.
 * Drawn from what the tab already prepared and from the market's own rows; every write is the engine's.
 */
import { LANG, MODULE_ID } from "../constants.mjs";
import { DASH, gpLabel, gpText } from "../../lib/figure-text.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { refusalOf } from "../../lib/market-acts.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { dayOfWorldTime } from "../../lib/world-time.mjs";
import { holdOf } from "../../vehicles/hold.mjs";
import { merchandiseFor } from "../engine/merchandise.mjs";
import { partyOf } from "../engine/parties.mjs";
import { disreputableAt } from "../engine/capital.mjs";
import { routeItems } from "../engine/steady-routes.mjs";
import { marketMonthStart } from "../engine/trade.mjs";
import { ventureVehicles } from "../engine/ventures.mjs";
import { performWarehouse, warehouseRoom } from "../engine/warehouses.mjs";
import { goodGlyph } from "../glyphs.mjs";
import { ventureKey } from "../rules/arbitrage.mjs";
import { stayOwed, stayStart } from "../rules/stay.mjs";
import { bindCarriage, carriageContext, report } from "./carriage-desk.mjs";
import { bindGoods, demandTip, goodsContext } from "./goods-desk.mjs";
import { whyShut } from "../engine/refusal.mjs";
import { mayRumor, rumorDayRefusal } from "../engine/rumors.mjs";
import { bindHoldings, holdingsContext } from "./holdings-desk.mjs";
import { bindRoutes, routesContext } from "./routes-desk.mjs";
import { bindEntry, entryContext } from "./venture-entry.mjs";
import { waitingAt } from "./waiting.mjs";

const loc = makeLoc(LANG);

/** The act a dedicated day is posted by. */
const DAY = "marketsVenture.day";

/**
 * @typedef {import("../rules/haggle.mjs").Haggle} Haggle
 * @typedef {import("./venture-entry.mjs").Holder} Holder
 * @typedef {import("./venture-entry.mjs").QuoteHtml} QuoteHtml
 * @typedef {{entered: boolean, entrantUuid: string, partyId: string, impact: number, cargoSt: number, effectiveClass: number | null, tollCp: number, tariffCp: number, stayCpPerDay: number, stayAt: string, staySettled: boolean, enteredTime: number}} Venture
 * @typedef {{partyId: string, entrantUuid: string}} Key
 * @typedef {Key & {category: string, stones: number, monthStartTime: number}} Solicitation
 * @typedef {{category: string, priceCp: number, monthStartTime: number, detail?: string}} MonthPrice
 * @typedef {{solicitations: Solicitation[], merchPrices: MonthPrice[], haggles: Haggle[], ventures: object[], actions: object[]}} Goods
 * @typedef {{category: string, label: string, modifier: string, tip?: string, pinned?: boolean, baseNote?: string}} DemandRow
 * @typedef {{trueLabel: string, effectiveLabel: string, shifted: boolean, network: boolean, known: boolean}} TradeClass
 * @typedef {{categoryKey: string, entrantKey: string, kind: string, tripId: string, left: {days: number, hours: number | null}}} QueuedDay
 * @typedef {{isGM: boolean, venture: Venture | null, ventureActions: QueuedDay[], demandRows: DemandRow[], merchOptions: Array<{key: string, label: string}>, tradeClass?: TradeClass, desk?: object}} DeskContext
 * @typedef {import("./venture-entry.mjs").EntrySheet & {_ventureView?: string, _ventureHolds?: Hold[], _venturePick?: string, _ventureWay?: string, _goodsScope?: string, render: () => unknown}} DeskSheet
 * @typedef {{uuid: string, label: string, selected: boolean, free: number | null}} Hold `free` the whole stones it has room for, null where nobody can say
 * @typedef {{marketUuid: string, place: unknown, goods: Goods, key: Key, monthStart: number, trader: Holder | null, entered: boolean, isGM: boolean, demandShown: boolean, holders: Holder[], holds: Hold[], demandRows: DemandRow[], queued: QueuedDay[], outside: boolean}} Market
 */

/** The tab's views, in the order drawn. */
const VIEWS = Object.freeze(["goods", "carriage", "holdings", "demand", "ledger"]);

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
  const owed = stayOwed({ cpPerDay: venture.stayCpPerDay, arrivalDay: dayOfWorldTime(stayStart(venture)), departureDay: dayOfWorldTime(SECONDS_NOW()) });
  return loc("ventures.leaveStay", { gp: owed.cp / CP_PER_GP, days: owed.days, name: trader.name });
}

/**
 * The entered venture's figures, each with where it came from.
 * @param {Venture} venture
 * @param {DeskContext["tradeClass"]} tradeClass
 * @param {Holder[]} vehicles
 * @returns {Array<{label: string, value: string, tip: string, chip?: string}>}
 */
function factsOf(venture, tradeClass, vehicles) {
  const cls = venture.effectiveClass ?? DASH;
  const impactTip = loc("ventures.desk.impactTip", { stone: venture.cargoSt, cls });
  const facts = [
    { label: loc("trade.marketClass"), value: tradeClass?.trueLabel ?? DASH, tip: impactTip, chip: loc("ventures.desk.tradesAs", { n: cls }) },
    { label: loc("ventures.desk.impact"), value: String(venture.impact), tip: impactTip },
    holdFact(venture, vehicles),
    { label: loc("ventures.desk.paid"), value: gpLabel((venture.tollCp + venture.tariffCp) / CP_PER_GP), tip: loc("ventures.desk.paidTip", { toll: gpLabel(venture.tollCp / CP_PER_GP), tariff: gpLabel(venture.tariffCp / CP_PER_GP) }) },
  ];
  if (venture.stayCpPerDay > 0) {
    const where = loc(`ventures.stayAt.${venture.stayAt}`);
    const owed = stayOwed({ cpPerDay: venture.stayCpPerDay, arrivalDay: dayOfWorldTime(stayStart(venture)), departureDay: dayOfWorldTime(SECONDS_NOW()) });
    facts.push({ label: loc("ventures.desk.staySoFar"), value: gpLabel(owed.cp / CP_PER_GP), tip: `${loc("ventures.desk.perDay", { gp: venture.stayCpPerDay / CP_PER_GP })}, ${loc("ventures.desk.stayDays", { days: owed.days })}. ${loc("ventures.desk.stayTip", { where })}` });
  }
  return facts;
}

/**
 * The stone the vehicles carry between them, and what they can.
 * @param {Holder[]} vehicles
 * @returns {{used: number, total: number}} a hold nobody could weigh counts as empty
 */
function holdRoom(vehicles) {
  const holds = vehicles.map((vehicle) => /** @type {{capacity: number, free: number | null}} */ (holdOf(vehicle)));
  return { total: holds.reduce((sum, { capacity }) => sum + capacity, 0), used: holds.reduce((sum, { capacity, free }) => sum + (free === null ? 0 : capacity - free), 0) };
}

/**
 * What the vehicles entered with carry of what they can, or the capacity declared where none could be weighed.
 * @param {Venture} venture
 * @param {Holder[]} vehicles
 * @returns {{label: string, value: string, tip: string}}
 */
function holdFact(venture, vehicles) {
  const { used, total } = holdRoom(vehicles);
  const names = vehicles.map(({ name }) => name).join(", ");
  if (!vehicles.length) return { label: loc("ventures.desk.cargo"), value: loc("ventures.desk.stone", { n: gpText(venture.cargoSt) }), tip: loc("ventures.desk.cargoTip") };
  return { label: loc("ventures.desk.holdLabel"), value: loc("ventures.desk.holdUsed", { used: gpText(Math.ceil(used)), total: gpText(Math.floor(total)) }), tip: loc("ventures.desk.holdTip", { names }) };
}

/**
 * The chips beside the heading: what stands for or against the trader here.
 * @param {DeskSheet} sheet
 * @param {Holder | null} trader
 * @param {DeskContext["tradeClass"]} tradeClass
 * @returns {Array<{label: string, tone: string, tip: string}>}
 */
function chipsOf(sheet, trader, tradeClass) {
  const place = sheet.actor;
  const routes = trader ? routeItems(/** @type {never} */ (trader)).filter(({ system }) => system.markets.includes(place.uuid)) : [];
  return [
    ...(tradeClass?.network ? [{ label: loc(tradeClass.known ? "ventures.desk.networkOn" : "ventures.desk.networkOff"), tone: tradeClass.known ? "gold" : "", tip: tradeClass.known ? tradeClass.effectiveLabel : loc("trade.networkUnknown") }] : []),
    ...routes.map(({ name }) => ({ label: loc("ventures.desk.routeChip", { name }), tone: "gold", tip: loc("ventures.route.tip") })),
    ...(disreputableAt(place, trader) ? [{ label: loc("loan.disreputable"), tone: "neg", tip: loc("loan.disreputableTip") }] : []),
  ];
}

/**
 * Where the venture's loads go or come from: the trader's packs, a vehicle
 * entered with, the first of those picked, or the space they rent here.
 * @param {Holder} trader
 * @param {Holder[]} vehicles
 * @param {{uuid: string}} place
 * @returns {Hold[]}
 */
function holdsOf(trader, vehicles, place) {
  const { stones, free } = warehouseRoom(place, trader.uuid);
  return [
    { uuid: trader.uuid, label: loc("ventures.holdPacks", { name: trader.name }), selected: !vehicles.length, free: null },
    ...vehicles.map((v, i) => {
      const room = /** @type {{free: number | null}} */ (holdOf(v)).free;
      return { uuid: v.uuid, label: room === null ? v.name : loc("ventures.holdVehicle", { name: v.name, free: Math.max(0, Math.floor(room)) }), selected: i === 0, free: room === null ? null : Math.max(0, Math.floor(room)) };
    }),
    ...(stones ? [{ uuid: place.uuid, label: loc("ventures.holdVehicle", { name: loc("warehouse.name"), free }), selected: false, free }] : []),
  ];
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
    return { category, label: /** @type {{label: string} | null} */ (merch)?.label ?? category };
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
    marketUuid: sheet.actor.uuid, place: sheet.actor, goods, key, monthStart, trader, entered, isGM, demandRows, demandShown: Reflect.get(goods, "playersSeeDemand") === true,
    queued: ventureActions.filter((a) => a.entrantKey === `${key.partyId}|${key.entrantUuid}`),
    holders: trader ? [trader, ...vehicles] : [],
    holds: trader ? holdsOf(trader, vehicles, sheet.actor) : [],
    outside: venture?.stayAt === "anchor",
  };
}

/**
 * Why the trader may not spend a day here, or leave, as things stand; each "" where they may.
 * @param {unknown} place
 * @param {Holder | null} trader
 * @returns {{day: string, leave: string}}
 */
function whyNot(place, trader) {
  const [day, leave] = [DAY, "marketsVenture.leave"].map((act) => (trader ? whyShut(refusalOf(act, place, { actorUuid: trader.uuid })) : ""));
  return { day: day ?? "", leave: leave ?? "" };
}

/** @type {(place: {system: {market: {goods: {ventures: {loadedDay?: number | null}[]}} | null}}) => string} the days each visit's goods are still handled, by which the sheet tells that the clock lets one leave */
export const handlingClock = ({ system: { market } }) => (market?.goods.ventures ?? []).map(({ loadedDay }) => Math.max(0, (loadedDay ?? 0) - (dayOfWorldTime(SECONDS_NOW()) ?? 0))).join(",");

/**
 * Add the venture panel, the entry form and the views (`desk`) to the tab's render context.
 * @param {DeskSheet} sheet
 * @param {Holder | null} trader
 * @param {DeskContext} context
 * @param {QuoteHtml} quoteHtml
 */
export function prepareVentures(sheet, trader, context, quoteHtml) {
  const market = marketOf(sheet, trader, context);
  const status = standing(market.entered, market.queued);
  sheet._ventureHolds = market.holds;
  const listed = goodsListed(context, market.entered ? market.goods.solicitations : []);
  const visit = market.entered ? context.venture : null;
  /** @type {unknown} */
  const docs = ventureVehicles(visit);
  const vehicles = /** @type {Holder[]} */ (docs);
  const place = /** @type {never} */ (sheet.actor);
  const { isGM, tradeClass } = context;
  context.desk = {
    entered: market.entered,
    statusLabel: loc(`ventures.${status}`),
    intro: trader ? loc("ventures.desk.intro", { name: trader.name }) : "",
    chips: chipsOf(sheet, trader, tradeClass),
    entry: trader && status === "notEntered" ? entryContext(sheet, trader, quoteHtml) : null,
    facts: visit ? factsOf(visit, tradeClass, vehicles) : classFacts(tradeClass),
    why: whyNot(sheet.actor, trader),
    leaveStay: visit ? stayLine(visit, trader) : "",
    leaveTip: visit && stayLine(visit, trader) && isGM ? loc("ventures.leaveTip") : "",
    now: waitingAt(place, { trader, isGM, everyone: isGM }),
    goods: goodsContext(sheet, listed, market),
    carriage: carriageContext(place, { trader, venture: /** @type {never} */ (visit), queued: market.queued, isGM, hold: holdRoom(vehicles) }),
    holdings: { ...holdingsContext(place, { trader, isGM }), rumors: trader !== null && (isGM || mayRumor(trader)), rumorsQueued: market.queued.some(({ kind }) => kind === "rumors"), rumorsWhy: trader ? whyShut(refusalOf(DAY, sheet.actor, { actorUuid: trader.uuid }) ?? rumorDayRefusal(sheet.actor, /** @type {never} */ (trader))) : "" },
    routes: isGM ? routesContext(place) : null,
    demand: listed.map((good) => demandRow(good, context)),
    views: VIEWS.map((view) => ({ view, label: loc(`ventures.desk.view.${view}`) })),
  };
}

/**
 * What stands of the market itself while the trader is outside it.
 * @param {DeskContext["tradeClass"]} tradeClass
 * @returns {Array<{label: string, value: string, tip: string, chip?: string}>}
 */
function classFacts(tradeClass) {
  return tradeClass ? [{ label: loc("trade.marketClass"), value: tradeClass.trueLabel, tip: loc("ventures.desk.classTip"), ...(tradeClass.shifted ? { chip: tradeClass.effectiveLabel } : {}) }] : [];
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

/** @type {WeakMap<HTMLElement, Set<string>>} the questions open in a window, by its frame: a redraw keeps the frame, and a window opened again has a new one */
const questions = new WeakMap();

/**
 * Wire the questions asked in place. One open stays open through a redraw, until it is answered or put away.
 * @param {HTMLElement} frame
 * @param {HTMLElement} desk
 * @param {Holder | null} trader  who is asked: another's question is not theirs
 */
function bindQuestions(frame, desk, trader) {
  const open = questions.get(frame) ?? new Set();
  questions.set(frame, open);
  for (const ask of /** @type {NodeListOf<HTMLElement>} */ (desk.querySelectorAll("[data-ask]"))) {
    const question = /** @type {HTMLElement | null} */ (ask.nextElementSibling);
    if (!question) continue;
    const key = `${trader?.uuid ?? ""} ${ask.dataset["ask"] ?? ""}`;
    const show = (/** @type {boolean} */ on) => {
      ask.hidden = on;
      question.hidden = !on;
    };
    show(open.has(key));
    ask.addEventListener("click", () => {
      open.add(key);
      show(true);
      question.querySelector("button")?.focus();
    });
    question.querySelector("[data-ask-no]")?.addEventListener("click", () => {
      open.delete(key);
      show(false);
      ask.focus();
    });
    // Grey, the answer takes no plain click and the question stands; a right click is the Judge's way past.
    const yes = question.querySelector("button:not([data-ask-no])");
    for (const press of ["click", "contextmenu"]) {
      yes?.addEventListener(press, () => {
        if (press === "contextmenu" || yes.getAttribute("aria-disabled") !== "true") open.delete(key);
      });
    }
  }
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
  bindGoods(sheet, desk);
  bindCarriage(/** @type {never} */ (sheet), trader, (sheet._ventureHolds ?? []).filter(({ uuid }) => uuid !== sheet.actor.uuid));
  bindHoldings(/** @type {never} */ (sheet), trader);
  bindRoutes(/** @type {never} */ (sheet));
  bindWatch(sheet, desk, trader);
  showView(desk, sheet._ventureView ?? "goods");
  for (const button of /** @type {NodeListOf<HTMLElement>} */ (desk.querySelectorAll("[data-venture-view], [data-venture-goto]"))) {
    button.addEventListener("click", () => {
      const view = button.dataset["ventureView"] ?? button.dataset["ventureGoto"] ?? "goods";
      sheet._ventureView = view;
      showView(desk, view);
    });
  }
  bindQuestions(sheet.element, desk, trader);
}

/**
 * Follow the picker of who watches the loading.
 * @param {DeskSheet} sheet
 * @param {HTMLElement} desk
 * @param {Holder | null} trader
 */
function bindWatch(sheet, desk, trader) {
  const pick = /** @type {HTMLSelectElement | null} */ (desk.querySelector("[data-venture-watch]"));
  pick?.addEventListener("change", (event) => {
    event.stopPropagation();
    if (!pick.value || !trader) return;
    report(/** @type {never} */ (sheet), performWarehouse(/** @type {never} */ (sheet.actor), "watch", { actorUuid: trader.uuid, watchUuid: pick.value })).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | who watches the loading could not be written`, error);
    });
  });
}
