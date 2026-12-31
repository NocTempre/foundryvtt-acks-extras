// @ts-check
/* global game, foundry */
/**
 * The trade routes window: every route on its map, the one picked, a new one,
 * the trip of a caravan along it,
 * and a trader's steady routes. The Judge opens it over the world's markets; a
 * player's is their own trader's, and shows what that trader knows.
 */
import { actorSocket } from "../../lib/actor-socket.mjs";
import { SCALE_TEMPLATE } from "../../lib/scale.mjs";
import { BUCKET_TEMPLATE } from "../../lib/bucket.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { bindSockets, socketView } from "../../lib/document-socket.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { RulesMixin } from "../../lib/rules/rules-mixin.mjs";
import { sceneOf } from "../../lib/scene-art.mjs";
import { rollAction } from "../../lib/throw-dialog.mjs";
import { TabGroupsMixin } from "../../lib/tab-groups.mjs";
import { actorOfUuid, makeLoc, numOrNull } from "../../lib/util.mjs";
import { WatchMixin } from "../../lib/watch-mixin.mjs";
import { LANG, MODULE_ID, ROUTE_TYPE } from "../constants.mjs";
import { writeDemand } from "../engine/demand.mjs";
import { goodsFor, merchandiseCatalog } from "../engine/merchandise.mjs";
import { refusalText } from "../engine/refusal.mjs";
import { steadyRoutes, strandedRoutes } from "../engine/route-map.mjs";
import { setLoad } from "../engine/route-traffic.mjs";
import { mayRoute, setRouteLimit } from "../engine/steady-routes.mjs";
import { addFound, addTradeRoute, splitRoute } from "../engine/new-route.mjs";
import { changeTradeRoute, removeTradeRoute, setShift, tradeRoutes } from "../engine/trade-routes.mjs";
import { formationSets } from "../../formation/rules.mjs";
import { marketSets } from "../rules.mjs";
import { goodSocket, goodView, marketSocket, marketView } from "./route-sockets.mjs";
import { canSearch, foundPage, searchMap, wanted } from "./found-routes.mjs";
import { allPage, demandPage, goodLine, marketAt, marketsFor, newPage, ROUTES_FOLDER, routesMap, steadyPage, trafficPage, waysFor } from "./routes-view.mjs";
import { isShut, passAction } from "../../lib/greyed.mjs";
import { cargoSocket, caravanSocket, findCargo, moverSocket, openGate, placeByHand, setOut, setStage, settle, swapEnds, takeOut, traderSocket, tripWriters, walkOn } from "./trip-acts.mjs";
import { TRIP_PAGE, tripLayer, tripOn, tripPage } from "./trip-pages.mjs";
import { vehicleSocket, wayPage, wayWriters } from "./way-page.mjs";

/**
 * @typedef {import("./routes-view.mjs").Draft} Draft
 * @typedef {import("./routes-view.mjs").SteadyDraft} SteadyDraft
 * @typedef {import("./routes-view.mjs").Trader} Trader
 * @typedef {foundry.applications.api.ApplicationV2.RenderOptions} RenderOptions
 * @typedef {(this: RoutesWindow, event: Event, target: HTMLElement) => unknown} Press
 */

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const ROUTES_PREFIX = `${LANG}.routes`;
const loc = makeLoc(ROUTES_PREFIX);
const PAGE = Object.freeze({ all: "all", fresh: "new", demand: "demand", way: "way", traffic: "traffic", ...TRIP_PAGE, steady: "steady" });
/** @type {readonly string[]} */
const OF_TRIP = Object.freeze(Object.values(TRIP_PAGE));
/** @type {readonly string[]} The pages of one market route, its trip's among them, and those the Judge alone has. */
const OF_ROUTE = Object.freeze([PAGE.demand, PAGE.way, PAGE.traffic, ...OF_TRIP]);
const JUDGES = Object.freeze([PAGE.fresh, PAGE.traffic]);
/** @type {Readonly<Record<string, string>>} The icon of each page. */
const PAGE_ICONS = Object.freeze({ [PAGE.all]: "fa-list", [PAGE.fresh]: "fa-plus", [PAGE.demand]: "fa-scale-balanced", [PAGE.way]: "fa-mountain-sun", [PAGE.traffic]: "fa-wagon-covered", [PAGE.steady]: "fa-route", [PAGE.caravan]: "fa-cart-flatbed", [PAGE.load]: "fa-boxes-stacked", [PAGE.journey]: "fa-map-location-dot", [PAGE.log]: "fa-book" });
const MAP = `${ROUTES_FOLDER}/map.hbs`;
const MARK = `${ROUTES_FOLDER}/mark.hbs`;
const HEAD = `${ROUTES_FOLDER}/head.hbs`;
const TRIP_HEAD = `${ROUTES_FOLDER}/trip-head.hbs`;
const TRIP_FIGURE = `${ROUTES_FOLDER}/trip-figure.hbs`;
const PICK = `${ROUTES_FOLDER}/pick.hbs`;
const part = (/** @type {string} */ page) => ({ template: `${ROUTES_FOLDER}/${page}.hbs`, templates: [PICK, BUCKET_TEMPLATE, MAP, MARK, HEAD, TRIP_HEAD, TRIP_FIGURE, SCALE_TEMPLATE], scrollable: [".acks-extras-routes__list"] });

/** @type {(key: string) => ReturnType<typeof strandedRoutes>[number] | undefined} a steady route by its key, whether or not both its markets are there */
const heldRoute = (key) => [...steadyRoutes(), ...strandedRoutes()].find((route) => route.key === key);

/** @type {() => Draft} */
const freshDraft = () => ({ from: "", to: "", pick: "", water: false, miles: null, counted: null });
/** @type {(trader?: string) => SteadyDraft} */
const freshSteady = (trader = "") => ({ key: "", trader, markets: ["", ""], goods: ["", ""], impact: null, priceSteps: null });

/** The window. */
export class RoutesWindow extends TabGroupsMixin(/** @type {import("../../lib/frame.mjs").SheetBase} */ (/** @type {unknown} */ (WatchMixin(RulesMixin(HandlebarsApplicationMixin(ApplicationV2)))))) {
  static RULE_SETS = /** @type {import("../../lib/rules/rule-set.mjs").RuleSet[]} */ (/** @type {unknown} */ ([marketSets["catalogue"], marketSets["generator"], marketSets["rangeOfTrade"], marketSets["trade"], marketSets["way"], formationSets["party"]]));

  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-holder", "acks-extras-scroll", "acks-extras-routes", "acks-extras-win--wide", "acks-extras-win--tall", "acks-extras-least--wide"],
    window: { icon: "fa-solid fa-route", title: `${ROUTES_PREFIX}.title`, resizable: true },
    actions: /** @type {never} */ (/** @type {Record<string, Press | object>} */ ({
      pickRoute: RoutesWindow.#pick, pickWay: passAction(RoutesWindow.#pickWay), setWater: RoutesWindow.#setWater, ok: rollAction(RoutesWindow.#make, (target) => target.closest("[data-tab]") !== null && OF_TRIP.includes(/** @type {HTMLElement | null} */ (target.closest("[data-tab]"))?.dataset["tab"] ?? "")),
      dropRoute: RoutesWindow.#drop, keepRoute: RoutesWindow.#keep, splitRoute: RoutesWindow.#split, countRoute: RoutesWindow.#count, listRoutes: RoutesWindow.#list, findRoutes: RoutesWindow.#search, wantRoute: RoutesWindow.#want, readAt: RoutesWindow.#readAt, turnGoods: RoutesWindow.#turn, ownMiles: RoutesWindow.#ownMiles,
      ownFigure: RoutesWindow.#ownFigure, dropSteady: RoutesWindow.#dropSteady, newSteady: RoutesWindow.#newSteady, openUuid: RoutesWindow.#openUuid,
      pickCaravan: RoutesWindow.#pickCaravan, setStage: RoutesWindow.#stage, swapEnds: rollAction(RoutesWindow.#swap), takeOut: RoutesWindow.#takeOut, findCargo: RoutesWindow.#findCargo,
      moveCaravan: RoutesWindow.#moveCaravan, caravanDay: rollAction(RoutesWindow.#walk), settleTrip: rollAction(RoutesWindow.#settle), openGate: RoutesWindow.#openGate,
    })),
  };

  static PARTS = {
    head: { template: `modules/${MODULE_ID}/templates/lib/window-head.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    ...Object.fromEntries(Object.values(PAGE).map((page) => [page, part(page)])),
  };

  static TABS = { primary: { tabs: Object.values(PAGE).map((id) => ({ id, icon: `fa-solid ${PAGE_ICONS[id]}` })), initial: PAGE.all, labelPrefix: `${ROUTES_PREFIX}.tab` } };

  /** @override */
  static TAB_GROUPS = [
    { id: "routes", icon: "fa-route", label: `${ROUTES_PREFIX}.group.routes`, tabs: [PAGE.all, PAGE.fresh] },
    { id: "route", icon: "fa-road", label: `${ROUTES_PREFIX}.group.route`, tabs: [PAGE.demand, PAGE.way, PAGE.traffic] },
    { id: "trip", icon: "fa-cart-flatbed", label: `${ROUTES_PREFIX}.group.trip`, tabs: OF_TRIP },
    { id: "trader", icon: "fa-user-tag", label: `${ROUTES_PREFIX}.group.trader`, tabs: [PAGE.steady] },
  ];

  /** @override */
  static TAB_PAGES = true;

  /** @type {Trader | null} the player's trader, null in the Judge's window */
  #trader;
  /** @type {string} the route picked, a market route's id or a steady route's uuid */
  #picked = "";
  #draft = freshDraft();
  #steady = freshSteady();
  /** @type {{at: string, first: number}} the market read on the Demand page, and the first good listed */
  #demand = { at: "", first: 0 };

  /** @type {boolean | null} whether All routes lists those that pass other markets, or null for the list the picked one is on */
  #passing = null;

  /** @type {import("./found-routes.mjs").Search | null} the stretches with no route that All routes lists, while a search is open */
  #found = null;
  /** @type {string} the party whose trip is open, "" for the route's first */
  #caravan = "";
  /** @type {string} the ship or wagon tried on the Way page */
  #vehicle = "";
  /** @type {Record<string, number>} the rest of each fee as typed over, until it is settled */
  #rests = {};

  /** @param {Trader | null} trader */
  constructor(trader) {
    super({ id: idOf(trader) });
    this.#trader = trader;
    this.#steady = freshSteady(trader?.uuid);
  }

  /** @returns {import("./routes-view.mjs").Seat} */
  get #seat() {
    return { trader: this.#trader, judge: game.user.isGM && !this.#trader };
  }

  /** The market route picked, or null. */
  get #route() {
    return tradeRoutes().find(({ id }) => id === this.#picked) ?? null;
  }

  /** The trip open on the picked route, or null. */
  get #trip() {
    const route = this.#route;
    return route && tripOn(this.#seat, route, this.#caravan);
  }

  /** Whether a page has nothing to show yet: a route's before one is picked, a trip's later pages before it has a caravan. */
  #isShut(/** @type {string} */ page) {
    if (!OF_ROUTE.includes(page)) return false;
    return !this.#route || (OF_TRIP.includes(page) && page !== PAGE.caravan && !this.#trip);
  }

  /**
   * Go to a page, with what it is about already picked.
   * @param {{page?: string, route?: string, from?: string, to?: string, trader?: string}} o
   */
  show({ page = PAGE.all, route = "", from = "", to = "", trader = "" }) {
    if (route) this.#choose(route);
    if (from) this.#draft = { ...freshDraft(), from, to };
    if (trader && !this.#steady.key) this.#steady = freshSteady(trader);
    this.tabGroups["primary"] = this.#isShut(page) ? PAGE.all : page;
    return this.render({ force: true });
  }

  _watchList() {
    return /** @type {import("../../lib/watch-mixin.mjs").WatchEntry[]} */ (["updateActor", "createActor", "deleteActor", "createItem", "updateItem", "deleteItem", "updateScene", "createToken", "updateToken", "deleteToken", "createWall", "updateWall", "deleteWall", "createSetting", "updateSetting"].map((hook) => [hook, null]));
  }

  /**
   * @override
   * @param {string} tab
   * @param {string} group
   * @param {object} [options]
   */
  changeTab(tab, group, options) {
    if (group === "primary" && this.#isShut(tab)) return;
    super.changeTab(tab, group, options);
    // A page and its map are drawn once it is the open one.
    if (group === "primary") void this.render({ parts: [tab] });
  }

  /**
   * @override
   * @param {foundry.applications.api.HandlebarsApplicationMixin.RenderOptions} options
   */
  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    if (!this.#seat.judge) for (const page of JUDGES) Reflect.deleteProperty(parts, page);
    return parts;
  }

  /**
   * @override
   * @param {string} group
   */
  _prepareTabs(group) {
    const tabs = super._prepareTabs(group);
    if (!this.#seat.judge) for (const page of JUDGES) Reflect.deleteProperty(tabs, page);
    return tabs;
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    if (this.#isShut(this.tabGroups["primary"] ?? "")) this.tabGroups["primary"] = this.#route ? PAGE.caravan : PAGE.all;
    const { name, img } = this.#trader ?? { name: "", img: "" };
    return Object.assign(context, { tabs: this._prepareTabs("primary"), headed: { name: name ? loc("titleOf", { name }) : loc("title"), img, icon: "fa-solid fa-route" }, judge: this.#seat.judge });
  }

  /**
   * @param {string} partId
   * @param {import("../../lib/rules/rules-mixin.mjs").RulesContext} context
   */
  async _prepareRulesPart(partId, context) {
    const tab = /** @type {{tabs: Record<string, object>}} */ (/** @type {unknown} */ (context)).tabs[partId];
    if (partId === "head" || partId === "tabs") return context;
    const open = this.tabGroups["primary"] === partId;
    return Object.assign(context, { tab, open }, open && await this.#page(partId));
  }

  /** @type {(page: string) => Promise<object>} what the open page draws */
  async #page(page) {
    const [seat, route] = [this.#seat, this.#route];
    if (page === PAGE.fresh) return { ...await newPage(this.#draft), sockets: this.#ends(this.#draft.from, this.#draft.to) };
    if (page === PAGE.steady) return this.#steadyContext();
    if (route && OF_TRIP.includes(page)) {
      const trip = this.#trip;
      return { map: routesMap(seat, this.#picked, tripLayer(route, trip)), ...tripPage(page, { seat, route, trip, rests: this.#rests }) };
    }
    const map = routesMap(seat, this.#picked);
    if (page === PAGE.all && this.#found) return { map, ...foundPage(this.#found) };
    if (page === PAGE.demand && route) return { map, ...demandPage(route, seat, this.#demand) };
    if (page === PAGE.way && route) return { map, ...wayPage(route, seat, { vehicle: this.#vehicle || (this.#trip?.journey.deepest?.ship.uuid ?? ""), map }) };
    if (page === PAGE.traffic && route) return { map, ...trafficPage(route) };
    return { map, scene: map ? "" : await sceneOf("market"), ...allPage(seat, this.#picked, this.#passing), canSearch: seat.judge && canSearch() };
  }

  /** The two market sockets of a page that makes a route. */
  #ends(/** @type {string} */ from, /** @type {string} */ to) {
    return [["from", from], ["to", to]].map(([key = "", uuid = ""]) => marketView({ key, legend: loc(`${key}End`), uuid }));
  }

  /** The Steady route page, with its sockets. */
  #steadyContext() {
    const { trader, markets, goods } = this.#steady;
    const page = steadyPage(this.#seat, this.#steady);
    const goodAt = (/** @type {number} */ at) => goodView({
      key: `good-${at}`, legend: marketAt(markets[at] ?? "")?.name ?? loc(`market${at + 1}`), good: goods[at] ?? "", caption: goodLine(markets[at] ?? "", goods[at] ?? "", markets, this.#seat.judge),
    });
    return {
      ...page, goods: [goodAt(0), goodAt(1)], sockets: this.#ends(markets[0], markets[1]),
      who: socketView({ key: "trader", legend: loc("trader"), uuid: trader, caption: page.traderLine, hint: loc("dropTrader"), listed: true, removable: !this.#trader && !this.#steady.key }),
    };
  }

  /**
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {RenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, /** @type {never} */ (options));
    if (partId === "tabs") {
      for (const tab of /** @type {NodeListOf<HTMLElement>} */ (element.querySelectorAll("[data-tab]"))) if (this.#isShut(tab.dataset["tab"] ?? "")) tab.setAttribute("aria-disabled", "true");
      return;
    }
    if (partId === PAGE.fresh) {
      bindSockets(element, this.#marketSockets(({ from = this.#draft.from, to = this.#draft.to }) => {
        this.#draft = { ...freshDraft(), water: this.#draft.water, from, to };
      }));
    }
    if (partId === PAGE.steady) this.#bindSteady(element);
    if (OF_TRIP.includes(partId)) this.#bindTrip(element);
    if (partId === PAGE.way && this.#route) {
      bindSockets(element, { vehicle: vehicleSocket(this.#route, (uuid) => {
        this.#vehicle = uuid;
        return this.#redraw();
      }) });
    }
    for (const field of /** @type {NodeListOf<HTMLInputElement>} */ (element.querySelectorAll("[data-figure]"))) {
      const store = () => {
        void this.#figure(field.dataset["figure"] ?? "", numOrNull(field.value), field.dataset["key"] ?? "", field.value);
      };
      field.addEventListener("change", store);
      // A worked figure typed again as it stands is no change to the field: Enter keeps it.
      field.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || field.dataset["keeps"] === undefined || field.value === "" || field.value !== field.defaultValue) return;
        event.preventDefault();
        store();
      });
    }
  }

  /** The two market sockets, told to `lay` what was dropped or emptied. */
  #marketSockets(/** @type {(ends: {from?: string, to?: string}) => void} */ lay) {
    const known = () => marketsFor(this.#seat);
    const socket = (/** @type {"from" | "to"} */ end) => marketSocket(known, { refusal: loc(this.#seat.judge ? "notAMarket" : "notKnown"), write: (uuid) => {
      lay({ [end]: uuid });
      return this.#redraw();
    } });
    return { from: socket("from"), to: socket("to") };
  }

  /** Wire the Steady route page's sockets: the trader, two markets, and a good for each. */
  #bindSteady(/** @type {HTMLElement} */ element) {
    const set = (/** @type {Partial<SteadyDraft>} */ change) => {
      this.#steady = { ...this.#steady, ...change };
    };
    const at = (/** @type {[string, string]} */ [one, two], /** @type {number} */ end, /** @type {string} */ value) => /** @type {[string, string]} */ (end ? [one, value] : [value, two]);
    const offered = () => {
      const trader = actorOfUuid(this.#steady.trader);
      return /** @type {import("./route-sockets.mjs").Good[]} */ (trader && !this.#seat.judge ? goodsFor(/** @type {never} */ (trader)) : merchandiseCatalog());
    };
    const good = (/** @type {number} */ end) => goodSocket(offered, (key) => {
      set({ goods: at(this.#steady.goods, end, key) });
      return this.#redraw();
    });
    bindSockets(element, {
      ...this.#marketSockets(({ from = this.#steady.markets[0], to = this.#steady.markets[1] }) => {
        set({ markets: [from, to] });
      }),
      "trader": actorSocket({ types: ["character"], fits: (actor) => this.#seat.judge ? mayRoute(/** @type {never} */ (actor)) || steadyRoutes().some(({ trader }) => trader.uuid === actor.uuid) : actor.uuid === this.#trader?.uuid, write: (uuid) => {
        set({ trader: uuid });
        return this.#redraw();
      } }),
      "good-0": good(0), "good-1": good(1),
    });
  }

  /** Wire a trip page's sockets: the caravan, who joins it, its goods and its trader. */
  #bindTrip(/** @type {HTMLElement} */ element) {
    const [route, trip] = [this.#route, this.#trip];
    if (!route) return;
    const redraw = () => this.#redraw();
    for (const bar of /** @type {NodeListOf<HTMLElement>} */ (element.querySelectorAll("[data-hold-fill]"))) bar.style.setProperty("--acks-extras-fill", `${bar.dataset["holdFill"]}%`);
    bindSockets(element, {
      caravan: caravanSocket(route.id, trip, (uuid, answer) => {
        this.#say(answer);
        this.#caravan = uuid;
        return this.render();
      }),
      ...(trip && { mover: moverSocket(trip, redraw), cargo: cargoSocket(trip, redraw), carrier: traderSocket(trip, (answer) => this.#tell(answer)) }),
    });
  }

  /** Say what a write refused, and draw the page as it now is. */
  #tell(/** @type {unknown} */ answer) {
    this.#say(answer);
    return this.render();
  }

  /** Draw the open page again. */
  #redraw() {
    return this.render({ parts: [this.tabGroups["primary"] ?? PAGE.all] });
  }

  /**
   * Take a figure typed on a page, null for the worked one again.
   * @param {string} name
   * @param {number | null} value
   * @param {string} key the good, the covenant or the part of a trip it is for
   * @param {string} [raw] what the field holds, where that is no figure
   */
  async #figure(name, value, key, raw = "") {
    const route = this.#route;
    const trip = this.#trip;
    const subject = marketAt(this.element.querySelector("[data-subject]")?.getAttribute("data-subject") ?? "");
    /** @type {Record<string, () => unknown>} */
    const writes = {
      ...(trip && tripWriters(trip, { raw, key })),
      ...(route && wayWriters(route, { value, raw, key })),
      rest: () => {
        const { [key]: _was, ...others } = this.#rests;
        this.#rests = value === null ? others : { ...others, [key]: Math.max(0, value) };
      },
      draftMiles: () => {
        this.#draft = { ...this.#draft, pick: waysFor(this.#draft).picked?.key ?? "", miles: value !== null && value > 0 ? value : null };
      },
      miles: () => route && value !== null && value > 0 && changeTradeRoute(route.id, { miles: value, typed: true }),
      own: () => subject && writeDemand(/** @type {never} */ (subject), { layer: "base", category: key, modifier: value }),
      shift: () => route && subject && setShift(subject, { routeId: route.id, category: key, byHand: value === null ? null : Math.trunc(value) }),
      load: () => route && setLoad(route, key, value === null ? null : Math.max(0, value)),
      impact: () => {
        this.#steady = { ...this.#steady, impact: value === null ? null : Math.trunc(value) };
      },
      priceSteps: () => {
        this.#steady = { ...this.#steady, priceSteps: value === null ? null : Math.trunc(value) };
      },
      limit: () => {
        const trader = actorOfUuid(this.#steady.trader);
        return trader && setRouteLimit(/** @type {never} */ (trader), value === null ? null : Math.max(0, Math.trunc(value)));
      },
    };
    this.#say(await writes[name]?.());
    await this.#redraw();
  }

  /** Tell the seat what a write refused. */
  #say(/** @type {unknown} */ answer) {
    const { error } = /** @type {{error?: string}} */ (answer ?? {});
    if (error) notifyGuidance("warn", refusalText(error, /** @type {object} */ (answer)));
    return !error;
  }

  /** Pick a route: a steady one is laid on its own page's sockets. */
  #choose(/** @type {string} */ key) {
    this.#picked = key;
    this.#caravan = "";
    this.#vehicle = "";
    this.#rests = {};
    this.#passing = null;
    this.#found = null;
    this.#demand = { at: "", first: 0 };
    const steady = heldRoute(key);
    if (!steady) return;
    const { markets, goods, impact, priceSteps } = steady.item.system;
    this.#steady = { key, trader: steady.trader.uuid, markets: [markets[0] ?? "", markets[1] ?? ""], goods: [goods[0] ?? "", goods[1] ?? ""], impact, priceSteps };
  }

  /** @type {Press} */
  static #pick(_event, target) {
    const { key = "" } = target.dataset;
    if (this.tabGroups["primary"] === PAGE.fresh && waysFor(this.#draft).choices.some((choice) => choice.key === key)) return RoutesWindow.#pickWay.call(this, _event, target);
    this.#choose(key);
    this.tabGroups["primary"] = this.#route ? PAGE.demand : PAGE.steady;
    return this.render();
  }

  /** @type {Press} */
  static #pickWay(_event, target) {
    this.#draft = { ...this.#draft, pick: target.dataset["key"] ?? "", miles: null };
    return this.#redraw();
  }

  /** @type {Press} */
  static #setWater(_event, target) {
    this.#draft = { ...this.#draft, water: target.dataset["water"] === "1" };
    return this.#redraw();
  }

  /** @type {Press} */
  static #ownMiles() {
    this.#draft = { ...this.#draft, miles: null };
    return this.#redraw();
  }

  /** @type {Press} The open page's main button. */
  static async #make(event, target) {
    const trip = this.#trip;
    if (trip && OF_TRIP.includes(this.tabGroups["primary"] ?? "")) {
      if (isShut(event, target)) return undefined;
      this.tabGroups["primary"] = PAGE.journey;
      return this.#tell(await setOut(trip, event));
    }
    if (this.tabGroups["primary"] === PAGE.steady) return this.#setSteady();
    return this.tabGroups["primary"] === PAGE.all ? this.#addFound() : this.#add();
  }

  /** Make the routes left checked in a search. */
  async #addFound() {
    const search = this.#found;
    if (!search || !this.#say(await addFound(wanted(search)))) return;
    this.#found = null;
    await this.render();
  }

  /** Make every route of the picked way that is not there yet, or once more where all of them are. */
  async #add() {
    const { picked } = waysFor(this.#draft);
    if (!picked) return;
    const fresh = picked.parts.filter((one) => !one.held);
    let made = "";
    const parts = fresh.length ? fresh : picked.parts;
    // The button already said what they lie on. Of several the whole way is what is asked for, so the range decides on each.
    for (const { ends: [owner, other], miles, far } of parts) {
      const answer = await addTradeRoute(owner, { marketUuid: other.uuid, miles, water: picked.water, typed: this.#draft.miles !== null || !picked.drawn, kept: far && parts.length === 1, counted: this.#draft.counted, passes: true });
      if (!this.#say(answer)) return;
      made ||= answer.id ?? "";
    }
    this.#draft = freshDraft();
    this.#choose(made);
    this.tabGroups["primary"] = PAGE.demand;
    await this.render();
  }

  /** @type {Press} */
  static async #drop() {
    const route = this.#route;
    if (!route || !await confirmDelete({ name: loc("between", { from: route.owner.name, to: route.other?.name ?? "" }) })) return undefined;
    this.#say(await removeTradeRoute(route.id));
    this.#picked = "";
    return this.render();
  }

  /** @type {Press} Keep a route that is out of range, or let the range decide again. */
  static async #keep() {
    const route = this.#route;
    if (route) this.#say(await changeTradeRoute(route.id, { kept: !route.kept }));
    return this.#redraw();
  }

  /** @type {Press} Part a route that passes other markets into the routes between them. */
  static async #split() {
    const route = this.#route;
    if (route) this.#say(await splitRoute(route.id));
    return this.#redraw();
  }

  /** @type {Press} Say whether the markets' printed figures hold a route already, the one being made or the one picked. */
  static async #count(_event, target) {
    const counted = /** @type {HTMLInputElement} */ (target).checked;
    if (this.tabGroups["primary"] === PAGE.fresh) this.#draft = { ...this.#draft, counted };
    else if (this.#route) this.#say(await changeTradeRoute(this.#route.id, { counted }));
    return this.#redraw();
  }

  /** @type {Press} List the stretches of the map that have no route, or go back to the routes there are. */
  static #search(_event, target) {
    this.#found = target.dataset["shut"] ? null : searchMap();
    return this.#redraw();
  }

  /** @type {Press} */
  static #want(_event, target) {
    const { off, legs } = this.#found ?? { off: new Set(), legs: [] };
    const { key } = target.dataset;
    const { checked } = /** @type {HTMLInputElement} */ (target);
    for (const leg of legs.filter((one) => !key || one.key === key)) {
      if (checked) off.delete(leg.key);
      else off.add(leg.key);
    }
    return this.#redraw();
  }

  /** @type {Press} Which list All routes shows. */
  static #list(_event, target) {
    this.#passing = target.dataset["key"] === "through";
    return this.#redraw();
  }

  /** @type {Press} */
  static #readAt(_event, target) {
    this.#demand = { ...this.#demand, at: target.dataset["uuid"] ?? "" };
    return this.#redraw();
  }

  /** @type {Press} */
  static #turn(_event, target) {
    this.#demand = { ...this.#demand, first: Number(target.dataset["first"]) };
    return this.#redraw();
  }

  /** @type {Press} Put a worked figure back in place of a typed one. */
  static #ownFigure(_event, target) {
    return this.#figure(target.dataset["name"] ?? "", null, target.dataset["key"] ?? "");
  }

  /** Write the steady route on the page to its trader. */
  async #setSteady() {
    const { key, trader, markets, goods, impact, priceSteps } = this.#steady;
    const [actor, ends] = [actorOfUuid(trader), markets.map(marketAt)];
    if (!actor || !steadyPage(this.#seat, this.#steady).can) return;
    const system = { markets, goods, impact, priceSteps };
    const held = heldRoute(key);
    const name = loc("between", { from: ends[0]?.name ?? "", to: ends[1]?.name ?? "" });
    if (held) await /** @type {{update: (changes: object) => Promise<unknown>}} */ (/** @type {unknown} */ (held.item)).update({ system });
    const [made] = held ? [] : await /** @type {{createEmbeddedDocuments: (kind: string, data: object[]) => Promise<{id: string}[]>}} */ (/** @type {unknown} */ (actor)).createEmbeddedDocuments("Item", [{ name, type: ROUTE_TYPE, system }]);
    this.#choose(made ? `${trader}.Item.${made.id}` : key);
    await this.render();
  }

  /** @type {Press} */
  static async #dropSteady() {
    const held = heldRoute(this.#steady.key);
    if (!held || !await confirmDelete({ name: held.item.name })) return undefined;
    await /** @type {{delete: () => Promise<unknown>}} */ (/** @type {unknown} */ (held.item)).delete();
    this.#clearSteady();
    return this.#redraw();
  }

  /** Empty the Steady route page for another route of the same trader. */
  #clearSteady() {
    this.#picked = "";
    this.#steady = freshSteady(this.#steady.trader);
  }

  /** @type {Press} */
  static #newSteady() {
    this.#clearSteady();
    return this.#redraw();
  }

  /** @type {Press} Open another caravan of the route. */
  static #pickCaravan(_event, target) {
    this.#caravan = target.dataset["uuid"] ?? "";
    this.#rests = {};
    return this.render();
  }

  /** @type {Press} */
  static async #stage(_event, target) {
    const trip = this.#trip;
    return trip && this.#tell(await setStage(trip, target.dataset["step"] ?? ""));
  }

  /** @type {Press} */
  static async #swap(event, target) {
    const trip = this.#trip;
    return trip && !isShut(event, target) ? this.#tell(await swapEnds(trip)) : undefined;
  }

  /** @type {Press} */
  static async #takeOut(_event, target) {
    const trip = this.#trip;
    if (trip) await takeOut(trip, target.dataset["uuid"] ?? "");
    return this.render();
  }

  /** @type {Press} */
  static #findCargo() {
    const trip = this.#trip;
    return trip && findCargo(trip);
  }

  /** @type {Press} */
  static async #moveCaravan() {
    const trip = this.#trip;
    return trip && this.#tell(await placeByHand(trip));
  }

  /** @type {Press} Walk the caravan's next day; a right click opens its board. */
  static async #walk(event, target) {
    const trip = this.#trip;
    return trip && !isShut(event, target) ? this.#tell(await walkOn(trip, event)) : undefined;
  }

  /** @type {Press} */
  static async #settle(event, target) {
    const trip = this.#trip;
    if (!trip || isShut(event, target)) return undefined;
    const answer = await settle(trip, this.#rests, event);
    if (!answer.error) this.#rests = {};
    return this.#tell(answer);
  }

  /** @type {Press} The last market's own Ventures tab, where its gate is paid. */
  static #openGate() {
    const trip = this.#trip;
    return trip && openGate(trip);
  }

  /** @type {Press} */
  static #openUuid(_event, target) {
    return /** @type {{sheet?: {render: (options: object) => unknown} | null} | null} */ (/** @type {unknown} */ (actorOfUuid(target.dataset["uuid"] ?? "")))?.sheet?.render({ force: true });
  }
}

/** @type {(trader: {uuid: string} | null) => string} */
const idOf = (trader) => `acks-extras-routes${trader ? `-${trader.uuid.replaceAll(/[^\w-]/gu, "-")}` : ""}`;

/**
 * Open the trade routes window: the Judge's over the world, or a trader's own.
 * @param {{actor?: object | null, page?: string, route?: string, from?: string, to?: string}} [o] `actor` is the trader a player opens it for, or the one the Judge starts a steady route with
 */
export function openTradeRoutes({ actor = null, ...at } = {}) {
  const trader = /** @type {Trader | null} */ (actor);
  if (!game.user.isGM && !trader) return null;
  const own = game.user.isGM ? null : trader;
  const held = /** @type {RoutesWindow | undefined} */ (/** @type {unknown} */ (foundry.applications.instances.get(idOf(own))));
  return (held ?? new RoutesWindow(own)).show({ ...at, trader: trader?.uuid ?? "" });
}
