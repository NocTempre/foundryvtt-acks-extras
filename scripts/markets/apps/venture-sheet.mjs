// @ts-check
/**
 * The sheet of a trading venture's record: its name, any month of its account,
 * who shares in it, and notes. A character's Trade tab draws the same month.
 */
import { LANG, MODULE_ID, VENTURE_TYPE } from "../constants.mjs";
import { ventureMonth } from "../engine/venture-records.mjs";
import { ensure } from "../../lib/tables.mjs";
import { marketSets } from "../rules.mjs";
import { bindVentureMonth, ventureMonthContext } from "./venture-month.mjs";

/** @typedef {import("../engine/venture-records.mjs").Venture} Venture */

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;
/** @typedef {new (...args: unknown[]) => {item: Venture, isEditable: boolean, element: HTMLElement, render: () => unknown, _prepareContext(options: object): Promise<object>, _onRender(context: object, options: object): Promise<void>}} SheetClass what the window reads of its base */
const SheetBase = /** @type {SheetClass} */ (/** @type {unknown} */ (HandlebarsApplicationMixin(ItemSheetV2)));

/** The window. */
export default class VentureSheet extends SheetBase {
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-markets-venture-sheet", "acks-extras-win--board", "acks-extras-least--page"],
    position: { height: "auto" },
    tag: "form",
    window: { resizable: true },
    form: { submitOnChange: true, closeOnSubmit: false },
  };

  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/markets/venture-sheet.hbs` } };

  /** @type {number | undefined} the month shown */
  _ventureMonth = undefined;

  /**
   * @override
   * @param {object} options
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    await Promise.all([/** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["catalogue"]).load(), ensure("wages")]);
    return Object.assign(context, { item: this.item, editable: this.isEditable, ownSheet: true, ...ventureMonthContext(this.item, this._ventureMonth ?? ventureMonth()) });
  }

  /**
   * @override
   * @param {object} context
   * @param {object} options
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    bindVentureMonth(this, this.item);
  }
}

/** Register the sheet as the default for the venture sub-type. */
export function registerVentureSheet() {
  foundry.documents.collections.Items.registerSheet(MODULE_ID, /** @type {foundry.applications.sheets.ItemSheetV2.AnyConstructor} */ (/** @type {unknown} */ (VentureSheet)), {
    types: /** @type {foundry.abstract.Document.ModuleSubType[]} */ (/** @type {unknown} */ ([VENTURE_TYPE])),
    makeDefault: true,
    label: `${LANG}.venture.sheet`,
  });
}
