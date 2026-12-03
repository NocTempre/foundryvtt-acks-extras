/* global game, foundry, ui, fromUuid, CONST */
/**
 * The `acks-extras.template` BUILDER sheet: one select per axis (defaulting to
 * "Roll"), a drop zone for an optional base actor, and Generate. Pins and the
 * base are per-window UI state, never actor data. See docs/lib/DECISIONS.md,
 * "The template actor is a generator, never a bulk import" and
 * docs/lib/API.md for the generation engine (template-logic.mjs).
 */
import { MODULE_ID, TEMPLATE_TYPE } from "../constants.mjs";
import { generateFromTemplate } from "../template-generate.mjs";
import { axisIsBanded, axisOffersChoice, axisOffersRoll, pinOptionRows, removeAxisOption, ROLL_PIN, setAxisDefault, templateCite } from "../template-logic.mjs";
import { registryBands, registryCarry } from "../template-bands.mjs";
import { enrichFor } from "../secrets.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;

export { TEMPLATE_TYPE };

/** The sheet for a template actor: builds one concrete actor on demand rather than materializing the cross product. */
export class TemplateSheet extends HandlebarsApplicationMixin(foundry.applications.sheets.ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-lib-template-sheet"],
    position: { width: 520, height: 600 },
    window: { resizable: true },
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

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/lib/template-sheet.hbs`, scrollable: [""] },
  };

  /** Per-window build state (never persisted): axis pins + the dropped base. */
  #pins = {};
  #baseUuid = null;
  #baseName = "";
  /** Edit mode: structure editing + capture-from-actor (GM extensibility). */
  #editing = false;

  /**
   * Generate and the base drop write no field of the template; they make an
   * actor, so they follow Foundry's own permission to create one. Editing
   * structure stays `isEditable`.
   */
  get #canCreate() {
    return !!game.user.can("ACTOR_CREATE");
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const sys = this.actor.system;
    context.editable = this.isEditable;
    context.canGenerate = this.#canCreate;
    context.showControls = this.#canCreate || this.isEditable;
    context.system = sys;
    context.actor = this.actor;
    context.isStub = sys.isStub;
    context.base = this.#baseUuid ? { uuid: this.#baseUuid, name: this.#baseName } : null;
    context.picture = this.#picture();

    context.editing = this.#editing && this.isEditable;
    // An option the tables give nothing for beside the other pins is listed
    // with its marking words and may still be picked; Generate never rolls onto it.
    const bandOf = registryBands();
    const carryOf = registryCarry();
    // A roll pin chooses nothing yet, so it is no choice another axis's options are judged beside.
    const stringPins = () => Object.fromEntries(Object.entries(this.#pins).filter(([, v]) => typeof v === "string" && v !== ROLL_PIN));
    // Edit mode lists every axis, since it edits structure, not a generation.
    const shown = (sys.axes ?? []).filter((axis) => {
      if (context.editing) return true;
      const others = stringPins();
      delete others[axis.key];
      if (axisOffersChoice(sys, axis, others, bandOf)) return true;
      // An axis with nothing to choose beside these pins takes its default,
      // but one holding a pick stays listed so the pick is seen and can be undone.
      const held = this.#pins[axis.key];
      return Array.isArray(held) ? held.length > 0 : held != null && held !== "";
    });
    const pinsOnly = stringPins();
    // The page the import recorded for this template; it tips every axis label and each unavailable option.
    const cite = templateCite(this.actor.getFlag(MODULE_ID, "cookbook"));
    context.axes = shown.map((axis) => {
      const fallback = axis.default ? (axis.options ?? []).find((o) => o.key === axis.default) : null;
      const others = { ...pinsOnly };
      delete others[axis.key];
      return {
        key: axis.key,
        label: axis.label || axis.key,
        tip: cite,
        multi: !!axis.multi,
        // A multi axis never reads a default, so edit mode draws no Default select for it.
        canDefault: !axis.multi,
        rollLabel: fallback
          ? game.i18n.format("ACKS-LIB.template.defaultTo", { option: fallback.label || fallback.key })
          : axis.roll
            ? game.i18n.format("ACKS-LIB.template.rollDie", { die: axis.roll })
            : game.i18n.localize("ACKS-LIB.template.rollUniform"),
        derived: !!axis.derive?.from && !!this.#baseUuid,
        pinned: this.#pins[axis.key] ?? "",
        // An axis that names a default rolls only on request: the select offers the roll beside the default.
        canRoll: axisOffersRoll(axis),
        rollPinLabel: game.i18n.localize(axisIsBanded(axis) ? "ACKS-LIB.template.rollOnTable" : "ACKS-LIB.template.rollAny"),
        rollPin: ROLL_PIN,
        rollSelected: this.#pins[axis.key] === ROLL_PIN,
        options: pinOptionRows(sys, axis, others, {
          bandOf,
          carryOf,
          cite,
          mark: (label) => game.i18n.format("ACKS-LIB.template.unavailable", { option: label }),
        }).map((row, i) => {
          const o = axis.options[i];
          return {
            ...row,
            selected: axis.multi
              ? (this.#pins[axis.key] ?? []).includes?.(o.key)
              : (this.#pins[axis.key] ?? "") === o.key,
            isDefault: !axis.multi && !!axis.default && axis.default === o.key,
            empty: !Object.keys(o.merge ?? {}).length && !(o.items ?? []).length,
          };
        }),
      };
    });

    const budgetAxis = sys.menu?.budgetAxis;
    context.hasMenu = !!(sys.menu?.rows ?? []).length;
    context.menuNote = context.hasMenu
      ? game.i18n.format("ACKS-LIB.template.menuNote", { n: sys.menu.rows.length, axis: budgetAxis || "?" })
      : "";

    context.biographyHTML = await enrichFor(this.actor, sys.details?.biography);
    return context;
  }

  /**
   * The actor's own image at the head of the sheet. Core's default image counts
   * as none: the sheet then draws an empty box that is the same image control,
   * tipped with the page the import recorded when there is one. Choosing a
   * variant never reaches it.
   */
  #picture() {
    const img = this.actor.img;
    const none = !img || img === this.actor.constructor.getDefaultArtwork?.(this.actor._source)?.img;
    const change = game.i18n.localize("ACKS-LIB.template.pictureChange");
    const cite = templateCite(this.actor.getFlag(MODULE_ID, "cookbook"));
    return {
      src: img || CONST.DEFAULT_TOKEN,
      none,
      alt: game.i18n.localize(none ? "ACKS-LIB.template.pictureNone" : "ACKS-LIB.template.picture"),
      tip: [this.isEditable ? change : "", none ? cite : ""].filter(Boolean).join(" · "),
    };
  }

  /** @override — record pin changes; they are UI state, not document fields. */
  async _onRender(context, options) {
    await super._onRender(context, options);
    // Core disables a read-only document's form controls. Picking, the base and Generate write nothing to the template, so a seat that may create an actor keeps them live.
    if (this.#canCreate && !this.isEditable) {
      for (const el of this.element.querySelectorAll("select.acks-lib-template-pin, input.acks-lib-template-multi, [data-action='clearBase']")) el.disabled = false;
      const generate = this.element.querySelector("[data-action='generate']");
      if (generate && !this.actor.system.isStub) generate.disabled = false;
    }
    // The picture is an img, which has no key activation of its own.
    this.element.querySelector("img.picture-img")?.addEventListener("keydown", (ev) => {
      if (!this.isEditable || (ev.key !== "Enter" && ev.key !== " ")) return;
      ev.preventDefault();
      ev.currentTarget.click();
    });
    for (const sel of this.element.querySelectorAll("select.acks-lib-template-pin")) {
      sel.addEventListener("change", (ev) => {
        const key = ev.currentTarget.dataset.axis;
        const value = ev.currentTarget.value;
        if (value) this.#pins[key] = value;
        else delete this.#pins[key];
        // Another axis's options may stand or fall with this pin, and a tick's
        // marking can follow any axis (the table says who carries a piece).
        const sys = this.actor.system;
        if ((sys.cells ?? []).some((c) => (c.by ?? []).includes(key)) || (sys.axes ?? []).some((a) => a.multi || a.bandsFrom?.by === key)) this.render();
      });
    }
    // Edit mode: an axis's Default select writes `system.axes[i].default`; empty clears it.
    for (const sel of this.element.querySelectorAll("select.acks-lib-template-default")) {
      sel.addEventListener("change", (ev) => this.#setDefault(ev.currentTarget.dataset.axis, ev.currentTarget.value));
    }
    // Multi-select axes pin an ARRAY of checked options (stacked add-ons).
    for (const box of this.element.querySelectorAll("input.acks-lib-template-multi")) {
      box.addEventListener("change", (ev) => {
        const key = ev.currentTarget.dataset.axis;
        const picked = [...this.element.querySelectorAll(`input.acks-lib-template-multi[data-axis="${key}"]:checked`)]
          .map((b) => b.value);
        if (picked.length) this.#pins[key] = picked;
        else delete this.#pins[key];
      });
    }
  }

  /** @override — a seat that may create an actor drops a base on it, though it cannot edit the template. */
  _canDragDrop(_selector) {
    return this.#canCreate || this.isEditable;
  }

  /** @override — the template takes an actor and nothing else: no item or effect is embedded in a generator. */
  async _onDropItem(_event, _item) {
    return null;
  }

  /** @override */
  async _onDropActiveEffect(_event, _effect) {
    return null;
  }

  /** Write one axis's default option (empty clears it) as a whole-array update, since a partial write would replace the array. */
  async #setDefault(axisKey, optionKey) {
    const axes = setAxisDefault(this.actor.system.toObject().axes, axisKey, optionKey);
    await this.actor.update({ "system.axes": axes });
    this.render();
  }

  /** @override — an actor dropped sets the base; in edit mode, onto an option row, it is captured into that option. */
  async _onDropActor(event, source) {
    if (!source || source.uuid === this.actor.uuid) return null;
    // In edit mode, dropping onto an OPTION row CAPTURES that actor as the
    // option's preset — the extensibility gesture: build/adjust an exemplar
    // actor however you like, then snapshot it as a variant.
    const optionRow = this.#editing && this.isEditable ? event.target?.closest?.("[data-axis-key][data-option-key]") : null;
    if (optionRow) {
      await this.#captureOption(optionRow.dataset.axisKey, optionRow.dataset.optionKey, source);
      return source;
    }
    this.#baseUuid = source.uuid;
    this.#baseName = source.name;
    ui.notifications.info(game.i18n.format("ACKS-LIB.template.baseSet", { name: source.name }));
    this.render();
    return source;
  }

  /** Snapshot an actor's whole sheet-facing state into one option's patches. */
  async #captureOption(axisKey, optionKey, source) {
    const axes = this.actor.system.toObject().axes;
    const option = axes.find((a) => a.key === axisKey)?.options?.find((o) => o.key === optionKey);
    if (!option) return;
    const flags = foundry.utils.deepClone(source.flags ?? {});
    delete flags.core;
    delete flags[MODULE_ID]?.generated; // a captured generation must not chain provenance
    const token = source.prototypeToken
      ? { width: source.prototypeToken.width, height: source.prototypeToken.height }
      : {};
    Object.assign(option, {
      merge: source.system.toObject(),
      items: source.items.map((i) => i.toObject()),
      flags,
      token,
      art: source.img ?? "",
    });
    // First capture into an otherwise-empty template adopts the source's type.
    const hasOther = axes.some((a) =>
      a.options.some((o) => o !== option && (Object.keys(o.merge ?? {}).length || (o.items ?? []).length))
    );
    const update = { "system.axes": axes };
    if (!hasOther) update["system.output.actorType"] = source.type;
    await this.actor.update(update);
    ui.notifications.info(game.i18n.format("ACKS-LIB.template.info.captured", { name: source.name, option: option.label || optionKey }));
    this.render();
  }

  static async #onClearBase() {
    this.#baseUuid = null;
    this.#baseName = "";
    this.render();
  }

  /* --- structure editing (GM extensibility: new families without import) --- */

  static #onEditToggle() {
    this.#editing = !this.#editing;
    this.render();
  }

  /** One-line text prompt via DialogV2; null on cancel. */
  static async #prompt(title, label, initial = "") {
    const esc = foundry.utils.escapeHTML;
    return foundry.applications.api.DialogV2.prompt({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title },
      content: `<label>${esc(label)} <input type="text" name="value" value="${esc(initial)}" autofocus /></label>`,
      ok: { callback: (event, button) => button.form.elements.value.value.trim() },
      rejectClose: false,
    });
  }

  static async #onAddAxis() {
    const label = await TemplateSheet.#prompt(
      game.i18n.localize("ACKS-LIB.template.addAxis"),
      game.i18n.localize("ACKS-LIB.template.axisName")
    );
    if (!label) return;
    const key = label.replace(/[^A-Za-z0-9]+/g, " ").trim().split(" ")
      .map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join("");
    const axes = this.actor.system.toObject().axes;
    if (axes.some((a) => a.key === key)) return ui.notifications.warn(game.i18n.localize("ACKS-LIB.template.warn.dupKey"));
    axes.push({ key, label, roll: "", derive: { from: "", max: null }, options: [] });
    await this.actor.update({ "system.axes": axes });
    this.render();
  }

  static async #onDeleteAxis(event, target) {
    const key = target.closest("[data-axis-key]")?.dataset.axisKey;
    const axes = this.actor.system.toObject().axes.filter((a) => a.key !== key);
    await this.actor.update({ "system.axes": axes });
    this.render();
  }

  static async #onAddOption(event, target) {
    const axisKey = target.closest("[data-axis-key]")?.dataset.axisKey;
    const label = await TemplateSheet.#prompt(
      game.i18n.localize("ACKS-LIB.template.addOption"),
      game.i18n.localize("ACKS-LIB.template.optionName")
    );
    if (!label) return;
    const key = label.replace(/[^A-Za-z0-9]+/g, " ").trim().split(" ")
      .map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join("");
    const axes = this.actor.system.toObject().axes;
    const axis = axes.find((a) => a.key === axisKey);
    if (!axis) return;
    if (axis.options.some((o) => o.key === key)) return ui.notifications.warn(game.i18n.localize("ACKS-LIB.template.warn.dupKey"));
    axis.options.push({
      key, label, nameLabel: null, rollMin: null, rollMax: null, menuBudget: null,
      art: "", merge: {}, items: [], html: "", flags: {}, token: {},
    });
    await this.actor.update({ "system.axes": axes });
    this.render();
  }

  static async #onDeleteOption(event, target) {
    const row = target.closest("[data-axis-key][data-option-key]");
    if (!row) return;
    const axes = removeAxisOption(this.actor.system.toObject().axes, row.dataset.axisKey, row.dataset.optionKey);
    await this.actor.update({ "system.axes": axes });
    this.render();
  }

  /** Make the one creature the picks name; every axis, tick and the base actor ride the same call. */
  static async #onGenerate() {
    if (this.actor.system.isStub || !this.#canCreate) return;
    const base = this.#baseUuid ? await fromUuid(this.#baseUuid) : null;
    const created = await generateFromTemplate(this.actor, { pins: this.#pins, base });
    if (!created) {
      return ui.notifications.warn(game.i18n.localize("ACKS-LIB.template.warn.rejected"));
    }
    ui.notifications.info(game.i18n.format("ACKS-LIB.template.info.generated", { name: created.name }));
    created.sheet?.render(true);
  }
}
