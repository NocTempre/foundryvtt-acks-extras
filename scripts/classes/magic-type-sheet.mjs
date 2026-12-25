// @ts-check
/**
 * The sheet of a magic type of one's own (JJ pp. 365-385): the book's ten steps
 * as fields. A blank figure is worked out from the imported charts and shown
 * in the box as what it stands for; a typed one stands over it.
 */
import { CASTING_KINDS, LANG_PREFIX, MAGIC_TYPE, MODULE_ID, PROGRESSIONS, REPERTOIRE_KINDS, RESEARCH_CHOICES } from "./constants.mjs";
import { classBands, priceType, researchOpen, typeLadder, typeWarnings } from "./magic-type-cost.mjs";
import { printedRows, typeCharts } from "./magic-types.mjs";
import { refName } from "./registry.mjs";
import { classesSets } from "./rules.mjs";
import { refOf } from "./grants.mjs";
import { bindDropHighlight, rejectDrop, rowActions } from "./sheet-helpers.mjs";
import { keepUnrenderedFields } from "../lib/sheet-rows.mjs";
import { SPELL_TYPES } from "../lib/magic-vocab.mjs";
import { enrichFor } from "../lib/secrets.mjs";
import { itemCite } from "../lib/library.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ITEM_TYPE, PROGRESSION_CLASSES } from "../lib/vocab.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;
const DropHandler = foundry.applications.ux.DragDrop.implementation;
/** @typedef {import("./magic-type-cost.mjs").TypeSystem} TypeSystem */
/** @typedef {import("./magic-type-cost.mjs").TypeCharts} TypeCharts */
/**
 * What the window reads of its base.
 * @typedef {new (...args: unknown[]) => {
 *   item: Item.Implementation, isEditable: boolean, element: HTMLElement,
 *   _prepareContext(options: object): Promise<object>, _onRender(context: object, options: object): Promise<void>,
 *   _processFormData(event: Event | null, form: HTMLFormElement, formData: object): Record<string, unknown>,
 * }} SheetClass
 */
const SheetBase = /** @type {SheetClass} */ (/** @type {unknown} */ (HandlebarsApplicationMixin(ItemSheetV2)));
const TYPE_PREFIX = `${LANG_PREFIX}.magicType`;
const loc = /** @type {(key: string, data?: Record<string, unknown>) => string} */ (makeLoc(TYPE_PREFIX));
/** Which printed row a band is. */
const BAND_ROWS = { low: 0, middle: 1, high: 2 };
/** Which printed row a repertoire reads its key attributes from. */
const REPERTOIRE_ROWS = { order: 0, studious: 1, arcaneInt: 1, inherited: 2 };
/** How the charts name the ratio's bands. */
const RATIO_COLUMNS = { low: "healing", middle: "balanced", high: "blasting" };

/**
 * A vocabulary as a select's options.
 * @param {Record<string, {label: string}>} words
 * @returns {Record<string, string>}
 */
const optionsOf = (words) => Object.fromEntries(Object.entries(words).map(([key, { label }]) => [key, label]));

/**
 * A figure as the sheet shows it.
 * @param {number | null} value
 * @returns {string}
 */
const shown = (value) => (value === null ? "" : value.toLocaleString(game.i18n.lang));

/**
 * What the class creation rules say of a class that saves by this type, in the printed charts' own words (JJ pp. 384-385).
 * @param {TypeSystem} system
 * @param {TypeCharts} charts
 * @returns {{label: string, text: string}[]}
 */
function classLines(system, charts) {
  const bands = classBands(system, charts);
  const row = bands.saves && printedRows("savingThrows")[BAND_ROWS[bands.saves]];
  const kept = system.code ? "withCode" : "noCode";
  const saves = row && row[system.repertoire === "order" ? "prayerful" : kept];
  const items = bands.saves && bands.items && printedRows("magicItems")[BAND_ROWS[bands.saves]]?.[RATIO_COLUMNS[bands.items]];
  const repertoire = /** @type {Record<string, number>} */ (REPERTOIRE_ROWS)[system.repertoire];
  const keys = bands.keys && repertoire !== undefined && printedRows("keyAttributes")[repertoire]?.[RATIO_COLUMNS[bands.keys]];
  return Object.entries({ saves, items, keys, after: shown(bands.afterXp) }).flatMap(([key, text]) => (text ? [{ label: loc(`line.${key}`), text }] : []));
}

/**
 * Everything the sheet draws from the charts.
 * @param {TypeSystem} system
 * @returns {object}
 */
function workedContext(system) {
  const charts = typeCharts();
  const price = priceType(system, charts);
  const codes = printedRows("codesOfBehavior");
  const research = printedRows("researchPrerequisites");
  return {
    factors: price.rows.map(({ type, base, closed, cost }) => ({ type, label: SPELL_TYPES[type].label, base, set: system.factors[type].factor, closed, cost: shown(cost) })),
    total: shown(price.total),
    worked: price.worked,
    baseXp: shown(price.baseXp),
    warnings: typeWarnings(system, charts).map(({ key, type, limit }) => loc(`warning.${key}`, { type: type ? SPELL_TYPES[type].label : "", limit: shown(limit) })),
    rungs: typeLadder(system, charts).flatMap((rung) => {
      const index = system.values.findIndex(({ value }) => value === rung.value);
      const typed = system.values[index];
      const code = system.code ? codes.find((entry) => Number(entry["label"]) === rung.value) : null;
      return typed ? [{ ...rung, index, typed, uncharted: rung.power !== null && !rung.slots.length, code: code?.["restriction"] ?? "", codeBenefit: code?.["benefit"] ?? "" }] : [];
    }),
    prayerful: system.repertoire === "order",
    lines: classLines(system, charts),
    research: researchOpen(system, charts).map(({ kind, worked, open }, index) => ({
      kind,
      label: loc(`research.${kind}`),
      level: research[index]?.["casterLevel"] ?? "",
      needs: research[index]?.["otherPrerequisites"] ?? "",
      open,
      set: system.research[kind],
      blank: worked === null ? loc("research.unknown") : loc(worked ? "research.worksOpen" : "research.worksClosed"),
    })),
  };
}

/** The window. */
export default class MagicTypeSheet extends SheetBase {
  /** The spell list's one drop handler, bound again to the nodes of each render. */
  #dragDrop = new DropHandler({
    dropSelector: "[data-accept-drop]",
    callbacks: {
      drop: (/** @type {DragEvent} */ event) => {
        void this.#onDrop(event);
      },
    },
  });

  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-classes-sheet", "acks-extras-win--form", "acks-extras-win--tall"],
    tag: "form",
    window: { resizable: true },
    form: { submitOnChange: true, closeOnSubmit: false },
    actions: { ...rowActions(() => ({ spells: () => ({}) })) },
  };

  static PARTS = {
    head: { template: `modules/${MODULE_ID}/templates/classes/magic-type-sheet-head.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    form: { template: `modules/${MODULE_ID}/templates/classes/magic-type-sheet.hbs`, scrollable: [""] },
  };

  static TABS = {
    primary: { tabs: [{ id: "factors" }, { id: "casting" }, { id: "values" }, { id: "research" }, { id: "spells" }, { id: "description" }], initial: "factors", labelPrefix: `${TYPE_PREFIX}.tab` },
  };

  /** @returns {TypeSystem & {description: string}} */
  get #system() {
    return /** @type {TypeSystem & {description: string}} */ (/** @type {unknown} */ (this.item.system));
  }

  /**
   * @override
   * @param {object} options
   */
  async _prepareContext(options) {
    await /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (classesSets["builder"]).load();
    const context = await super._prepareContext(options);
    const system = this.#system;
    return Object.assign(context, {
      item: this.item,
      system,
      editable: this.isEditable,
      citePlaceholder: itemCite(/** @type {import("../lib/library.mjs").LibraryDoc} */ (/** @type {unknown} */ (this.item))),
      options: { progression: optionsOf(PROGRESSIONS), repertoire: optionsOf(REPERTOIRE_KINDS), kind: optionsOf(CASTING_KINDS), savesAs: optionsOf(PROGRESSION_CLASSES), research: optionsOf(RESEARCH_CHOICES) },
      spells: system.spells.map(({ ref, level }, index) => ({ index, ref, level, name: ref ? refName(ref, this) : null })),
      descriptionHtml: await enrichFor(/** @type {foundry.abstract.Document.Any} */ (/** @type {unknown} */ (this.item)), system.description),
      ...workedContext(system),
    });
  }

  /**
   * A row's fields the form does not draw keep their stored values.
   * @override
   * @param {Event | null} event
   * @param {HTMLFormElement} form
   * @param {object} formData
   */
  _processFormData(event, form, formData) {
    return keepUnrenderedFields(super._processFormData(event, form, formData), this.item._source);
  }

  /**
   * @override
   * @param {object} context
   * @param {object} options
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    if (!this.isEditable) return;
    bindDropHighlight(this.element);
    this.#dragDrop.bind(this.element);
  }

  /**
   * A dropped spell joins the list, once; anything else is refused with a notice.
   * @param {DragEvent} event
   */
  async #onDrop(event) {
    const data = /** @type {{type?: string, uuid?: string}} */ (foundry.applications.ux.TextEditor.implementation.getDragEventData(event));
    if (data.type !== "Item" || !data.uuid) return;
    const dropped = /** @type {Item.Implementation | null} */ (await fromUuid(data.uuid));
    if (!dropped) return;
    if (dropped.type !== ITEM_TYPE.spell) {
      rejectDrop(dropped, "templateSpell");
      return;
    }
    const ref = refOf(dropped);
    const { spells } = this.#system;
    if (spells.some((row) => row.ref === ref)) return;
    await /** @type {{update: (change: object) => Promise<unknown>}} */ (/** @type {unknown} */ (this.item)).update({ "system.spells": [...spells, { ref, level: null }] });
  }
}

/** Register the sheet as the default for the magic type sub-type. */
export function registerMagicTypeSheet() {
  foundry.documents.collections.Items.registerSheet(MODULE_ID, /** @type {foundry.applications.sheets.ItemSheetV2.AnyConstructor} */ (/** @type {unknown} */ (MagicTypeSheet)), {
    types: /** @type {foundry.abstract.Document.ModuleSubType[]} */ (/** @type {unknown} */ ([MAGIC_TYPE])),
    makeDefault: true,
    label: `${LANG_PREFIX}.magicType.sheetName`,
  });
}
