/* global foundry, game */
import { MODULE_ID } from "./constants.mjs";
import { VARIATION_KIND } from "./variations.mjs";
import { BASE_TYPE } from "./base-types.mjs";
import { seesSecrets } from "../lib/secrets.mjs";
import { keyboardTabs } from "../lib/tab-keys.mjs";

/** The sheet's pages, in tab order. */
const PAGES = [
  { id: "what", icon: "fa-solid fa-tag" },
  { id: "changes", icon: "fa-solid fa-scale-balanced" },
  { id: "description", icon: "fa-solid fa-book" },
];

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

/**
 * Sheet for a variation Item: the hand-editing half of the document, for a
 * variation a Judge invents rather than imports.
 *
 * The sub-type needs a sheet of its own: the system renders an item's details
 * from a partial named after the document type, and with no sheet the fallback
 * looks for `details-acks-extras.variation.hbs` and the application fails to
 * render.
 */
export default class VariationSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-variation-sheet", "acks-extras-win--board", "acks-extras-least--page"],
    position: { height: "auto" },
    tag: "form",
    form: { submitOnChange: true, closeOnSubmit: false },
  };

  /** The picture and name, the tab row, and one part to a page. */
  static PARTS = {
    header: { template: `modules/${MODULE_ID}/templates/lib/window-head.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    ...Object.fromEntries(PAGES.map(({ id }) => [id, { template: `modules/${MODULE_ID}/templates/equipment/variation/${id}.hbs`, scrollable: [""] }])),
  };

  static TABS = { primary: { tabs: PAGES, initial: "what", labelPrefix: "ACKS-EQUIPMENT.variations.tab" } };

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    context.tabs = this._prepareTabs("primary");
    context.system = this.item.system;
    context.editable = this.isEditable;
    // DocumentSheetV2 supplies document/model/source/fields; the description
    // editor needs the item's uuid, so hand the item over by name.
    context.item = this.item;

    // Core 14 serves TextEditor from foundry.applications.ux; the bare global is deprecated.
    context.descriptionHTML = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
      this.item.system.description ?? "",
      { relativeTo: this.item, secrets: seesSecrets() },
    );

    const label = (key) => game.i18n.localize(`ACKS-EQUIPMENT.variations.${key}`);
    context.kindChoices = [
      { value: "", label: label("kindUnset") },
      ...Object.values(VARIATION_KIND).map((value) => ({ value, label: label(`kind.${value}`) })),
    ];
    context.affixChoices = ["", "prefix", "suffix"].map((value) => ({ value, label: label(`affix.${value || "auto"}`) }));
    // `appliesTo` and `supersedes` are tag chips; a `<string-tags>` element reads
    // its starting tags from a comma-joined `value` attribute and submits an array.
    context.appliesToValue = (this.item.system.appliesTo ?? []).join(",");
    context.supersedesValue = (this.item.system.supersedes ?? []).join(",");
    context.baseTypeHint = Object.values(BASE_TYPE).join(", ");
    return context;
  }

  /**
   * @override
   * @param {never} context
   * @param {never} options
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    keyboardTabs(this.element);
  }
}

/** Register the sheet as the default for the variation sub-type. */
export function registerVariationSheet(type) {
  foundry.documents.collections.Items.registerSheet(MODULE_ID, VariationSheet, {
    types: [type],
    makeDefault: true,
    label: "ACKS-EQUIPMENT.variations.sheet",
  });
}
