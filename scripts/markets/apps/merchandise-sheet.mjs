/* global foundry, game */
import { MODULE_ID, LANG, MERCHANDISE_TYPE } from "../constants.mjs";
import {
  DEMAND_AGE_HEADERS_SETTING,
  DEMAND_AGE_KEYS,
  DEMAND_TERRAIN_KEYS,
  MARKET_CLASS_COUNT,
  MERCHANDISE_TIERS,
} from "../merchandise-keys.mjs";
import { racialFromRows, raceKeyOf } from "../merchandise-form.mjs";
import { makeLoc, unset } from "../../lib/util.mjs";
import { keyboardTabs } from "../../lib/tab-keys.mjs";
import { sourceOf } from "../../lib/source-stamp.mjs";
import { enrichFor } from "../../lib/secrets.mjs";

const MERCHANDISE_PREFIX = `${LANG}.merchandise`;
const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

const TEMPLATES = `modules/${MODULE_ID}/templates/markets/merchandise`;

/** The sheet's pages, in the order of their tabs. */
const PAGES = [
  { id: "details", icon: "fa-solid fa-scroll" },
  { id: "price", icon: "fa-solid fa-coins" },
  { id: "demand", icon: "fa-solid fa-scale-balanced" },
  { id: "peoples", icon: "fa-solid fa-people-group" },
  { id: "random", icon: "fa-solid fa-dice" },
  { id: "names", icon: "fa-solid fa-tags" },
  { id: "description", icon: "fa-solid fa-book" },
];

/** Roman numerals for the market classes, class I first. */
const CLASS_NUMERALS = Object.freeze(["I", "II", "III", "IV", "V", "VI"]);

/** The list fields the sheet edits as tag chips; each submits its array as it stands. */
const LIST_FIELDS = Object.freeze(["aliases", "lootKinds", "itemCategories"]);

/**
 * Sheet for a merchandise Item, the hand-editing half of the catalogue: a Judge
 * adding a good, or overriding one for their world (a world Item with the same
 * key wins over the imported one). Each page scrolls by itself, so its place
 * survives the re-render each field change causes.
 */
export default class MerchandiseSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-merchandise-sheet", "acks-extras-win--board", "acks-extras-least--page"],
    tag: "form",
    form: { submitOnChange: true, closeOnSubmit: false },
    window: { resizable: true },
    actions: {
      racialAdd: MerchandiseSheet.#onRacialAdd,
      racialDelete: MerchandiseSheet.#onRacialDelete,
    },
  };

  /** The picture and name, the tab row, and one part to a page. */
  static PARTS = {
    header: { template: `modules/${MODULE_ID}/templates/lib/window-head.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    ...Object.fromEntries(PAGES.map(({ id }) => [id, { template: `${TEMPLATES}/${id}.hbs`, scrollable: [""] }])),
  };

  static TABS = { primary: { tabs: PAGES, initial: "details", labelPrefix: `${MERCHANDISE_PREFIX}.tab` } };

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const system = this.item.system;
    const t = makeLoc(MERCHANDISE_PREFIX);
    context.item = this.item;
    context.tabs = this._prepareTabs("primary");
    context.system = system;
    context.editable = this.isEditable;
    context.descriptionHTML = await enrichFor(this.item, system.description);
    // The import's book and page show greyed under the Judge's own fields, which stay what the Judge types.
    const stamped = sourceOf(this.item);
    context.sourcePlaceholder = { book: String(stamped.book ?? ""), page: String(stamped.cite ?? "") };

    context.tierChoices = MERCHANDISE_TIERS.map((value) => ({ value, label: t(`tier.${value}`), selected: value === system.tier }));
    context.randomTableChoices = [
      { value: "", label: t("tier.none"), selected: !system.random?.table },
      ...MERCHANDISE_TIERS.map((value) => ({ value, label: t(`tier.${value}`), selected: value === system.random?.table })),
    ];
    const { scarceIn = [] } = /** @type {{scarceIn?: boolean[]}} */ (system);
    context.dailyStones = Array.from({ length: MARKET_CLASS_COUNT }, (_, index) => ({
      index,
      label: t("field.marketClass", { class: CLASS_NUMERALS[index] }),
      value: system.dailyStones?.[index] ?? null,
      scarce: scarceIn[index] === true,
      scarceAria: t("field.scarceIn", { class: CLASS_NUMERALS[index] }),
    }));

    // The age columns carry the book's own header text, read at import and
    // kept in a world setting; before an import it is a plain ordinal.
    let headers = {};
    try {
      headers = game.settings.get(MODULE_ID, DEMAND_AGE_HEADERS_SETTING) ?? {};
    } catch {
      /* the setting is registered at init; a sheet opened before it falls back to ordinals */
    }
    context.ageColumns = DEMAND_AGE_KEYS.map((key, i) => ({
      key,
      label: headers[key] || t("env.age", { n: i + 1 }),
      value: system.environment?.[key] ?? null,
    }));
    context.terrainColumns = DEMAND_TERRAIN_KEYS.map((key) => ({
      key,
      label: t(`env.${key}`),
      value: system.environment?.[key] ?? null,
    }));

    context.racialRows = Object.entries(system.racial ?? {}).map(([race, value], index) => ({ index, race, value }));
    // A `<string-tags>` element reads its starting tags from a comma-joined `value` attribute.
    context.listValues = Object.fromEntries(LIST_FIELDS.map((field) => [field, (system[field] ?? []).join(",")]));
    return context;
  }

  /**
   * @param {object} context
   * @param {object} options
   * @override
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this.element.classList.toggle("acks-extras-merchandise-editable", this.isEditable);
    keyboardTabs(this.element);
  }

  /**
   * Turn the racial rows back into the object the model stores. The racial
   * object replaces the stored one whole (a forced replacement), so a row the
   * Judge cleared is dropped rather than merged back in.
   * @override
   */
  _processFormData(event, form, formData) {
    const data = super._processFormData(event, form, formData);
    if (data.racialRows !== undefined) {
      data.system ??= {};
      data.system.racial = foundry.data.operators.ForcedReplacement.create(racialFromRows(data.racialRows));
      delete data.racialRows;
    }
    return data;
  }

  /** Add a race row, submitting first so an edit in flight is not written over. */
  static async #onRacialAdd() {
    await this.submit();
    const racial = this.item.system.racial ?? {};
    let n = Object.keys(racial).length + 1;
    while (`race${n}` in racial) n++;
    await this.item.update({ [`system.racial.race${n}`]: 0 });
  }

  /**
   * Remove one race row by its key. The key is written nested, never as a
   * dotted path: core's path expansion drops a path naming `prototype`, and a
   * race key is whatever the Judge typed.
   */
  static async #onRacialDelete(event, target) {
    const race = raceKeyOf(target.dataset.race);
    if (!race) return;
    await this.submit();
    await this.item.update({ system: { racial: { [race]: unset() } } });
  }
}

/** Register the sheet as the default for the merchandise sub-type. */
export function registerMerchandiseSheet() {
  foundry.documents.collections.Items.registerSheet(MODULE_ID, MerchandiseSheet, {
    types: [MERCHANDISE_TYPE],
    makeDefault: true,
    label: `${LANG}.merchandise.sheet`,
  });
}
