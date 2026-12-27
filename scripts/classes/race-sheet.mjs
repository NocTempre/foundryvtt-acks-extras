/* global foundry, game */
import { MODULE_ID, LANG_PREFIX, CHASSIS_KEYS } from "./constants.mjs";
import { classByKey } from "./registry.mjs";
import { builderTables } from "./builder.mjs";
import { classesSets } from "./rules.mjs";
import { abilityChoices, inOrder, languageList, listSockets, listViews } from "./ref-sockets.mjs";
import { bindSockets } from "../lib/document-socket.mjs";
import { BUCKET_ROW_TEMPLATE, BUCKET_TEMPLATE } from "../lib/bucket.mjs";
import { sourceOf } from "../lib/source-stamp.mjs";
import { keepUnrenderedFields } from "../lib/sheet-rows.mjs";
import { ATTRIBUTES, ITEM_TYPE } from "../lib/vocab.mjs";
import { RACE_LOOKS, raceLookOf } from "../lib/looks.mjs";
import { ShownRows } from "../lib/shown-rows.mjs";
import { seesSecrets } from "../lib/secrets.mjs";
import { SOURCE_FIELDS, rowActions } from "./sheet-helpers.mjs";
import { artOf, loadArt, ownPicture } from "../lib/scene-art.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

/**
 * What the sheet draws for the race's place in a class build.
 * @param {{postEight?: {delta?: number, chassis?: string}[], categoryLimits?: {category?: string, max?: number}[]}} sys
 */
function buildContext(sys) {
  /** @type {{magicTypes?: object} | null} */
  const tables = classesSets.builder.inHand() ? builderTables() : null;
  /** @type {(key: string) => string} */
  const named = (key) => /** @type {{name?: string} | null} */ (classByKey(key))?.name ?? key;
  /** @type {string[]} */
  const keys = CHASSIS_KEYS;
  const chassis = [
    { value: "", label: game.i18n.localize(`${LANG_PREFIX}.race.everyChassis`) },
    ...keys.map((value) => ({ value, label: named(value) })),
    { value: "crusaderThief", label: `${named("crusader")} / ${named("thief")}` },
  ];
  return {
    magicTypeKeys: Object.keys(tables?.magicTypes ?? {}),
    categoryLimits: (sys.categoryLimits ?? []).map((row, index) => ({ index, category: row.category, max: row.max })),
    postEight: (sys.postEight ?? []).map((row, index) => ({
      index,
      delta: row.delta,
      chassisOptions: chassis.map((option) => ({ ...option, selected: option.value === row.chassis })),
    })),
  };
}

/**
 * What a race holds by reference: the powers of each rung, its traits and its languages.
 * @param {{values?: {powers?: string[]}[], traits?: {name: string, ref: string}[], languages?: {granted?: string[]}}} sys
 * @returns {Promise<import("./ref-sockets.mjs").RefList[]>}
 */
async function raceLists(sys) {
  const ability = { type: ITEM_TYPE.ability, what: "abilityDoc" };
  const word = (key) => game.i18n.localize(`${LANG_PREFIX}.${key}`);
  return [
    ...(sys.values ?? []).map(({ powers = [] }, index) => ({
      ...ability, key: `rung-${index}`, path: `values.${index}.powers`, legend: word("race.powers"), icon: "fa-bolt",
      rows: powers.map((ref, at) => ({ ref, at })), choices: abilityChoices(["classPower", "drawback"]),
    })),
    {
      ...ability, key: "traits", path: "traits", legend: word("race.traits"), icon: "fa-dna",
      rows: (sys.traits ?? []).map(({ name, ref }, at) => ({ name, ref, at })),
      fresh: (ref, { name = "" }) => ({ name, ref, html: "" }), filled: (ref, { name = "" }) => ({ ref, name }), choices: abilityChoices(),
    },
    await languageList(sys.languages?.granted ?? []),
  ];
}

/**
 * The race constructor sheet, the editable face of `acks-extras.race`: identity,
 * attribute minimums, the racial-value ladder (each rung an XP cost, a level cap
 * and the powers it grants), always-on traits, languages, and what the race
 * changes in a class build. Rung powers, traits and
 * languages are inventories of the documents themselves (`ref-sockets.mjs`).
 */
export default class RaceSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  /** @type {import("./ref-sockets.mjs").RefList[]} the lists of documents this race holds, as last drawn */
  #lists = [];

  /** The racial value the Values page shows beside its list. */
  #shown = new ShownRows();

  /**
   * @this {RaceSheet}
   * @param {Event} _event
   * @param {HTMLElement} target the row pressed
   */
  static #onShowRow(_event, target) {
    this.#shown.show(this.element, target);
  }

  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-classes-sheet", "acks-extras-win--form", "acks-extras-least--page"],
    tag: "form",
    form: { submitOnChange: true, closeOnSubmit: false },
    window: { resizable: true },
    actions: {
      ...rowActions(() => RaceSheet.#ROW_DEFAULTS),
      showRow: RaceSheet.#onShowRow,
    },
  };

  static PARTS = {
    head: { template: `modules/${MODULE_ID}/templates/lib/window-head.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    form: { template: `modules/${MODULE_ID}/templates/classes/race-sheet.hbs`, templates: [SOURCE_FIELDS, `modules/${MODULE_ID}/templates/lib/row-list.hbs`, BUCKET_TEMPLATE, BUCKET_ROW_TEMPLATE], scrollable: [""] },
  };

  static TABS = {
    primary: { tabs: [{ id: "basics" }, { id: "values" }, { id: "traits" }, { id: "building" }, { id: "description" }], initial: "basics", labelPrefix: `${LANG_PREFIX}.race.tab` },
  };

  /** @override */
  async _prepareContext(options) {
    await classesSets.builder.load();
    const context = await super._prepareContext(options);
    const sys = this.item.system;
    context.item = this.item;
    const own = ownPicture(this.item);
    if (!own) await loadArt();
    context.picture = own || artOf(`race-${sys.key}`);
    context.system = sys;
    context.look = raceLookOf(sys);
    context.lookOptions = Object.entries(RACE_LOOKS).map(([value, { label }]) => ({ value, label }));
    context.editable = this.isEditable;
    context.citePlaceholder = String(sourceOf(this.item).cite ?? "");

    context.prose = {
      description: {
        html: await foundry.applications.ux.TextEditor.implementation.enrichHTML(sys.description ?? "", {
          relativeTo: this.item,
          secrets: seesSecrets(),
        }),
        source: sys.description ?? "",
      },
    };

    context.minimumAttributes = (sys.minimumAttributes ?? []).map((row, index) => ({
      index,
      min: row.min,
      attrOptions: Object.entries(ATTRIBUTES).map(([value, def]) => ({
        value,
        label: def.label ?? value,
        selected: value === row.attr,
      })),
    }));

    this.#lists = inOrder(await raceLists(sys), this);
    context.lists = listViews(this.#lists, this);
    const rungs = (sys.values ?? []).map((rung, index) => ({
      index,
      value: rung.value,
      label: rung.label,
      xpCost: rung.xpCost,
      maxLevel: rung.maxLevel,
      hitDieSteps: rung.hitDieSteps,
      note: rung.note,
      bucket: context.lists[`rung-${index}`],
    }));
    context.values = this.#shown.mark("values", rungs, (/** @type {{label: string, value: number}} */ { label, value }) => (label === "" ? String(value) : label));

    return Object.assign(context, buildContext(sys));
  }

  /** @override — a row's fields the form does not render keep their stored values. */
  _processFormData(event, form, formData) {
    return keepUnrenderedFields(super._processFormData(event, form, formData), this.item._source);
  }

  /* Fresh-row templates; the schema's initials fill the rest. */
  static #ROW_DEFAULTS = {
    values: (sys) => ({ value: (sys.values?.at(-1)?.value ?? -1) + 1 }),
    minimumAttributes: () => ({}),
    postEight: () => ({}),
    categoryLimits: () => ({}),
  };

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    bindSockets(this.element, listSockets(this.#lists, this), { editable: this.isEditable });
  }
}
