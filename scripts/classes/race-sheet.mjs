/* global foundry, fromUuid, game */
import { MODULE_ID, LANG_PREFIX, CHASSIS_KEYS } from "./constants.mjs";
import { refName, classByKey } from "./registry.mjs";
import { builderTables } from "./builder.mjs";
import { classesSets } from "./rules.mjs";
import { refOf } from "./grants.mjs";
import { sourceOf } from "../lib/source-stamp.mjs";
import { keepUnrenderedFields } from "../lib/sheet-rows.mjs";
import { ATTRIBUTES, ITEM_TYPE } from "../lib/vocab.mjs";
import { seesSecrets } from "../lib/secrets.mjs";
import { bindDropHighlight, rejectDrop, rowActions } from "./sheet-helpers.mjs";
import { artOf, loadArt, ownPicture } from "../lib/scene-art.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

/**
 * What the sheet draws for the race's languages and for its place in a class build.
 * @param {{languages?: {granted?: string[]}, postEight?: {delta?: number, chassis?: string}[], categoryLimits?: {category?: string, max?: number}[]}} sys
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
    languageRows: (sys.languages?.granted ?? []).map((ref, index) => ({ index, ref })),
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
 * The race constructor sheet, the editable face of `acks-extras.race`: identity,
 * attribute minimums, the racial-value ladder (each rung an XP cost, a level cap
 * and the powers it grants), always-on traits, languages, and what the race
 * changes in a class build. Rung power lists and the
 * traits list accept ability drops; nothing is offered from a catalogue.
 */
export default class RaceSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  /** The drop zones' one handler, bound again to the nodes of each render. */
  #dragDrop = new foundry.applications.ux.DragDrop.implementation({
    dropSelector: "[data-accept-drop]",
    callbacks: { drop: this.#onDrop.bind(this) },
  });

  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-classes-sheet", "acks-extras-win--form", "acks-extras-win--tall"],
    tag: "form",
    form: { submitOnChange: true, closeOnSubmit: false },
    window: { resizable: true },
    actions: {
      ...rowActions(() => RaceSheet.#ROW_DEFAULTS),
    },
  };

  static PARTS = {
    head: { template: `modules/${MODULE_ID}/templates/classes/race-sheet-head.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    form: { template: `modules/${MODULE_ID}/templates/classes/race-sheet.hbs`, scrollable: [""] },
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

    context.values = (sys.values ?? []).map((rung, index) => ({
      index,
      value: rung.value,
      label: rung.label,
      xpCost: rung.xpCost,
      maxLevel: rung.maxLevel,
      note: rung.note,
      powers: (rung.powers ?? []).map((ref, pi) => ({ index: pi, ref, name: refName(ref, this) })),
    }));

    context.traits = (sys.traits ?? []).map((row, index) => ({
      index,
      name: row.name,
      ref: row.ref,
      refName: refName(row.ref, this),
    }));

    return Object.assign(context, buildContext(sys));
  }

  /** @override — a row's fields the form does not render keep their stored values. */
  _processFormData(event, form, formData) {
    return keepUnrenderedFields(super._processFormData(event, form, formData), this.item._source);
  }

  /* Fresh-row templates; the schema's initials fill the rest. */
  static #ROW_DEFAULTS = {
    "values": (sys) => ({ value: (sys.values?.at(-1)?.value ?? -1) + 1 }),
    "minimumAttributes": () => ({}),
    "traits": () => ({}),
    "languages.granted": () => "",
    "postEight": () => ({}),
    "categoryLimits": () => ({}),
    "values.N.powers": () => "",
  };

  /** @override — rung power lists and traits accept ability drops. */
  _onRender(context, options) {
    super._onRender(context, options);
    if (!this.isEditable) return;
    bindDropHighlight(this.element);
    this.#dragDrop.bind(this.element);
  }

  /** A dropped ability joins the rung or the traits under the cursor, once; anything else is refused with a notice. */
  async #onDrop(event) {
    // A row zone sits inside a list zone and both are bound; the innermost takes the drop alone.
    event.stopPropagation();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (data?.type !== "Item" || !data.uuid) return;
    const dropped = await fromUuid(data.uuid);
    if (!dropped) return;
    if (dropped.type !== ITEM_TYPE.ability) return rejectDrop(dropped, "abilityDoc");
    const ref = refOf(dropped);
    const zone = event.target.closest("[data-accept-drop]");
    if (zone?.dataset.rung != null) {
      const index = Number(zone.dataset.rung);
      const values = foundry.utils.deepClone(this.item.system.toObject().values ?? []);
      if (values[index] && !(values[index].powers ?? []).includes(ref)) {
        values[index].powers = [...(values[index].powers ?? []), ref];
        await this.item.update({ "system.values": values });
      }
    } else if (zone?.dataset.list === "traits") {
      const traits = foundry.utils.deepClone(this.item.system.toObject().traits ?? []);
      if (traits.some((t) => t.ref === ref)) return;
      traits.push({ name: dropped.name, ref, html: "" });
      await this.item.update({ "system.traits": traits });
    }
  }
}
