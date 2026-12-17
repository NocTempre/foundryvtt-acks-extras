// @ts-check
/* global game */
/**
 * A window that reads rules tables and writes nothing: an explanation, or a
 * procedure console. A window that stores something is a command and wraps it
 * with `RuleSet.command` instead.
 *
 * A window that declares `static RULE_PARTS` (`{partId: [RuleSet | loadable]}`,
 * or `_ruleParts()` where it depends on state) opens at once with its real
 * layout: a part that waits on nothing draws from stored data, and a part whose
 * waits are not settled draws as a greyed outline (`rules-pending-part.hbs`,
 * inert) while its loads run, then fills alone when they land. The window builds
 * such a part in `_prepareRulesPart(partId, context)`, which runs only once the
 * part's waits are settled. A window that declares only `static RULE_SETS` (or
 * `_ruleSets()`) keeps the whole-window wait: its sets load before its first
 * frame and `rulesUnloaded` names the ones that did not. `PartWaits` holds the
 * waiting.
 */
import { PartWaits } from "./part-waits.mjs";

/** @typedef {import("./rule-set.mjs").RulePart} RulePart */
/** @typedef {foundry.applications.api.ApplicationV2.RenderContext & import("./part-waits.mjs").RulesFields} RulesContext */
/** @typedef {foundry.applications.api.HandlebarsApplicationMixin.RenderOptions} RulesRenderOptions */

/**
 * What a window gains from the mixin, as methods a window overrides. `_prepareContext` is left out on purpose: the window's own context type stays the base class's (an actor sheet's keeps its document fields), and the mixin adds its fields to what the base answers.
 * @typedef {{
 *   _ruleSets(): import("./rule-set.mjs").RuleSet[],
 *   _ruleParts(): Record<string, RulePart[]>,
 *   _rulesShared: <T>(memo: import("./render-memo.mjs").RenderMemo<T>, compute: () => T) => T,
 *   _prepareRulesPart(partId: string, context: foundry.applications.api.ApplicationV2.RenderContext): Promise<foundry.applications.api.ApplicationV2.RenderContext>,
 * }} RulesWindow
 */

/**
 * The statics of a rules window.
 * @typedef {object} RulesStatics
 * @property {import("./rule-set.mjs").RuleSet[]} RULE_SETS
 * @property {Record<string, RulePart[]>} RULE_PARTS
 * @property {number | undefined} RULES_SETTLE_MS
 */

/**
 * Add the rules wait and redraw to a window. `Base` is a
 * `HandlebarsApplicationMixin` over an ApplicationV2.
 * @template {import("../picks.mjs").HandlebarsBase} TBase
 * @param {TBase} Base
 * @returns {TBase & RulesStatics & (new (...args: ConstructorParameters<import("../picks.mjs").HandlebarsBase>) => RulesWindow)}
 */
export function RulesMixin(Base) {
  return class RulesApplication extends Base {
    /**
     * The `RuleSet`s of every window of the class, which a window with no `RULE_PARTS` waits on whole; an instance with state overrides `_ruleSets()` instead.
     * @type {import("./rule-set.mjs").RuleSet[]}
     */
    static RULE_SETS = [];

    /**
     * What each part of the window waits on, by part id; a part not named draws from stored data.
     * @type {Record<string, RulePart[]>}
     */
    static RULE_PARTS = {};

    /**
     * The settle a window with its own figure sets.
     * @type {number | undefined}
     */
    static RULES_SETTLE_MS;

    #waits = new PartWaits({
      name: this.constructor.name,
      sets: () => this._ruleSets(),
      parts: () => this._ruleParts(),
      elements: () => this.parts,
      rendered: () => this.rendered,
      draw: (parts) => {
        this.#draw(parts);
      },
      settleMs: () => /** @type {typeof RulesApplication} */ (this.constructor).RULES_SETTLE_MS,
      localize: (key) => game.i18n.localize(key),
    });

    /**
     * The first-render arguments held back while the window is only outlines.
     * @type {{context: foundry.applications.api.ApplicationV2.RenderContext, options: RulesRenderOptions} | null}
     */
    #deferred = null;

    /**
     * Render the parts a landing filled, or the whole window.
     * @param {string[] | null} parts
     */
    #draw(parts) {
      Promise.resolve(this.render(parts ? { parts } : {})).catch((/** @type {unknown} */ error) => {
        console.error("acks-extras | a rules window could not redraw", error);
      });
    }

    /**
     * The sets this window waits on whole.
     * @returns {import("./rule-set.mjs").RuleSet[]}
     */
    _ruleSets() {
      return /** @type {typeof RulesApplication} */ (this.constructor).RULE_SETS;
    }

    /**
     * What each part waits on, by part id.
     * @returns {Record<string, RulePart[]>}
     */
    _ruleParts() {
      return /** @type {typeof RulesApplication} */ (this.constructor).RULE_PARTS;
    }

    /**
     * A value two parts of one render share, built once for the render.
     * @template T
     * @param {import("./render-memo.mjs").RenderMemo<T>} memo
     * @param {() => T} compute
     * @returns {T}
     */
    _rulesShared(memo, compute) {
      return memo.get(this.#waits.serial, compute);
    }

    /**
     * Build one part's context once its waits are settled; a window overrides this. The shared context already holds what the window read from stored data.
     * @param {string} _partId
     * @param {foundry.applications.api.ApplicationV2.RenderContext} context
     * @returns {Promise<foundry.applications.api.ApplicationV2.RenderContext>}
     */
    _prepareRulesPart(_partId, context) {
      return Promise.resolve(context);
    }

    /**
     * Draw a part that is not settled as the outline.
     * @override
     * @param {RulesRenderOptions} options
     */
    _configureRenderParts(options) {
      return this.#waits.outline(super._configureRenderParts(options));
    }

    /**
     * @override
     * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
     * @returns {Promise<RulesContext>}
     */
    async _prepareContext(options) {
      await this.#waits.begin();
      const context = /** @type {RulesContext} */ (await super._prepareContext(options));
      this.#waits.describe(context);
      return context;
    }

    /**
     * A part whose waits are settled is built by `_prepareRulesPart`; an outline gets the shared context as it is.
     * @override
     * @param {string} partId
     * @param {foundry.applications.api.ApplicationV2.RenderContext} context
     * @param {RulesRenderOptions} options
     */
    async _preparePartContext(partId, context, options) {
      const shared = await super._preparePartContext(partId, context, options);
      return this.#waits.built(partId) ? this.#waits.census(partId, () => this._prepareRulesPart(partId, shared)) : shared;
    }

    /**
     * Follow the tables, and hold the first-render hook back while the window is only outlines.
     * @override
     * @param {foundry.applications.api.ApplicationV2.RenderContext} context
     * @param {RulesRenderOptions} options
     */
    async _onFirstRender(context, options) {
      this.#waits.watch();
      if (this.#waits.outlinesOnly(options.parts)) this.#deferred = { context, options };
      else await super._onFirstRender(context, options);
    }

    /**
     * Grey the outlines and run the held first-render hook once a part is real.
     * @override
     * @param {RulesContext} context
     * @param {RulesRenderOptions} options
     */
    async _onRender(context, options) {
      await super._onRender(context, options);
      const held = this.#deferred;
      if (!this.#waits.mark(options.parts) || !held) return;
      this.#deferred = null;
      await super._onFirstRender(held.context, held.options);
    }

    /**
     * @override
     * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
     */
    async _onClose(options) {
      this.#waits.close();
      this.#deferred = null;
      await super._onClose(options);
    }
  };
}
