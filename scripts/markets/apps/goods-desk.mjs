// @ts-check
/**
 * The Ventures tab's Goods view: every good with where it stands for the
 * trader this month, and the work on the one picked above the table.
 */
import { LANG } from "../constants.mjs";
import { DASH, gpLabel } from "../../lib/figure-text.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { grey, reasonShown } from "../../lib/greyed.mjs";
import { refusalOf } from "../../lib/market-acts.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { dateLabel, secondsPerDay } from "../../lib/world-time.mjs";
import { now } from "../../henchmen/time.mjs";
import { marketKnownTo } from "../engine/known-market.mjs";
import { mayTrade, merchandiseFor } from "../engine/merchandise.mjs";
import { wantedElsewhere } from "../engine/party-reports.mjs";
import { cargoHandling } from "../engine/printed-trade.mjs";
import { refusalText } from "../engine/refusal.mjs";
import { scarceRefusal, solicitDay, tradeFavour } from "../engine/trade-terms.mjs";
import { meanCostCp, soldCostCp } from "../engine/load-cost.mjs";
import { loadsHeld, ventureFor } from "../engine/ventures.mjs";
import { loadStacks } from "../engine/manifest.mjs";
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
 * @returns {{merch: Merchandise | null, opened: number, way: string, asked: boolean, open: number, held: number, row: Haggle | null, queued: QueuedDay | undefined, marketCp: number | null, detail: string}}
 */
function goodState(category, { goods, key, monthStart, trader, entered, holders, queued }) {
  /** @type {unknown} */
  const found = merchandiseFor(category);
  /** @type {(row: {category: string, monthStartTime: number}) => boolean} */
  const ofMonth = (row) => row.category === category && row.monthStartTime === monthStart;
  const price = goods.merchPrices.find(ofMonth);
  const { stones: opened, way, asked } = entered ? openedStones(goods.solicitations, key, { category, monthStart }) : { stones: 0, way: "", asked: false };
  return {
    merch: /** @type {Merchandise | null} */ (found),
    opened,
    way,
    asked,
    open: Math.floor(opened),
    held: holders.reduce((n, holder) => n + Number(loadsHeld(holder, category, trader?.uuid)), 0),
    row: trader && haggleOf(goods.haggles, { actorUuid: trader.uuid, category, monthStart }),
    queued: queued.find((a) => a.kind === "solicit" && a.categoryKey === category),
    marketCp: price?.priceCp ?? null,
    detail: price?.detail ?? "",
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

/** @type {(state: {open: number, marketCp: number | null}) => boolean} whether a good stands open to trade at a known price */
const tradable = ({ open, marketCp }) => open > 0 && marketCp !== null;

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
 * @param {{queued: QueuedDay | undefined, row: Haggle | null, open: number, opened: number, entered: boolean, marketCp: number | null, fruitless: boolean}} state
 * @returns {Stand}
 */
function standOf({ queued, row, open, opened, entered, marketCp, fruitless }) {
  const talks = row && (open > 0 || row.state === "outraged") ? { text: loc(`ventures.haggle.state.${row.state}`), tone: { grudging: "warn", outraged: "neg", agreed: "gold" }[/** @type {string} */ (row.state)] ?? "plain", icon: "", tip: loc("goods.talksTip") } : null;
  if (queued) return { icon: "fa-hourglass-half acks-extras-gi--hourglass", text: queued.left.hours === null ? loc("goods.asking", { days: queued.left.days }) : loc("goods.askingHours", { hours: queued.left.hours }), tone: "", tip: loc("tip.eta") };
  if (talks) return talks;
  if (open > 0 && marketCp === null) return { icon: "", text: loc("goods.unpriced"), tone: "", tip: loc("goods.unpricedTip") };
  if (open > 0) return { icon: "", text: loc("goods.open"), tone: "", tip: loc("ventures.desk.openTip") };
  if (opened > 0) return { icon: "", text: loc("goods.gathering"), tone: "", tip: loc("goods.gatheringTip") };
  if (fruitless) return { icon: "", text: loc("goods.fruitless"), tone: "", tip: "" };
  return { icon: "", text: entered ? loc("goods.notAsked") : "", tone: "", tip: "" };
}

/**
 * What the Judge alone is shown of a good's price this month, and its die; null on a player's seat.
 * @param {Market} market
 * @param {{merch: Merchandise | null, marketCp: number | null, detail: string}} state
 * @param {string} price the trader's own, which `now` is left out for where the market's is the same
 * @returns {{base: string, now: string, how: string, set: boolean, cp: number | ""} | null}
 */
function judgePrice({ isGM }, { merch, marketCp, detail }, price) {
  if (!isGM || !merch) return null;
  const set = marketCp !== null;
  const worth = set ? gpLabel(marketCp / CP_PER_GP) : "";
  return { base: gpLabel(merch.pricePerStoneGp), now: worth === price ? "" : worth, how: detail ? loc("monthPrice.how", { detail }) : "", set, cp: marketCp ?? "" };
}

/**
 * What one more day of asking for a good opens. A good offered only at an extreme of demand is told as that and no
 * more: its stones and its way give the demand away, so they are worked into the Judge's own line alone.
 * @param {string} category
 * @param {Market} market
 * @param {Haggle | null} row
 * @returns {{text: string, judge: string, scarce: boolean}}
 */
function opensOf(category, { place, trader, entered, isGM }, row) {
  const none = { text: "", judge: "", scarce: false };
  const good = merchandiseFor(category);
  /** @type {unknown} */
  const venture = entered && trader ? ventureFor(/** @type {never} */ (place), /** @type {never} */ (trader)) : null;
  if (!good || !venture || !trader) return none;
  const { gained, way, scarce, told } = solicitDay(/** @type {never} */ (place), /** @type {never} */ (trader), { good: /** @type {never} */ (good), venture: /** @type {never} */ (venture), known: marketKnownTo(/** @type {never} */ (place), /** @type {never} */ (trader)) });
  if (row?.state === "outraged") return { ...none, scarce: told === "extreme" };
  if (told === "stones") return { ...none, text: gained > 0 ? loc("goods.opens", { n: gained }) : "" };
  const amount = gained > 0 ? loc(`goods.judgeOpens${way ? `.${way}` : ".both"}`, { n: gained }) : loc("goods.judgeOpens.nothing");
  return { text: told === "extreme" ? loc("goods.extremeOnly") : "", judge: isGM ? amount : "", scarce: isGM ? scarce : told === "extreme" };
}

/** @type {(market: Market, merch: Merchandise | null, good: string) => {name: string, good: string} | null} what the trader lacks the power to trade */
const barredFrom = ({ trader }, merch, good) => (!trader || mayTrade(/** @type {never} */ (trader), /** @type {never} */ (merch)) ? null : { name: trader.name, good });

/** @type {(market: Market, merch: Merchandise | null, way: string) => string} the ways a good opened at an extreme of demand cannot be traded at today's, "buy", "sell" or both */
const shutWays = ({ place }, merch, way) => (merch && way ? ["buy", "sell"].filter((direction) => scarceRefusal(/** @type {never} */ (place), /** @type {never} */ (merch), direction, way)).join(" ") : "");

/** @type {(market: Market) => string} why the trader's visit cannot be acted on from where they stand, "" where it can */
function awayFrom({ trader, place }) {
  const rule = trader && refusalOf("marketsVenture.trade", place, { actorUuid: trader.uuid });
  return rule && "error" in rule ? refusalText(String(rule.error), rule) : "";
}

/**
 * Why a good's haggling, trade and further asking cannot be pressed now, each "" where it can.
 * @param {{row: Haggle | null, queued: QueuedDay | undefined, barred: {name: string, good: string} | null, away: string}} state
 * @returns {{haggle: string, trade: string, solicit: string}}
 */
function whyNot({ row, queued, barred, away }) {
  const outraged = row?.state === "outraged" ? loc("goods.why.outraged") : "";
  const power = barred ? refusalText("needsPower", barred) : "";
  const talks = row?.state === "grudging" ? loc("goods.why.answer") : refusalText("haggleClosed");
  const barring = away || outraged;
  const trade = barring || power;
  const asking = queued ? loc("goods.why.asking") : "";
  return { haggle: reasonShown(barring || (canHaggle(row) ? "" : talks)), trade, solicit: reasonShown(trade) || asking };
}

/**
 * The market a trader's reports say wants a good more than this one, as its link.
 * @param {import("../engine/party-reports.mjs").Wanted | undefined} wanted
 * @returns {{text: string, tip: string, uuid: string} | null}
 */
const wantedLink = (wanted) => (wanted ? { text: loc("goods.wanted", { market: wanted.market, dm: signed(wanted.dm) }), tip: loc("goods.wantedTip", { date: dateLabel(wanted.time) }), uuid: wanted.uuid } : null);

/**
 * What the trader's reports say of the other markets' demand, against this one's as they know it.
 * @param {Market} market
 * @returns {Map<string, import("../engine/party-reports.mjs").Wanted>}
 */
function wantedAt({ trader, marketUuid, demandShown, demandRows }) {
  if (!trader) return new Map();
  const shown = demandShown ? new Map(demandRows.map(({ category, modifier }) => /** @type {const} */ ([category, Number(modifier.replace("−", "-"))])).filter(([, dm]) => Number.isFinite(dm))) : null;
  return wantedElsewhere(/** @type {never} */ (trader), marketUuid, shown);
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
  const { merch, opened, way, asked, open, held, row, queued, marketCp } = state;
  const opens = opensOf(category, market, row);
  const canTrade = tradable(state);
  const stepCp = Math.max(1, Math.round((merch?.priceStepGp ?? 0) * CP_PER_GP));
  const { favour, route, charter } = trader ? tradeFavour({ uuid: market.marketUuid }, trader, { key: category }) : { favour: 0, route: "", charter: "" };
  const cpAt = (/** @type {string} */ direction) => tradedCp({ priceCp: marketCp ?? 0, stepCp, row, direction, favour });
  const priced = marketCp !== null && (asked || isGM);
  const [buyCp, sellCp] = [cpAt("buy"), cpAt("sell")];
  const demand = market.demandRows.find((d) => d.category === category);
  const price = priced ? [...new Set([buyCp, sellCp])].map((cp) => gpLabel(cp / CP_PER_GP)).join(" / ") : DASH;
  return {
    key: category,
    label,
    glyph: goodGlyph(category),
    ...bookShown(merch),
    price,
    priceTip: loc(favour > 0 ? "goods.bothTip" : "ventures.desk.priceTip"),
    route,
    charter,
    demand: demand?.modifier ?? DASH,
    demandTip: demandTip(demand, isGM),
    open: opened > 0 ? loc("ventures.desk.stone", { n: opened }) : DASH,
    held: held > 0 ? loc("ventures.desk.stone", { n: held }) : DASH,
    month: judgePrice(market, state, price),
    stand: standOf({ queued, row, open, opened, entered, marketCp, fruitless: asked && opened === 0 && way === "" && opens.scarce }),
    opens,
    why: whyNot({ row, queued, barred: barredFrom(market, merch, label), away: awayFrom(market) }),
    queued,
    canTrade,
    canSolicit: entered && !queued,
    shut: shutWays(market, merch, way),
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
 * The holds a load can go into or out of, each with what a stone of the good in it cost; blank where it holds none.
 * @param {string} category
 * @param {Market} market
 * @returns {Array<Record<string, unknown>>}
 */
function holdsWithCost(category, { holds, holders, place, trader }) {
  const merch = merchandiseFor(category);
  return holds.map((hold) => {
    const holder = holders.find(({ uuid }) => uuid === hold.uuid) ?? place;
    const loads = /** @type {(holder: unknown, category: string, uuid?: string) => object[]} */ (loadStacks)(holder, category, trader?.uuid);
    return { ...hold, held: Number(loadsHeld(/** @type {never} */ (holder), category, trader?.uuid)), costCp: loads.length ? meanCostCp(/** @type {never} */ (loads), merch) : "" };
  });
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
    holds: holdsWithCost(good.key, market),
    again: row?.state === "continue",
    asked: row?.state === "grudging",
    canClear: market.isGM && row !== null,
    outraged: row?.state === "outraged",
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
  const first = listed.find(({ key }) => tradable(goodState(key, market)))?.key ?? "";
  const picked = sheet._venturePick ?? first;
  const wanted = wantedAt(market);
  const rows = listed.map((good) => Object.assign(goodRow(good, market, picked), { wanted: wantedLink(wanted.get(good.key)) }));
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
 * Write what a sale's goods cost and what it earns over that; blank for a purchase and for an empty hold.
 * @param {HTMLElement} panel
 * @param {(name: string, text: string) => void} write
 * @param {{sale: boolean, cp: number, stones: number}} offer
 */
function tellGain(panel, write, { sale, cp, stones }) {
  const costCp = /** @type {HTMLSelectElement | null} */ (panel.querySelector('[data-offer="hold"]'))?.selectedOptions[0]?.dataset["costCp"] ?? "";
  const sold = sale && costCp !== "";
  const gainCp = Math.max(0, cp) - soldCostCp(Number(costCp), stones);
  write("cost", sold ? loc("goods.cost", { gp: gpLabel(Number(costCp) / CP_PER_GP) }) : "");
  write("gain", sold ? loc(gainCp < 0 ? "goods.loss" : "goods.profit", { gp: gpLabel(Math.abs(gainCp) / CP_PER_GP) }) : "");
  panel.querySelector("[data-offer-ref]")?.toggleAttribute("hidden", !sold);
}

/**
 * Grey the trade's button, with the reason on it, while what the panel holds cannot be traded.
 * @param {HTMLElement} panel
 * @param {{way: string, stones: number}} offer
 */
function tellWhyNot(panel, { way, stones }) {
  const button = /** @type {HTMLElement | null} */ (panel.querySelector('[data-action="ventureTrade"]'));
  if (!button) return;
  const { open, shut = "", good = "", why = "" } = panel.dataset;
  const hold = /** @type {HTMLSelectElement | null} */ (panel.querySelector('[data-offer="hold"]'))?.selectedOptions[0];
  const { held = "0", free = "", name = "" } = hold?.dataset ?? {};
  const refusals = [
    { code: way === "buy" ? "scarceBuy" : "scarceSell", when: shut.split(" ").includes(way), data: { good: panel.dataset["label"] ?? good } },
    { code: "notSolicited", when: stones > Number(open), data: { remaining: open } },
    { code: "noLoads", when: way === "sell" && stones > Number(held), data: { remaining: held } },
    { code: "noRoom", when: way === "buy" && free !== "" && stones > Number(free), data: { remaining: free, hold: name } },
  ];
  const refused = refusals.find(({ when }) => when);
  const reason = why || (refused ? refusalText(refused.code, refused.data) : "");
  grey(button, reasonShown(reason), loc("goods.tradeTip"));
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
  tellWhyNot(panel, { way, stones });
  write("act", loc(`goods.${way}`, { n: stones, gp: gpLabel(Math.max(0, cp) / CP_PER_GP) }));
  write("hold", loc(way === "sell" ? "goods.outOf" : "goods.into"));
  write("labour", labour ? loc("goods.labour", { gp: gpLabel(labour / CP_PER_GP) }) : "");
  tellGain(panel, write, { sale: way === "sell", cp, stones });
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
