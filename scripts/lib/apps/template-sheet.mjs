// @ts-check
/* global game, foundry, ui, fromUuid, CONST */
/**
 * The `acks-extras.template` BUILDER sheet: one select per axis (defaulting to
 * "Roll"), a drop zone for an optional base actor, and Generate. Pins and the
 * base are per-window UI state, never actor data. See docs/lib/DECISIONS.md,
 * "The template actor is a generator, never a bulk import" and
 * docs/lib/API.md for the generation engine (template-logic.mjs).
 */
import { MODULE_ID, TEMPLATE_TYPE } from "../constants.mjs";
import { askOne } from "../ask.mjs";
import { generateFromTemplate, readyForSheet } from "../template-generate.mjs";
import { axisIsBanded, axisOffersChoice, axisOffersRoll, pinOptionRows, removeAxisOption, ROLL_PIN, setAxisDefault, setAxisDie, setAxisMulti, setOptionName, setOptionRange, templateCite } from "../template-logic.mjs";
import { registryBands, registryCarry } from "../template-bands.mjs";
import { enrichFor } from "../secrets.mjs";
import { notifyGuidance } from "../notify.mjs";
import { getPath } from "../dotted-path.mjs";
import { isRecord } from "../sheet-rows.mjs";
import { RulesMixin } from "../rules/rules-mixin.mjs";
import { loadable } from "../rules/rule-set.mjs";
import { closedOutOfReach } from "../watch-mixin.mjs";

/** @typedef {import("../template-logic.mjs").TemplateSystem} TemplateSystem */
/** @typedef {import("../template-logic.mjs").TemplateAxis} TemplateAxis */
/** @typedef {import("../template-logic.mjs").TemplateOption} TemplateOption */
/** @typedef {import("../template-logic.mjs").BandOf} BandOf */
/** @typedef {import("../template-logic.mjs").CarryOf} CarryOf */
/** @typedef {foundry.applications.sheets.ActorSheetV2.RenderContext & import("../rules/part-waits.mjs").RulesFields} RenderContext */
/** @typedef {foundry.applications.sheets.ActorSheetV2.RenderOptions & {isFirstRender: boolean}} PrepareOptions */
/** @typedef {string | string[]} Pin  the option key picked on an axis, the keys picked on a multi axis */
/** @typedef {{src: string, none: boolean, alt: string, tip: string}} PictureView */
/** @typedef {{key: string, label: string, unavailable: boolean, tip: string, selected: boolean, isDefault: boolean, empty: boolean, rollMin: number | "", rollMax: number | "", nameLabel: string}} OptionView */
/** @typedef {{key: string, label: string, tip: string, multi: boolean, canDefault: boolean, die: string, ranged: boolean, rollLabel: string, derived: boolean, pinned: Pin, canRoll: boolean, rollPinLabel: string, rollPin: string, rollSelected: boolean, options: OptionView[]}} AxisView */
/** @typedef {{sys: TemplateSystem, bandOf: BandOf | null, carryOf: CarryOf | null, cite: string, others: Record<string, string>}} AxisReads  what one axis's view reads beside it */
/** @typedef {RenderContext & {editable: boolean, canGenerate: boolean, showControls: boolean, system: Actor.Implementation["system"], actor: Actor.Implementation, isStub: boolean, base: {uuid: string, name: string} | null, picture: PictureView, editing: boolean, axes?: AxisView[], hasMenu?: boolean, menuNote?: string, biographyHTML: string, partNotImported?: string}} TemplateContext */

const { HandlebarsApplicationMixin } = foundry.applications.api;

export { TEMPLATE_TYPE };

/**
 * `text`, or `fallback` where `text` is missing or empty (`??` would keep the empty string).
 * @param {string | null | undefined} text
 * @param {string} fallback
 * @returns {string}
 */
const textOr = (text, fallback) => (text == null || text === "" ? fallback : text);

/**
 * Whether an event target or queried node is an element that matches `selector`.
 * @param {EventTarget | null | undefined} node
 * @param {string} selector
 * @returns {boolean}
 */
function elementMatches(node, selector) {
  const element = /** @type {Element | null | undefined} */ (node);
  return element?.nodeType === 1 && element.matches(selector);
}

/**
 * @param {EventTarget | null | undefined} node
 * @returns {node is HTMLElement}
 */
const isElement = (node) => elementMatches(node, "*");

/**
 * @param {EventTarget | null | undefined} node
 * @returns {node is HTMLSelectElement}
 */
const isSelect = (node) => elementMatches(node, "select");

/**
 * @param {EventTarget | null | undefined} node
 * @returns {node is HTMLInputElement}
 */
const isInput = (node) => elementMatches(node, "input");

/**
 * @param {EventTarget | null | undefined} node
 * @returns {node is HTMLImageElement}
 */
const isImage = (node) => elementMatches(node, "img");

/**
 * A control the read-only seat's form leaves disabled.
 * @param {EventTarget | null | undefined} node
 * @returns {node is HTMLSelectElement | HTMLInputElement | HTMLButtonElement}
 */
const isControl = (node) => elementMatches(node, "select, input, button");

/**
 * The `data-<name>` of the nearest ancestor of `target` (itself included) that matches `selector`.
 * @param {HTMLElement} target
 * @param {string} selector
 * @param {string} name  the dataset key
 * @returns {string | undefined}
 */
function closestData(target, selector, name) {
  const found = target.closest(selector);
  return isElement(found) ? found.dataset[name] : undefined;
}

/**
 * A template actor's system, as the engine reads it.
 * @param {Actor.Implementation} actor
 * @returns {TemplateSystem}
 */
function systemOf(actor) {
  /** @type {unknown} */
  const system = actor.system;
  return isRecord(system) ? system : {};
}

/**
 * Whether the template has no materialized option yet (its model's `isStub`).
 * @param {Actor.Implementation} actor
 * @returns {boolean}
 */
const isStubOf = (actor) => getPath(actor.system, "isStub") === true;

/**
 * @param {unknown} value
 * @returns {value is {toObject: () => TemplateSystem}}
 */
const isDataModel = (value) => isRecord(value) && typeof value["toObject"] === "function";

/**
 * A plain copy of the template's axes, to change and write back whole.
 * @param {Actor.Implementation} actor
 * @returns {TemplateAxis[]}
 */
function storedAxes(actor) {
  /** @type {unknown} */
  const system = actor.system;
  if (!isDataModel(system)) throw new TypeError(`${MODULE_ID} | a template actor's system is a data model`);
  return system.toObject().axes ?? [];
}

/**
 * The key a typed name makes: its words camel-cased.
 * @param {string} label
 * @returns {string}
 */
function camelKey(label) {
  return label.replaceAll(/[^A-Za-z0-9]+/gu, " ").trim().split(" ")
    .map((w, i) => (i ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase()))
    .join("");
}

/**
 * The roll select's first line for an axis: its default, else its die, else "uniform".
 * @param {TemplateAxis} axis
 * @param {TemplateOption | null | undefined} fallback  the option the axis defaults to
 * @returns {string}
 */
function rollLabelOf(axis, fallback) {
  if (fallback) return game.i18n.format("ACKS-LIB.template.defaultTo", { option: textOr(fallback.label, fallback.key) });
  if (axis.roll) return game.i18n.format("ACKS-LIB.template.rollDie", { die: axis.roll });
  return game.i18n.localize("ACKS-LIB.template.rollUniform");
}

/**
 * What a dropped actor is captured as: its whole sheet-facing state, as one option's patches.
 * @param {Actor.Implementation} source
 * @returns {Pick<TemplateOption, "merge" | "items" | "flags" | "token" | "art">}
 */
function capturedPatches(source) {
  const flags = foundry.utils.deepClone(source.flags);
  delete flags.core;
  delete flags[MODULE_ID]?.["generated"]; // a captured generation must not chain provenance
  const token = { width: source.prototypeToken.width, height: source.prototypeToken.height };
  /** @type {unknown} */
  const system = source.toObject().system;
  return {
    merge: isRecord(system) ? system : {},
    items: source.items.map((i) => i.toObject()),
    flags,
    token,
    art: source.img ?? "",
  };
}

/** The sheet for a template actor: builds one concrete actor on demand rather than materializing the cross product. */
// @ts-expect-error TS2321: fvtt-types overflows comparing a mixed document sheet to its base
export class TemplateSheet extends RulesMixin(HandlebarsApplicationMixin(foundry.applications.sheets.ActorSheetV2)) {
  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-lib-template-sheet", "acks-extras-win--form", "acks-extras-win--low"],
    window: { resizable: true, contentClasses: ["acks-lib-template-content"] },
    form: { submitOnChange: true, closeOnSubmit: false },
    actions: {
      generate: TemplateSheet.#onGenerate,
      clearBase: TemplateSheet.#onClearBase,
      editToggle: TemplateSheet.#onEditToggle,
      addAxis: TemplateSheet.#onAddAxis,
      deleteAxis: TemplateSheet.#onDeleteAxis,
      addOption: TemplateSheet.#onAddOption,
      deleteOption: TemplateSheet.#onDeleteOption,
    },
  };

  /** @override */
  static PARTS = {
    head: { template: `modules/${MODULE_ID}/templates/lib/template-sheet-head.hbs` },
    axes: { template: `modules/${MODULE_ID}/templates/lib/template-sheet-axes.hbs` },
    description: { template: `modules/${MODULE_ID}/templates/lib/template-sheet-description.hbs` },
  };

  /**
   * Per-window build state (never persisted): axis pins + the dropped base.
   * @type {Map<string, Pin>}
   */
  #pins = new Map();
  /** @type {string | null} */
  #baseUuid = null;
  #baseName = "";
  /** Edit mode: structure editing + capture-from-actor (GM extensibility). */
  #editing = false;

  /**
   * Generate and the base drop write no field of the template; they make an
   * actor, so they follow Foundry's own permission to create one. Editing
   * structure stays `isEditable`.
   * @returns {boolean}
   */
  get #canCreate() {
    return game.user.can("ACTOR_CREATE");
  }

  /**
   * @override
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  _canRender(options) {
    return closedOutOfReach(this, options) ? false : super._canRender(options);
  }

  /**
   * @override
   * @param {PrepareOptions} options
   * @returns {Promise<TemplateContext>}
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const editing = this.#editing && this.isEditable;
    return {
      ...context,
      editable: this.isEditable,
      canGenerate: this.#canCreate,
      showControls: this.#canCreate || this.isEditable,
      system: this.actor.system,
      actor: this.actor,
      isStub: isStubOf(this.actor),
      base: this.#baseUuid ? { uuid: this.#baseUuid, name: this.#baseName } : null,
      picture: this.#picture(),
      editing,
      biographyHTML: await enrichFor(this.actor, this.#biography()),
    };
  }

  /** The reads a generation makes, which the axes' marks read too. */
  #reads = loadable("template reads", async () => {
    await readyForSheet(/** @type {Actor.Stored} */ (this.actor));
  });

  /**
   * Generate refuses while the reads it makes load, and waits for them otherwise; the wait is this window's own, so the handler is wrapped here and not in `DEFAULT_OPTIONS`.
   * @param {ConstructorParameters<typeof foundry.applications.sheets.ActorSheetV2>} args
   */
  constructor(...args) {
    super(...args);
    const generate = this.options.actions["generate"];
    if (generate) Object.assign(this.options.actions, this.#reads.actions({ generate }));
  }

  /**
   * The picture and base draw from the actor and the description from the actor; the axes, the controls and the editor read what a generation reads.
   * @override
   * @returns {Record<string, import("../rules/rule-set.mjs").RulePart[]>}
   */
  _ruleParts() {
    return { axes: [this.#reads] };
  }

  /**
   * Build the axes part once its reads have landed; one that failed says so where its content would be.
   * @override
   * @param {string} partId
   * @param {TemplateContext} context
   * @returns {Promise<TemplateContext>}
   */
  _prepareRulesPart(partId, context) {
    context.partNotImported = "";
    if (partId !== "axes") return Promise.resolve(context);
    if ((context.rulesUnloaded ?? []).some((entry) => entry.set === this.#reads)) {
      context.partNotImported = context.rulesNotImported ?? "";
      return Promise.resolve(context);
    }
    const sys = systemOf(this.actor);
    const rows = sys.menu?.rows ?? [];
    const budgetAxis = getPath(sys, "menu.budgetAxis");
    context.axes = this.#axesView(sys, context.editing);
    context.hasMenu = rows.length > 0;
    context.menuNote = context.hasMenu
      ? game.i18n.format("ACKS-LIB.template.menuNote", { n: String(rows.length), axis: textOr(typeof budgetAxis === "string" ? budgetAxis : "", "?") })
      : "";
    return Promise.resolve(context);
  }

  /**
   * The template's own description, as its model stores it.
   * @returns {string}
   */
  #biography() {
    const text = getPath(this.actor.system, "details.biography");
    return typeof text === "string" ? text : "";
  }

  /**
   * The page the import recorded for this template; it tips every axis label and each unavailable option.
   * @returns {string}
   */
  #cite() {
    return templateCite(this.actor.getFlag(MODULE_ID, "cookbook"));
  }

  /**
   * The picks that are a single option: a roll pin chooses nothing yet, so it is
   * no choice another axis's options are judged beside.
   * @param {string} [except]  an axis key left out
   * @returns {Record<string, string>}
   */
  #stringPins(except = "") {
    /** @type {Record<string, string>} */
    const picks = {};
    for (const [key, pin] of this.#pins) {
      if (typeof pin === "string" && pin !== ROLL_PIN && key !== except) picks[key] = pin;
    }
    return picks;
  }

  /**
   * The axes the sheet draws. Edit mode lists every axis, since it edits
   * structure, not a generation.
   * @param {TemplateSystem} sys
   * @param {boolean} editing
   * @returns {AxisView[]}
   */
  #axesView(sys, editing) {
    // An option the tables give nothing for beside the other pins is listed
    // with its marking words and may still be picked; Generate never rolls onto it.
    const bandOf = registryBands();
    const carryOf = registryCarry();
    const cite = this.#cite();
    const shown = (sys.axes ?? []).filter((axis) => editing || this.#axisListed(sys, axis, bandOf));
    return shown.map((axis) => this.#axisView(axis, { sys, bandOf, carryOf, cite, others: this.#stringPins(axis.key) }));
  }

  /**
   * Whether a generation draws an axis: one with something to choose beside the other pins,
   * or one holding a pick, so the pick is seen and can be undone (an axis with nothing
   * to choose takes its default).
   * @param {TemplateSystem} sys
   * @param {TemplateAxis} axis
   * @param {BandOf | null} bandOf
   * @returns {boolean}
   */
  #axisListed(sys, axis, bandOf) {
    if (axisOffersChoice(sys, axis, this.#stringPins(axis.key), bandOf)) return true;
    const held = this.#pins.get(axis.key);
    return Array.isArray(held) ? held.length > 0 : held != null && held !== "";
  }

  /**
   * One axis as the template draws it.
   * @param {TemplateAxis} axis
   * @param {AxisReads} reads
   * @returns {AxisView}
   */
  #axisView(axis, reads) {
    const options = axis.options ?? [];
    const fallback = axis.default ? options.find((o) => o.key === axis.default) : null;
    const held = this.#pins.get(axis.key);
    return {
      key: axis.key,
      label: textOr(axis.label, axis.key),
      tip: reads.cite,
      multi: Boolean(axis.multi),
      // A multi axis never reads a default, so edit mode draws no Default select for it.
      canDefault: !axis.multi,
      die: axis.roll ?? "",
      // The ranges are read only off the axis's own die: a banded axis takes them from its table.
      ranged: !axis.multi && !axisIsBanded(axis) && Boolean(axis.roll),
      rollLabel: rollLabelOf(axis, fallback),
      derived: Boolean(axis.derive?.from) && Boolean(this.#baseUuid),
      pinned: held ?? "",
      // An axis that names a default rolls only on request: the select offers the roll beside the default.
      canRoll: axisOffersRoll(axis),
      rollPinLabel: game.i18n.localize(axisIsBanded(axis) ? "ACKS-LIB.template.rollOnTable" : "ACKS-LIB.template.rollAny"),
      rollPin: ROLL_PIN,
      rollSelected: held === ROLL_PIN,
      options: this.#optionViews(axis, reads),
    };
  }

  /**
   * One axis's option rows, each with whether it is picked, the axis's default and bare.
   * @param {TemplateAxis} axis
   * @param {AxisReads} reads
   * @returns {OptionView[]}
   */
  #optionViews(axis, reads) {
    const options = axis.options ?? [];
    const held = this.#pins.get(axis.key);
    const rows = pinOptionRows(reads.sys, axis, reads.others, {
      bandOf: reads.bandOf,
      carryOf: reads.carryOf,
      cite: reads.cite,
      mark: (label) => game.i18n.format("ACKS-LIB.template.unavailable", { option: label }),
    });
    return rows.flatMap((row, i) => {
      const o = options[i];
      if (!o) return [];
      return [{
        ...row,
        selected: axis.multi ? Array.isArray(held) && held.includes(o.key) : (held ?? "") === o.key,
        isDefault: !axis.multi && Boolean(axis.default) && axis.default === o.key,
        rollMin: o.rollMin ?? "",
        rollMax: o.rollMax ?? "",
        nameLabel: o.nameLabel ?? o.label ?? "",
        empty: !Object.keys(o.merge ?? {}).length && !(o.items ?? []).length,
      }];
    });
  }

  /**
   * The actor's own image at the head of the sheet. Core's default image counts
   * as none: the sheet then draws an empty box that is the same image control,
   * tipped with the page the import recorded when there is one. Choosing a
   * variant never reaches it.
   * @returns {PictureView}
   */
  #picture() {
    const img = this.actor.img;
    const artwork = /** @type {Actor.ImplementationClass} */ (this.actor.constructor).getDefaultArtwork(this.actor._source);
    const none = !img || img === artwork.img;
    const change = game.i18n.localize("ACKS-LIB.template.pictureChange");
    return {
      src: textOr(img, CONST.DEFAULT_TOKEN),
      none,
      alt: game.i18n.localize(none ? "ACKS-LIB.template.pictureNone" : "ACKS-LIB.template.picture"),
      tip: [this.isEditable ? change : "", none ? this.#cite() : ""].filter(Boolean).join(" · "),
    };
  }

  /**
   * Bind a part's controls: the picture's key activation on the head, the picks, defaults and multi axes on the axes. A pick is UI state, not a document field.
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {foundry.applications.api.HandlebarsApplicationMixin.RenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    // Core disables a read-only document's form controls. Picking, the base and Generate write nothing to the template, so a seat that may create an actor keeps them live.
    if (this.#canCreate && !this.isEditable) this.#enableCreateControls(element);
    if (partId === "head") this.#bindPicture(element);
    if (partId !== "axes") return;
    this.#bindPins(element);
    this.#bindDefaults(element);
    this.#bindMulti(element);
  }

  /** Re-enable the controls a read-only seat may still use: the picks, clearing the base and Generate. */
  /**
   * @param {HTMLElement} root the part drawn
   */
  #enableCreateControls(root) {
    for (const el of root.querySelectorAll("select.acks-lib-template-pin, input.acks-lib-template-multi, [data-action='clearBase']")) {
      if (isControl(el)) el.disabled = false;
    }
    const generate = root.querySelector("[data-action='generate']");
    if (isControl(generate) && !isStubOf(this.actor)) generate.disabled = false;
  }

  /** The picture is an img, which has no key activation of its own. */
  /**
   * @param {HTMLElement} root the part drawn
   */
  #bindPicture(root) {
    const img = root.querySelector("img.picture-img");
    if (!isImage(img)) return;
    img.addEventListener("keydown", (ev) => {
      if (!this.isEditable || (ev.key !== "Enter" && ev.key !== " ")) return;
      ev.preventDefault();
      img.click();
    });
  }

  /** A single axis's select records its pick. */
  /**
   * @param {HTMLElement} root the part drawn
   */
  #bindPins(root) {
    for (const sel of root.querySelectorAll("select.acks-lib-template-pin")) {
      if (!isSelect(sel)) continue;
      sel.addEventListener("change", () => {
        this.#onPin(sel.dataset["axis"], sel.value);
      });
    }
  }

  /**
   * Record one axis's pick, empty clearing it.
   * @param {string | undefined} key
   * @param {string} value
   */
  #onPin(key, value) {
    if (!key) return;
    if (value) this.#pins.set(key, value);
    else this.#pins.delete(key);
    // Another axis's options may stand or fall with this pin, and a tick's
    // marking can follow any axis (the table says who carries a piece).
    const sys = systemOf(this.actor);
    if ((sys.cells ?? []).some((c) => (c.by ?? []).includes(key)) || (sys.axes ?? []).some((a) => a.multi === true || a.bandsFrom?.by === key)) void this.render();
  }

  /** Edit mode: the name format writes as typed, and an axis's Default select writes `system.axes[i].default`; empty clears it. */
  /**
   * @param {HTMLElement} root the part drawn
   */
  #bindDefaults(root) {
    const format = root.querySelector("input[data-name-format]");
    if (isInput(format)) {
      format.addEventListener("change", () => {
        this.#write({ "system.output.nameFormat": format.value.trim() }).catch(console.error);
      });
    }
    for (const sel of root.querySelectorAll("select.acks-lib-template-default")) {
      if (!isSelect(sel)) continue;
      sel.addEventListener("change", () => {
        void this.#setDefault(sel.dataset["axis"], sel.value);
      });
    }
    this.#bindDice(root);
  }

  /**
   * Edit mode: an axis's die and add-ons tick, and each option's name and range, write as typed.
   * @param {HTMLElement} root the part drawn
   */
  #bindDice(root) {
    for (const box of root.querySelectorAll("input[data-axis-die]")) {
      if (!isInput(box)) continue;
      box.addEventListener("change", () => {
        this.#writeAxes(setAxisDie(storedAxes(this.actor), box.dataset["axisDie"] ?? "", box.value), "ACKS-LIB.template.warn.die").catch(console.error);
      });
    }
    for (const box of root.querySelectorAll("input[data-axis-multi]")) {
      if (!isInput(box)) continue;
      box.addEventListener("change", () => {
        this.#writeAxes(setAxisMulti(storedAxes(this.actor), box.dataset["axisMulti"] ?? "", box.checked), "").catch(console.error);
      });
    }
    for (const box of root.querySelectorAll("input[data-option-field]")) {
      const row = box.closest("[data-axis-key][data-option-key]");
      if (!isInput(box) || !isElement(row)) continue;
      const at = { axis: row.dataset["axisKey"] ?? "", option: row.dataset["optionKey"] ?? "" };
      box.addEventListener("change", () => {
        const end = box.dataset["optionField"];
        const axes = storedAxes(this.actor);
        const next = end === "rollMin" || end === "rollMax" ? setOptionRange(axes, { ...at, end }, box.value) : setOptionName(axes, at, box.value);
        this.#writeAxes(next, "ACKS-LIB.template.warn.range").catch(console.error);
      });
    }
  }

  /**
   * Write the axes an edit made, or say why it was refused (null); either way the sheet shows what is stored.
   * @param {TemplateAxis[] | null} axes
   * @param {string} refusal the notice's lang key
   * @returns {Promise<void>}
   */
  async #writeAxes(axes, refusal) {
    if (axes) await this.#write({ "system.axes": axes });
    else notifyGuidance("warn", game.i18n.localize(refusal));
    void this.render();
  }

  /** Multi-select axes pin an ARRAY of checked options (stacked add-ons). */
  /**
   * @param {HTMLElement} root the part drawn
   */
  #bindMulti(root) {
    for (const box of root.querySelectorAll("input.acks-lib-template-multi")) {
      if (!isInput(box)) continue;
      box.addEventListener("change", () => {
        const key = box.dataset["axis"];
        if (!key) return;
        const picked = [...this.element.querySelectorAll(`input.acks-lib-template-multi[data-axis="${key}"]:checked`)]
          .filter(isInput)
          .map((b) => b.value);
        if (picked.length) this.#pins.set(key, picked);
        else this.#pins.delete(key);
      });
    }
  }

  /**
   * A seat that may create an actor drops a base on it, though it cannot edit the template.
   * @override
   * @param {string} _selector
   * @returns {boolean}
   */
  _canDragDrop(_selector) {
    return this.#canCreate || this.isEditable;
  }

  /**
   * The template takes an actor and nothing else: no item or effect is embedded in a generator.
   * @override
   * @param {DragEvent} _event
   * @param {Item.Implementation} _item
   * @returns {Promise<null>}
   */
  _onDropItem(_event, _item) {
    return Promise.resolve(null);
  }

  /**
   * @override
   * @param {DragEvent} _event
   * @param {ActiveEffect.Implementation} _effect
   * @returns {Promise<null>}
   */
  _onDropActiveEffect(_event, _effect) {
    return Promise.resolve(null);
  }

  /**
   * Write the template's changes, dotted paths as Foundry takes them.
   * @param {Record<string, unknown>} changes
   * @returns {Promise<unknown>}
   */
  #write(changes) {
    return this.actor.update(changes);
  }

  /**
   * Write one axis's default option (empty clears it) as a whole-array update, since a partial write would replace the array.
   * @param {string | undefined} axisKey
   * @param {string} optionKey
   * @returns {Promise<void>}
   */
  async #setDefault(axisKey, optionKey) {
    const axes = setAxisDefault(storedAxes(this.actor), axisKey ?? "", optionKey);
    await this.#write({ "system.axes": axes });
    void this.render();
  }

  /**
   * An actor dropped sets the base; in edit mode, onto an option row, it is captured into that option.
   * @override
   * @param {DragEvent} event
   * @param {Actor.Implementation | null | undefined} source
   * @returns {Promise<Actor.Implementation | null>}
   */
  async _onDropActor(event, source) {
    if (!source || source.uuid === this.actor.uuid) return null;
    // In edit mode, dropping onto an OPTION row CAPTURES that actor as the
    // option's preset — the extensibility gesture: build/adjust an exemplar
    // actor however you like, then snapshot it as a variant.
    const optionRow = this.#editing && this.isEditable && isElement(event.target) ? event.target.closest("[data-axis-key][data-option-key]") : null;
    if (isElement(optionRow)) {
      await this.#captureOption(optionRow.dataset["axisKey"] ?? "", optionRow.dataset["optionKey"] ?? "", source);
      return source;
    }
    this.#baseUuid = source.uuid;
    this.#baseName = source.name;
    ui.notifications.info(game.i18n.format("ACKS-LIB.template.baseSet", { name: source.name }));
    void this.render();
    return source;
  }

  /**
   * Snapshot an actor's whole sheet-facing state into one option's patches.
   * @param {string} axisKey
   * @param {string} optionKey
   * @param {Actor.Implementation} source
   * @returns {Promise<void>}
   */
  async #captureOption(axisKey, optionKey, source) {
    const axes = storedAxes(this.actor);
    const option = axes.find((a) => a.key === axisKey)?.options?.find((o) => o.key === optionKey);
    if (!option) return;
    Object.assign(option, capturedPatches(source));
    // First capture into an otherwise-empty template adopts the source's type.
    const hasOther = axes.some((a) => (a.options ?? []).some((o) => o !== option && (Object.keys(o.merge ?? {}).length || (o.items ?? []).length)));
    /** @type {Record<string, unknown>} */
    const update = { "system.axes": axes };
    if (!hasOther) update["system.output.actorType"] = source.type;
    await this.#write(update);
    ui.notifications.info(game.i18n.format("ACKS-LIB.template.info.captured", { name: source.name, option: textOr(option.label, optionKey) }));
    void this.render();
  }

  /**
   * @this {TemplateSheet}
   * @returns {Promise<void>}
   */
  static #onClearBase() {
    this.#baseUuid = null;
    this.#baseName = "";
    void this.render();
    return Promise.resolve();
  }

  /* --- structure editing (GM extensibility: new families without import) --- */

  /** @this {TemplateSheet} */
  static #onEditToggle() {
    this.#editing = !this.#editing;
    void this.render();
  }

  /**
   * One-line text prompt via DialogV2; null on cancel.
   * @param {string} title
   * @param {string} label
   * @param {string} [initial]
   * @returns {Promise<string | null>}
   */
  static #prompt(title, label, initial = "") {
    return askOne({ title, label, value: initial, trim: true });
  }

  /**
   * @this {TemplateSheet}
   * @returns {Promise<void>}
   */
  static async #onAddAxis() {
    const label = await TemplateSheet.#prompt(
      game.i18n.localize("ACKS-LIB.template.addAxis"),
      game.i18n.localize("ACKS-LIB.template.axisName"),
    );
    if (!label) return;
    const key = camelKey(label);
    const axes = storedAxes(this.actor);
    if (axes.some((a) => a.key === key)) {
      notifyGuidance("warn", game.i18n.localize("ACKS-LIB.template.warn.dupKey"));
      return;
    }
    axes.push({ key, label, roll: "", derive: { from: "", max: null }, options: [] });
    await this.#write({ "system.axes": axes });
    void this.render();
  }

  /**
   * @this {TemplateSheet}
   * @param {PointerEvent} _event
   * @param {HTMLElement} target
   * @returns {Promise<void>}
   */
  static async #onDeleteAxis(_event, target) {
    const key = closestData(target, "[data-axis-key]", "axisKey");
    const axes = storedAxes(this.actor).filter((a) => a.key !== key);
    await this.#write({ "system.axes": axes });
    void this.render();
  }

  /**
   * @this {TemplateSheet}
   * @param {PointerEvent} _event
   * @param {HTMLElement} target
   * @returns {Promise<void>}
   */
  static async #onAddOption(_event, target) {
    const axisKey = closestData(target, "[data-axis-key]", "axisKey");
    const label = await TemplateSheet.#prompt(
      game.i18n.localize("ACKS-LIB.template.addOption"),
      game.i18n.localize("ACKS-LIB.template.optionName"),
    );
    if (!label) return;
    const key = camelKey(label);
    const axes = storedAxes(this.actor);
    const axis = axes.find((a) => a.key === axisKey);
    if (!axis) return;
    const options = axis.options ?? [];
    if (options.some((o) => o.key === key)) {
      notifyGuidance("warn", game.i18n.localize("ACKS-LIB.template.warn.dupKey"));
      return;
    }
    options.push({
      key,
      label,
      nameLabel: null,
      rollMin: null,
      rollMax: null,
      menuBudget: null,
      art: "",
      merge: {},
      items: [],
      html: "",
      flags: {},
      token: {},
    });
    axis.options = options;
    await this.#write({ "system.axes": axes });
    void this.render();
  }

  /**
   * @this {TemplateSheet}
   * @param {PointerEvent} _event
   * @param {HTMLElement} target
   * @returns {Promise<void>}
   */
  static async #onDeleteOption(_event, target) {
    const row = target.closest("[data-axis-key][data-option-key]");
    if (!isElement(row)) return;
    const axes = removeAxisOption(storedAxes(this.actor), row.dataset["axisKey"] ?? "", row.dataset["optionKey"] ?? "");
    await this.#write({ "system.axes": axes });
    void this.render();
  }

  /**
   * Make the one creature the picks name; every axis, tick and the base actor ride the same call.
   * @this {TemplateSheet}
   * @returns {Promise<void>}
   */
  static async #onGenerate() {
    if (isStubOf(this.actor) || !this.#canCreate) return;
    const found = this.#baseUuid ? await fromUuid(this.#baseUuid) : null;
    const base = found instanceof foundry.documents.Actor ? /** @type {Actor.Stored} */ (found) : null;
    const created = await generateFromTemplate(/** @type {Actor.Stored} */ (this.actor), { pins: Object.fromEntries(this.#pins), base });
    if (!created) {
      notifyGuidance("warn", game.i18n.localize("ACKS-LIB.template.warn.rejected"));
      return;
    }
    ui.notifications.info(game.i18n.format("ACKS-LIB.template.info.generated", { name: created.name }));

    void created.sheet?.render(true);
  }
}
