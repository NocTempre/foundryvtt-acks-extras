// @ts-check
/**
 * The sheet of a steady trade route (RR p. 41): the market at each end and
 * the goods it carries, each a picker with a blank one after the last good. A player's pickers offer the markets
 * their character has been in; the Judge's offer every market.
 */
import { MODULE_ID, LANG, ROUTE_TYPE } from "../constants.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { marketSets } from "../rules.mjs";
import { goodsFor, merchandiseCatalog } from "../engine/merchandise.mjs";
import { marketKnownTo } from "../engine/known-market.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;
/** @typedef {new (...args: unknown[]) => {item: Item.Implementation, isEditable: boolean, _prepareContext(options: object): Promise<object>}} SheetClass what the window reads of its base */
const SheetBase = /** @type {SheetClass} */ (/** @type {unknown} */ (HandlebarsApplicationMixin(ItemSheetV2)));
const ROUTE_PREFIX = `${LANG}.route`;
const loc = makeLoc(ROUTE_PREFIX);

/**
 * @typedef {{value: string, label: string, selected: boolean}} Choice
 * @typedef {{key: string, label: string}} Good
 */

/**
 * One picker's choices: blank, those on offer, and what is stored even where it is no longer on offer.
 * @param {Array<{value: string, label: string}>} offered
 * @param {string} chosen
 * @returns {Choice[]}
 */
function choicesOf(offered, chosen) {
  const listed = offered.some(({ value }) => value === chosen) || !chosen ? offered : [...offered, { value: chosen, label: loc("gone") }];
  return [{ value: "", label: loc("pick") }, ...listed].map((choice) => ({ ...choice, selected: choice.value === chosen }));
}

/** The window. */
export default class RouteSheet extends SheetBase {
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-markets-route-sheet", "acks-extras-win--prompt"],
    position: { height: "auto" },
    tag: "form",
    window: { resizable: true },
    form: { submitOnChange: true, closeOnSubmit: false },
  };

  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/markets/route-sheet.hbs` } };

  /**
   * @override
   * @param {object} options
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    await /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["catalogue"]).load();
    const { markets, goods } = /** @type {{markets: string[], goods: string[]}} */ (/** @type {unknown} */ (this.item.system));
    const holder = this.item.parent;
    const places = [...game.actors]
      .filter((actor) => "market" in actor.system && (game.user.isGM || markets.includes(actor.uuid) || marketKnownTo(actor, holder)))
      .map((actor) => ({ value: actor.uuid, label: actor.name }))
      .sort((a, b) => a.label.localeCompare(b.label));
    const offered = /** @type {Good[]} */ (game.user.isGM || !holder ? merchandiseCatalog() : goodsFor(holder)).map(({ key, label }) => ({ value: key, label }));
    Object.assign(context, {
      item: this.item,
      editable: this.isEditable,
      markets: [0, 1].map((index) => ({ index, label: loc("market", { n: index + 1 }), choices: choicesOf(places, markets[index] ?? "") })),
      goods: [...goods.filter(Boolean), ""].map((good, index) => ({ index, label: loc("good", { n: index + 1 }), choices: choicesOf(offered, good) })),
    });
    return context;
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
