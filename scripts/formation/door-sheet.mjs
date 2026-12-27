// @ts-check
/* global foundry, game */
import { MODULE_ID } from "./constants.mjs";
import { BATTER_UNITS } from "./door-types.mjs";
import { seesSecrets } from "../lib/secrets.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;
/** @typedef {typeof foundry.applications.sheets.ItemSheetV2} SheetClass */
const SheetBase = /** @type {SheetClass} */ (/** @type {unknown} */ (HandlebarsApplicationMixin(ItemSheetV2)));

/** Sheet for a door type: its name, picture, figures and the Judge's description. */
export default class DoorSheet extends SheetBase {
  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-hazard-sheet", "acks-extras-win--form", "acks-extras-least--page"],
    position: { height: /** @type {const} */ ("auto") },
    tag: "form",
    form: { submitOnChange: true, closeOnSubmit: false },
  };

  /** @type {Record<string, foundry.applications.api.HandlebarsApplicationMixin.HandlebarsTemplatePart>} */
  static PARTS = { form: { template: `modules/${MODULE_ID}/templates/formation/door-item.hbs` } };

  /**
   * @override
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const { item, isEditable: editable } = this;
    const system = /** @type {{batter: {unit: string}, description?: string}} */ (/** @type {unknown} */ (item.system));
    return Object.assign(context, {
      item, system, editable,
      units: BATTER_UNITS.map((value) => ({ value, label: game.i18n.localize(`ACKS-FORMATION.DOOR.unit.${value}`), selected: value === system.batter.unit })),
      descriptionHTML: await foundry.applications.ux.TextEditor.implementation.enrichHTML(system.description ?? "", { relativeTo: /** @type {never} */ (item), secrets: seesSecrets() }),
    });
  }
}
