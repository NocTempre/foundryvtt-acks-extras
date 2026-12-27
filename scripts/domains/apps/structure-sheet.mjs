// @ts-check
/* global foundry */
import { MODULE_ID } from "../constants.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;
/** @typedef {typeof foundry.applications.sheets.ItemSheetV2} SheetClass */
const SheetBase = /** @type {SheetClass} */ (/** @type {unknown} */ (HandlebarsApplicationMixin(ItemSheetV2)));

/** Sheet for a structure of a stronghold: its name, its picture and its figures. */
export default class StructureSheet extends SheetBase {
  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-hazard-sheet", "acks-extras-win--prompt", "acks-extras-least--page"],
    position: { height: /** @type {const} */ ("auto") },
    tag: "form",
    form: { submitOnChange: true, closeOnSubmit: false },
  };

  /** @type {Record<string, foundry.applications.api.HandlebarsApplicationMixin.HandlebarsTemplatePart>} */
  static PARTS = { form: { template: `modules/${MODULE_ID}/templates/domains/structure-item.hbs` } };

  /**
   * @override
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const { item, isEditable: editable } = this;
    return Object.assign(context, { item, system: item.system, editable });
  }
}
