/* global game, ui, foundry, Roll */
/**
 * The shared Throw Dialog: one ApplicationV2 dialog parameterized by a throw
 * definition of the `throws` ruledata document (`data/throws-data.mjs`), with:
 *
 *  - dynamic modifiers: effect-derived rows injected at open time via
 *    `context.dynamicModifiers` (built by effects.mjs from the actor's
 *    proficiency/power Active Effects);
 *  - secret throws: whispered to GMs;
 *  - natural-roll clamps by OUTCOME (an outcome table's `naturalClamps`);
 *  - an imported outcome table and per-step or checkbox figures handed in by
 *    the opener where the definition carries none (`context.outcomes`,
 *    `stepValues`).
 *
 * Modifier kinds: "auto" (derived, locked until the unlock press) and "situational"
 * (the user ticks what applies). Controls: checkbox / stepper / select.
 * A free "misc" field is always present; a live total updates on change.
 */
import { MODULE_ID } from "../constants.mjs";
import { getThrowDef, getTable } from "../rules/tables.mjs";
import { outcomeFromTable } from "../rules/bulk-offer.mjs";
import { postThrowCard } from "../chat/cards.mjs";
import { mayEditThrows } from "../../lib/throw-dialog.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

/**
 * A henchman throw (loyalty, morale, or a hiring reaction) with every modifier
 * itemized and the situational ones offered as toggles, so the Judge sees what
 * the number is made of before committing it.
 */
export class ThrowDialog extends HandlebarsApplicationMixin(ApplicationV2) {
  /**
   * @param {object} options
   * @param {string} options.throwId - a throw of the `throws` ruledata document
   * @param {object} [options.context]
   *   { title?, derived?: {deriveKey: value}, dynamicModifiers?: [],
   *     speaker?, actor?, secretOverride?: boolean, infoText?,
   *     disabledOptions?: {modId: [optionId]}, optionLabels?: {modId: {optionId: text}},
   *     optionValues?: {modId: {optionId: number}}, outcomes?: object, stepValues?: {modId: number}, figureTips?: {modId: string},
   *     onResolve?: (result) => void }
   *   `outcomes` is an outcome table (`outcomeFromTable`'s shape) the caller
   *   read from an import, used in place of the definition's `outcomeTable`;
   *   `stepValues` gives a stepper's per-step figure, or a checkbox's figure,
   *   where the definition carries none. A control with no figure from
   *   either adds nothing. `optionValues` gives a select option's figure where
   *   the definition carries none; such an option the caller gave none stays
   *   disabled and shows no figure. `figureTips` gives a control's figure its
   *   provenance tooltip.
   */
  constructor({ throwId, context = {}, ...options } = {}) {
    super(options);
    this.throwId = throwId;
    this.context = context;
    this.def = getThrowDef("throws", throwId);
  }

  static DEFAULT_OPTIONS = {
    id: "acks-henchmen-throw-{id}",
    tag: "form",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "throw-dialog", "acks-extras-win--prompt"],
    window: { resizable: true, contentClasses: ["standard-form"] },
    form: {
      handler: ThrowDialog.#onSubmit,
      closeOnSubmit: true,
    },
    actions: { unlockAuto: ThrowDialog.#onUnlockAuto },
  };

  static PARTS = {
    form: { template: `modules/${MODULE_ID}/templates/henchmen/throw-dialog.hbs` },
  };

  get isSecret() {
    return this.context.secretOverride ?? this.def.secret ?? false;
  }

  /** Static def modifiers + dynamic effect-derived ones. */
  get allModifiers() {
    return [...this.def.modifiers, ...(this.context.dynamicModifiers ?? [])];
  }

  /** @override */
  get title() {
    const base = game.i18n.localize(this.def.label);
    return this.context.title ? `${base} — ${this.context.title}` : base;
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const derived = this.context.derived ?? {};
    context.formula = this.def.formula;
    context.secret = this.isSecret;
    context.modifiers = this.allModifiers.map((m) => {
      const hasDerived = m.derive != null && derived[m.derive] !== undefined;
      const isDynamic = m.dynamicInitial !== undefined;
      const initial = hasDerived ? derived[m.derive] : isDynamic ? m.dynamicInitial : this.#defaultValue(m);
      return {
        ...m,
        ...(m.control === "stepper" ? { valuePerStep: this.context.stepValues?.[m.id] ?? m.valuePerStep } : {}),
        ...(m.control === "checkbox" ? this.#checkboxShown(m) : {}),
        figureTip: this.context.figureTips?.[m.id] ?? "",
        labelText: m.label?.startsWith?.("ACKS-HENCHMEN.") ? game.i18n.localize(m.label) : m.label,
        hintText: m.hint?.startsWith?.("ACKS-HENCHMEN.") ? game.i18n.localize(m.hint) : (m.hint ?? ""),
        locked: (m.kind === "auto" && hasDerived) || m.dynamicLocked === true,
        sourceTooltip: hasDerived ? game.i18n.format("ACKS-HENCHMEN.throwUi.derivedFrom", { key: m.derive }) : "",
        initial,
        isCheckbox: m.control === "checkbox",
        isStepper: m.control === "stepper",
        isSelect: m.control === "select",
        options: (m.options ?? []).map((o) => {
          const figure = this.context.optionValues?.[m.id]?.[o.id] ?? o.value;
          const hasFigure = typeof figure === "number" && Number.isFinite(figure);
          return {
            ...o,
            value: hasFigure ? figure : "",
            hasFigure,
            labelText:
              this.context.optionLabels?.[m.id]?.[o.id]
              ?? (o.label?.startsWith?.("ACKS-HENCHMEN.") ? game.i18n.localize(o.label) : o.label),
            selected: hasFigure && figure === initial,
            disabled: !hasFigure || (this.context.disabledOptions?.[m.id] ?? []).includes(o.id),
          };
        }),
      };
    });
    context.infoText = this.context.infoText ?? "";
    context.total = this.#formatTotal(this.#computeTotal(this.element));
    return context;
  }

  /** A checkbox's figure: the opener's `stepValues` entry, else the definition's own; null when neither holds a number. */
  #checkboxFigure(m) {
    const raw = this.context.stepValues?.[m.id] ?? m.value;
    if (raw === undefined || raw === null || raw === "") return null;
    const figure = Number(raw);
    return Number.isFinite(figure) ? figure : null;
  }

  /** A checkbox's figure as shown: signed, or a dash where it has none. */
  #checkboxShown(m) {
    const value = this.#checkboxFigure(m);
    return { value, valueText: value === null ? "—" : value >= 0 ? `+${value}` : String(value) };
  }

  #defaultValue(m) {
    if (m.control === "checkbox") return false;
    if (m.control === "select") return m.options?.find((o) => typeof o.value === "number")?.value ?? 0;
    return 0;
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#refreshTotal();
  }

  /**
   * The root outlives every redraw, so it is listened to once.
   * @override
   */
  _attachFrameListeners() {
    super._attachFrameListeners();
    for (const type of ["change", "input"]) this.element.addEventListener(type, () => this.#refreshTotal());
  }

  #refreshTotal() {
    const el = this.element?.querySelector("[data-throw-total]");
    if (el) el.textContent = this.#formatTotal(this.#computeTotal(this.element));
  }

  #computeTotal(root) {
    const parts = [];
    if (!root) return { total: 0, parts };
    for (const m of this.allModifiers) {
      const input = root.querySelector(`[name="mod.${m.id}"]`);
      if (!input) continue;
      let value = 0;
      if (m.control === "checkbox") value = input.checked ? (this.#checkboxFigure(m) ?? 0) : 0;
      else if (m.control === "stepper") {
        const perStep = Number(this.context.stepValues?.[m.id] ?? m.valuePerStep);
        value = Number.isFinite(perStep) ? (parseInt(input.value, 10) || 0) * perStep : 0;
      } else if (m.control === "select") value = parseInt(input.value, 10) || 0;
      if (value !== 0) {
        const label = m.label?.startsWith?.("ACKS-HENCHMEN.") ? game.i18n.localize(m.label) : m.label;
        parts.push({ id: m.id, label, value });
      }
    }
    const misc = parseInt(root.querySelector('[name="mod.misc"]')?.value, 10) || 0;
    if (misc !== 0) parts.push({ id: "misc", label: game.i18n.localize("ACKS-HENCHMEN.throwUi.misc"), value: misc });
    return { total: parts.reduce((s, p) => s + p.value, 0), parts };
  }

  #formatTotal({ total }) {
    return total >= 0 ? `+${total}` : `${total}`;
  }

  /** Unlock the worked-out controls and the disabled options, for a seat that may change a throw. */
  static #onUnlockAuto(_event, _target) {
    if (!mayEditThrows(game.user)) return;
    this.element.querySelectorAll("[data-locked]").forEach((el) => (el.disabled = false));
    this.element.querySelectorAll("option[disabled]").forEach((el) => (el.disabled = false));
  }

  /** Resolve the throw: roll, clamp, look up the outcome, post the card. */
  static async #onSubmit(_event, _form, _formData) {
    const { total, parts } = this.#computeTotal(this.element);
    const roll = await new Roll(`${this.def.formula} + (${total})`).evaluate();
    const natural = roll.dice[0]?.total ?? roll.total - total;
    const outcome = this.#resolveOutcome(natural, roll.total);
    const result = { throwId: this.throwId, natural, modifier: total, total: roll.total, parts, outcome };
    await postThrowCard({
      def: this.def,
      throwId: this.throwId,
      title: this.title,
      roll,
      natural,
      parts,
      total,
      outcome,
      secret: this.isSecret,
      speaker: this.context.speaker,
      actor: this.context.actor,
    });
    await this.context.onResolve?.(result);
    return result;
  }

  /** The outcome this throw's table gives the roll (`outcomeFromTable`, natural clamps included). */
  #resolveOutcome(natural, adjusted) {
    if (this.context.outcomes) return outcomeFromTable(this.context.outcomes, natural, adjusted);
    if (!this.def.outcomeTable) return null;
    return outcomeFromTable(getTable("throws", this.def.outcomeTable), natural, adjusted);
  }
}

/**
 * Open a throw dialog.
 * @param {string} throwId
 * @param {object} [context] - see ThrowDialog constructor
 * @returns {ThrowDialog}
 */
export function openThrowDialog(throwId, context = {}) {
  const dialog = new ThrowDialog({ throwId, context });
  dialog.render(true);
  return dialog;
}
