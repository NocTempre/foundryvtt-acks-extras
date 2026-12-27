// @ts-check
/**
 * The sheet of a steady trade route (RR p. 41): a socket for the market at
 * each end, one for the good dealt in there, and what the route adds, blank
 * for the book's. A player's lists offer the markets their character has been
 * in; the Judge's offer every market, and only the Judge
 * types what it adds.
 */
import { MODULE_ID, LANG, ROUTE_TYPE } from "../constants.mjs";
import { BUCKET_TEMPLATE } from "../../lib/bucket.mjs";
import { bindSockets } from "../../lib/document-socket.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { marketSets } from "../rules.mjs";
import { goodsFor, merchandiseCatalog } from "../engine/merchandise.mjs";
import { goodSocket, goodView, marketSocket, marketView } from "./route-sockets.mjs";
import { marketsFor } from "./routes-view.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;
/** @typedef {new (...args: unknown[]) => {item: Item.Implementation, isEditable: boolean, element: HTMLElement, _prepareContext(options: object): Promise<object>, _onRender(context: object, options: object): Promise<void>}} SheetClass what the window reads of its base */
const SheetBase = /** @type {SheetClass} */ (/** @type {unknown} */ (HandlebarsApplicationMixin(ItemSheetV2)));
const ROUTES_PREFIX = `${LANG}.routes`;
const loc = makeLoc(ROUTES_PREFIX);

/** The two ends, in the order the route holds them. */
const ENDS = Object.freeze([0, 1]);

/** The window. */
export default class RouteSheet extends SheetBase {
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-markets-route-sheet", "acks-extras-win--prompt", "acks-extras-least--page"],
    position: { height: "auto" },
    tag: "form",
    window: { resizable: true },
    form: { submitOnChange: true, closeOnSubmit: false },
  };

  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/markets/route-sheet.hbs`, templates: [BUCKET_TEMPLATE] } };

  /**
   * @override
   * @param {object} options
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    await /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["catalogue"]).load();
    const { markets, goods } = this.#held;
    Object.assign(context, {
      item: this.item, figures: this.isEditable && game.user.isGM, system: this.item.system,
      sockets: ENDS.flatMap((at) => [
        marketView({ key: `market-${at}`, legend: loc(`market${at + 1}`), uuid: markets[at] ?? "", editable: this.isEditable }),
        goodView({ key: `good-${at}`, legend: loc("goodHere"), good: goods[at] ?? "", editable: this.isEditable }),
      ]),
    });
    return context;
  }

  /** @returns {{markets: string[], goods: string[]}} */
  get #held() {
    return /** @type {{markets: string[], goods: string[]}} */ (/** @type {unknown} */ (this.item.system));
  }

  /**
   * @override
   * @param {object} context
   * @param {object} options
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    if (!this.isEditable) return;
    const holder = this.item.parent;
    const seat = { trader: /** @type {import("./routes-view.mjs").Trader | null} */ (/** @type {unknown} */ (holder)), judge: game.user.isGM };
    const offered = () => /** @type {import("./route-sockets.mjs").Good[]} */ (seat.judge || !holder ? merchandiseCatalog() : goodsFor(holder));
    const write = (/** @type {"markets" | "goods"} */ field, /** @type {number} */ at) => (/** @type {string} */ value) => this.item.update(/** @type {never} */ ({ [`system.${field}`]: ENDS.map((end) => (end === at ? value : this.#held[field][end] ?? "")) }));
    bindSockets(this.element, Object.fromEntries(ENDS.flatMap((at) => [
      [`market-${at}`, marketSocket(() => marketsFor(seat), { refusal: loc(seat.judge ? "notAMarket" : "notKnown"), write: write("markets", at) })],
      [`good-${at}`, goodSocket(offered, write("goods", at))],
    ])));
  }
}

/** Register the sheet as the default for the trade route sub-type. */
export function registerRouteSheet() {
  foundry.documents.collections.Items.registerSheet(MODULE_ID, /** @type {foundry.applications.sheets.ItemSheetV2.AnyConstructor} */ (/** @type {unknown} */ (RouteSheet)), {
    types: /** @type {foundry.abstract.Document.ModuleSubType[]} */ (/** @type {unknown} */ ([ROUTE_TYPE])),
    makeDefault: true,
    label: `${LANG}.route.sheet`,
  });
}
