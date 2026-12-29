// @ts-check
/**
 * The Ventures tab, laid out as a market to walk through.
 *
 * The module runs the ventures themselves: entering, soliciting, haggling,
 * trading, consignments and passengers, warehouses and loans. This draws the
 * head of its tab and its Goods view (`floor.mjs`), and leaves its entry form
 * and its other views in their places. Where the drawing fails, the module's
 * own is shown again. What each CHARACTER knows of a market's demand is kept
 * private here; the party clocks have their button here too.
 */
import { unswitched } from "../lib/automations.mjs";
import { drawHtml } from "./draw.mjs";
import { LANG, LOCATION_TYPE, MODULE_ID } from "./constants.mjs";
import * as merchandise from "../markets/engine/merchandise.mjs";
import * as trade from "../markets/engine/trade.mjs";
import * as tradeTab from "../markets/apps/trade-tab.mjs";
import * as parties from "../markets/engine/parties.mjs";
import * as rules from "../markets/rules.mjs";
import * as worldTime from "../lib/world-time.mjs";
import * as notify from "../lib/notify.mjs";
import * as util from "../lib/util.mjs";
import * as demandRules from "../markets/rules/demand.mjs";
import * as reports from "../markets/rules/reports.mjs";
import * as tradeObjects from "../markets/engine/trade-objects.mjs";
import * as glyphs from "../markets/glyphs.mjs";
import * as glyph from "../lib/glyph.mjs";
import * as ventures from "../markets/engine/ventures.mjs";
import * as arbitrage from "../markets/rules/arbitrage.mjs";
import * as haggle from "../markets/rules/haggle.mjs";
import * as terms from "../markets/engine/trade-terms.mjs";
import * as loadCost from "../markets/engine/load-cost.mjs";
import * as warehouses from "../markets/engine/warehouses.mjs";
import * as printed from "../markets/engine/printed.mjs";
import * as printedTrade from "../markets/engine/printed-trade.mjs";
import * as marketLog from "../location/data/market-log.mjs";
import * as hold from "../vehicles/hold.mjs";
import * as storage from "../lib/storage.mjs";
import * as itemModel from "../lib/item-model.mjs";
import * as money from "../henchmen/acks-adapter.mjs";
import * as season from "../formation/season.mjs";
import { isMarket } from "./places.mjs";
import { FLOOR_ACTIONS, floorContext, floorInput, wireFloor } from "./floor.mjs";
import { mapOf, registerMarketMaps } from "./market-map.mjs";
import { hidePartyDemand, showOwnDemand } from "./private-demand.mjs";
import { registerPrivateWindows } from "./private-windows.mjs";
import { registerReveal } from "./reveal.mjs";
import { clocksState } from "./month-bookmarks.mjs";
import { dateText, openPartyClocks } from "./party-clocks.mjs";

const PATH = `modules/${MODULE_ID}/templates/marketplace`;
const HEAD = `${PATH}/ventures-head.hbs`;
const FLOOR = `${PATH}/ventures-floor.hbs`;
const PARTIALS = [`${PATH}/ventures-glyph.hbs`, `${PATH}/ventures-offer.hbs`];
const ROOT_CLASS = "acks-marketplace-ventures";
const REPLACED = "acks-marketplace-replaced";
/** @type {(key: string) => string} */
const loc = (key) => game.i18n.localize(`${LANG}.ventures.${key}`);

/** The engine's files, by the names the floor calls them. */
const X = { merchandise, trade, tradeTab, parties, rules, worldTime, notify, util, demandRules, reports, tradeObjects, glyphs, glyph, ventures, arbitrage, haggle, terms, loadCost, warehouses, printed, printedTrade, marketLog, hold, storage, itemModel, money, season };
/** @type {Promise<any> | null} */
/** @type {any} */
let loading = null;
/** The engine, once the page's templates are in. */
function extras() {
  loading ??= foundry.applications.handlebars.loadTemplates([HEAD, FLOOR, ...PARTIALS]).then(() => X);
  return loading;
}

/** The page's state on one sheet, kept across redraws: the offers half filled in, the search, the Judge's workings. */
function stateOf(/** @type {any} */ sheet, /** @type {any} */ traderUuid) {
  const s = (sheet._marketplaceVentures ??= { traderUuid: null });
  if (s.traderUuid !== traderUuid) {
    s.traderUuid = traderUuid;
    delete s.offers;
  }
  return s;
}

/** Which party the calendar runs for, and the date; null while no party runs apart. */
function clockContext(/** @type {any} */ x, /** @type {any} */ trader) {
  const { active } = clocksState();
  if (!active) return null;
  const name = active === x.parties.DEFAULT_PARTY_ID ? game.i18n.localize(`${LANG}.clocks.wholeTable`) : (x.parties.partiesConfig().find((/** @type {any} */ p) => p.id === active)?.name ?? active);
  return { name, date: dateText(Math.floor(game.time.worldTime)), mine: x.parties.partyOf(trader).id === active };
}

/* ----------------------------- the module's own ----------------------------- */

/** The parts of the module's desk this page stands in for: its heading, figures and buttons, and the Goods view. */
function nativeParts(/** @type {any} */ tab) {
  const desk = tab.querySelector(":scope > [data-venture-desk]");
  const goods = desk?.querySelector('[data-venture-panel="goods"]') ?? null;
  const first = (/** @type {any} */ selector) => desk?.querySelector(`:scope > ${selector}`) ?? null;
  return { desk, goods, head: first(".acks-extras-frame__rule"), facts: first(".acks-extras-markets-facts"), tools: first(".acks-extras-markets-toolbar") };
}

/** Put the module's own heading and Goods view away, or bring them back. */
function replaceNative(/** @type {any} */ tab, /** @type {any} */ on) {
  const { goods, head, facts, tools } = nativeParts(tab);
  for (const el of [head, facts, tools, ...(goods ? [...goods.children].filter((c) => !c.classList.contains(ROOT_CLASS)) : [])]) el?.classList.toggle(REPLACED, on);
}

/** What the module's heading says that this page repeats: its figures, its chips, what leaving costs, and whether the Judge may list the market as known. */
function nativeSays(/** @type {any} */ tab) {
  const { head, facts, tools } = nativeParts(tab);
  const text = (/** @type {any} */ el) => el?.textContent.trim() ?? "";
  const known = tools?.querySelector('[data-action="toggleKnownMarket"]');
  return {
    facts: [...(facts?.querySelectorAll(".acks-extras-frame__fact") ?? [])].map((f) => ({ label: text(f.querySelector(".acks-extras-frame__fact-label")), value: text(f.querySelector(".acks-extras-frame__fact-value")), chip: text(f.querySelector(".acks-extras-frame__chip")), tip: f.dataset.tooltipText ?? "" }))
      // "Class 5, trades as Class 5" says one thing twice.
      .map((f) => (f.value && f.chip.endsWith(f.value) ? { ...f, chip: "" } : f)),
    chips: [...(head?.querySelectorAll(".acks-extras-frame__chip") ?? [])].map((c) => ({ label: text(c), tip: c.dataset.tooltipText ?? "", tone: c.classList.contains("is-gold") ? "is-gold" : c.classList.contains("is-neg") ? "is-bad" : "" })),
    leaveText: text(tools?.querySelector(".acks-extras-markets-ask")?.firstChild),
    knownHere: known ? { on: known.getAttribute("aria-pressed") === "true" } : null,
  };
}

/** The queued days this page shows need no second telling in "Needs you now". */
function thinWaiting(/** @type {any} */ tab, /** @type {any} */ pending) {
  const { desk } = nativeParts(tab);
  const table = desk?.querySelector(":scope > .acks-extras-markets-now");
  if (!table) return;
  const mine = new Set(pending.map((/** @type {any} */ p) => p.id));
  const rows = [...table.querySelectorAll("tbody > tr")];
  for (const row of rows) row.classList.toggle(REPLACED, mine.has(row.querySelector('[data-action="ventureCancel"]')?.dataset.actionId));
  const empty = rows.every((row) => row.classList.contains(REPLACED));
  for (const el of [table, table.previousElementSibling]) el?.classList.toggle(REPLACED, empty);
}

/* ---------------------------------- drawing --------------------------------- */

const tabOf = (/** @type {any} */ sheet) => sheet.element?.querySelector('.tab[data-tab="ventures"] .acks-extras-markets-trade') ?? null;
const rootsOf = (/** @type {any} */ tab) => ({ head: tab?.querySelector(`:scope > .${ROOT_CLASS}`) ?? null, floor: tab?.querySelector(`[data-venture-panel="goods"] > .${ROOT_CLASS}`) ?? null });

/** Draw the page on `sheet`. */
async function renderVentures(/** @type {any} */ sheet) {
  const tab = tabOf(sheet);
  const { head, floor } = rootsOf(tab);
  if (!head || !floor) return;
  try {
    const x = await extras();
    const trader = x.tradeTab.actingTrader(sheet);
    if (!trader) {
      // the module says who is missing.
      head.replaceChildren();
      floor.replaceChildren();
      replaceNative(tab, false);
      return;
    }
    await x.rules.marketSets.catalogue.load();
    const s = stateOf(sheet, trader.uuid);
    const context = { ...floorContext(x, sheet, trader, s, game.user.isGM), ...nativeSays(tab), clock: clockContext(x, trader) };
    // Running the calendar on would move another party's day, not this trader's.
    if (context.clock && !context.clock.mine) context.settleAt = null;
    const draw = foundry.applications.handlebars.renderTemplate;
    const [top, body] = await Promise.all([draw(HEAD, context), draw(FLOOR, context)]);
    drawHtml(head, top);
    // A field being typed in keeps its place through the redraw.
    const typing = floor.contains(document.activeElement) && /** @type {HTMLElement} */ (document.activeElement).dataset["marketplaceField"] === "find";
    drawHtml(floor, body);
    wireFloor(floor, s);
    if (typing) floor.querySelector('[data-marketplace-field="find"]')?.focus();
    replaceNative(tab, true);
    thinWaiting(tab, context.pending);
  } catch (error) {
    console.error(`${MODULE_ID} | Ventures tab`, error);
    drawHtml(head, `<p class="acks-marketplace-callout is-warn">${foundry.utils.escapeHTML(loc("failed"))}</p>`);
    floor.replaceChildren();
    replaceNative(tab, false);
  }
}

/** Show a player the acting character's own readings where the module draws the party's. */
async function drawOwnDemand(/** @type {any} */ sheet, /** @type {any} */ tab) {
  const x = await extras();
  const trader = x.tradeTab.actingTrader(sheet);
  const entries = trader ? (mapOf(trader, sheet.document).entries ?? {}) : {};
  showOwnDemand(tab, entries, { tip: game.i18n.localize(`${LANG}.demand.ownTip`) });
}

/* -------------------------------- handlers -------------------------------- */

function onInput(/** @type {any} */ sheet, /** @type {any} */ root, /** @type {any} */ event) {
  const trader = X.tradeTab.actingTrader(sheet);
  // The sheet saves itself on any change; these fields are the page's own.
  if (trader && floorInput(root, event.target, stateOf(sheet, trader.uuid))) event.stopPropagation();
}

const ACTIONS = {
  ...FLOOR_ACTIONS,
  /** The Judge's party clocks. */
  clocks() {
    openPartyClocks();
    return false;
  },
};

async function onClick(/** @type {any} */ sheet, /** @type {any} */ root, /** @type {any} */ event) {
  const target = event.target.closest("[data-marketplace-action]");
  if (!target || target.disabled) return;
  event.preventDefault();
  event.stopPropagation();
  const x = await extras();
  const trader = x.tradeTab.actingTrader(sheet);
  if (!trader) {
    x.notify.notifyGuidance("warn", game.i18n.localize("ACKS-MARKETS.trade.noTrader"));
    return;
  }
  const action = /** @type {Record<string, any>} */ (ACTIONS)[target.dataset.marketplaceAction];
  if (!action) return;
  target.disabled = true;
  /** @type {unknown} */
  let changed = true;
  try {
    changed = await action(sheet, x, trader, stateOf(sheet, trader.uuid), target, root, event);
  } finally {
    target.disabled = false;
  }
  if (changed !== false) await renderVentures(sheet);
}

/* ------------------------------ registration ------------------------------ */

function newRoot(/** @type {any} */ app, /** @type {any} */ extra) {
  const root = document.createElement("section");
  root.className = `${ROOT_CLASS} ${extra}`;
  root.addEventListener("click", (ev) => onClick(app, root, ev));
  root.addEventListener("contextmenu", (ev) => {
    if (/** @type {HTMLElement} */ (ev.target).closest("[data-marketplace-roll]")) onClick(app, root, ev);
  });
  root.addEventListener("input", (ev) => { onInput(app, root, ev); });
  // The market's sheet submits on change; nothing here is a field of the market.
  root.addEventListener("change", (ev) => {
    if (/** @type {HTMLElement} */ (ev.target).matches("[data-offer], [data-marketplace-slide], [data-marketplace-field], [data-marketplace-move], [data-marketplace-choose]")) ev.stopPropagation();
    onInput(app, root, ev);
  });
  return root;
}

/** Lay the page over the module's Ventures tab in every market, and keep demand private there. */
export function registerVenturesTab() {
  Hooks.on("renderApplicationV2", (/** @type {any} */ app, /** @type {any} */ html) => {
    if (app.document?.type !== LOCATION_TYPE || !isMarket(app.document) || html?.nodeType !== 1) return;
    hidePartyDemand(app, html, { isGM: game.user.isGM });
    const tab = html.querySelector('.tab[data-tab="ventures"] .acks-extras-markets-trade');
    if (!tab) return;
    const roots = rootsOf(tab);
    const { desk, goods } = nativeParts(tab);
    if (!desk || !goods) return;
    if (!roots.head) desk.before(newRoot(app, "is-head"));
    if (!roots.floor) goods.prepend(newRoot(app, "is-floor"));
    // Once the files are in, the module's own is put away before it is seen.
    if (tradeTab.actingTrader(app)) replaceNative(tab, true);
    if (!game.user.isGM) drawOwnDemand(app, tab).catch((error) => { console.error(`${MODULE_ID} | private market demand`, error); });
    renderVentures(app);
  });

  // A character's map and cargo are items, and the clocks and queued days follow the calendar: redraw the open tabs when either changes.
  const redraw = () => {
    for (const app of /** @type {Iterable<any>} */ (foundry.applications.instances.values())) {
      if (app.document?.type !== LOCATION_TYPE || !app.rendered || !app._marketplaceVentures) continue;
      renderVentures(app);
      const tab = tabOf(app);
      if (tab && !game.user.isGM) drawOwnDemand(app, tab).catch((error) => { console.error(`${MODULE_ID} | private market demand`, error); });
    }
  };
  /** @type {any} */
  let pending = null;
  const soon = () => {
    clearTimeout(pending);
    pending = setTimeout(redraw, 150);
  };
  for (const hook of /** @type {any[]} */ (["createItem", "updateItem", "deleteItem"])) Hooks.on(hook, unswitched(() => { soon(); }));
  Hooks.on("updateWorldTime", unswitched(soon));

  // Assessment reports become the assessor's market map.
  registerMarketMaps(extras);
  // Other windows that would show the party's demand.
  registerPrivateWindows(extras);
  // What an expert learns, and what the Judge chooses to tell.
  registerReveal(extras);
}
