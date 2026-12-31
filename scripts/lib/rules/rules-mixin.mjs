// @ts-check
/* global game */
/**
 * A window that reads rules tables and writes nothing: an explanation, or a
 * procedure console. A window that stores something is a command and wraps it
 * with `RuleSet.command` instead.
 *
 * Every such window opens at once with its real layout and learns which tables
 * it waits on from the reads it is refused or misses. Each instance wraps its
 * most-derived prepare, configure, listener and render methods: a part whose
 * build was refused a pending table, or read one, draws as a greyed outline
 * (`rules-pending-part.hbs`, inert), its documents load, and it fills alone when
 * they land. A table the window's own render, first-render or listener methods
 * read pending (or are refused) makes the whole window wait on it: the refusal
 * is caught there, the window is `busy`, and it redraws when the load lands. A window declares `static RULE_PARTS` (`{partId: [loadable]}`, or
 * `_ruleParts()` where it depends on state) only for a wait that is not a
 * table, and builds such a part in `_prepareRulesPart(partId, context)`, which
 * runs once the part is not an outline. A part whose build throws
 * `TableNotImported` (a table absent or failed) draws as the not-imported line
 * (`rules-failed-part.hbs`); every part does where `_prepareContext` throws it.
 * `static RULE_SETS` (or `_ruleSets()`) is
 * a prefetch no render awaits. A press inside the window content is refused
 * while the window is `busy`. `PartWaits` holds the waiting.
 */
import { unlessLoading } from "./loadable.mjs";
import { isFailed, isOutline, PartWaits } from "./part-waits.mjs";

/** @typedef {import("./rule-set.mjs").RulePart} RulePart */
/** @typedef {import("./rule-set.mjs").Command} Command */
/** @typedef {(this: unknown, event: PointerEvent, target: HTMLElement) => Promise<void>} Press */
/** @typedef {foundry.applications.api.ApplicationV2.RenderContext & import("./part-waits.mjs").RulesFields} RulesContext */
/** @typedef {foundry.applications.api.HandlebarsApplicationMixin.RenderOptions} RulesRenderOptions */

/**
 * What a window gains from the mixin, as methods a window overrides. `_prepareContext` is left out on purpose: the window's own context type stays the base class's (an actor sheet's keeps its document fields), and the mixin adds its fields to what the base answers.
 * @typedef {{
 *   _ruleSets(): import("./rule-set.mjs").RuleSet[],
 *   _ruleParts(): Record<string, RulePart[]>,
 *   busy: boolean,
 *   rulesDrawn(): Promise<boolean>,
 *   _refuseWhileBusy(handler: Command): Press,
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
 * Make what stands in place of a tab page a tab page too, so a page that waits or failed never shows under another tab.
 * @param {{tabGroups: Record<string, string | null>, constructor: object}} app
 * @param {string} partId a page's part has its tab's id
 * @param {HTMLElement} element
 */
function standAsPage(app, partId, element) {
  const groups = /** @type {{TABS?: Record<string, {tabs: {id: string}[]}>}} */ (app.constructor).TABS ?? {};
  const group = Object.keys(groups).find((name) => groups[name]?.tabs.some((tab) => tab.id === partId));
  if (!group) return;
  Object.assign(element.dataset, { group, tab: partId });
  element.classList.add("tab");
  element.classList.toggle("active", app.tabGroups[group] === partId);
}

/**
 * Leave out of a draw of named parts those the window has gone without since it was asked for. A name no window of the class has is left for Foundry to report.
 * @template T
 * @param {{PARTS?: object}} cls
 * @param {RulesRenderOptions} options
 * @param {T & object} parts what the window has now
 * @returns {T & object} the same
 */
function stillAsked({ PARTS = {} }, options, parts) {
  if (Array.isArray(options.parts)) options.parts = options.parts.filter((id) => Object.hasOwn(parts, id) || !Object.hasOwn(PARTS, id));
  return parts;
}

/** The element of a window a press is refused inside while the window is busy: the header's controls are not. */
const CONTENT = ".window-content";

/**
 * A press that is refused with the window's notice while it is busy when its target sits in the window content, and otherwise runs `handler`.
 * @param {() => boolean} busy
 * @param {Command} handler
 * @returns {Press}
 */
function pressInContent(busy, handler) {
  /**
   * @this {unknown}
   * @param {unknown[]} args
   * @returns {Promise<unknown>}
   */
  async function runHandler(...args) {
    /** @type {unknown} */
    const outcome = await Reflect.apply(handler, this, args);
    return outcome;
  }
  const refusing = unlessLoading(busy, runHandler);
  /**
   * @this {unknown}
   * @param {PointerEvent} event
   * @param {HTMLElement} target
   * @returns {Promise<void>}
   */
  return async function press(event, target) {
    const inContent = target.closest(CONTENT) !== null;
    await Reflect.apply(inContent ? refusing : handler, this, [event, target]);
  };
}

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
     * The `RuleSet`s of every window of the class, loaded at each render and not awaited; an instance with state overrides `_ruleSets()` instead.
     * @type {import("./rule-set.mjs").RuleSet[]}
     */
    static RULE_SETS = [];

    /**
     * What each part waits on that is not a table, by part id; a part not named draws from stored data.
     * @type {Record<string, RulePart[]>}
     */
    static RULE_PARTS = {};

    /**
     * The settle a window with its own figure sets.
     * @type {number | undefined}
     */
    static RULES_SETTLE_MS;

    #waits = this.#wire(new PartWaits({
      sets: () => this._ruleSets(),
      parts: () => this._ruleParts(),
      elements: () => this.parts,
      rendered: () => this.rendered,
      draw: (parts) => {
        this.#draw(parts);
      },
      settleMs: () => /** @type {typeof RulesApplication} */ (this.constructor).RULES_SETTLE_MS,
      localize: (key) => game.i18n.localize(key),
    }));

    /**
     * The first-render arguments held back while the window is only outlines, or its first render was refused; the next render that draws a real part runs it.
     * @type {{context: foundry.applications.api.ApplicationV2.RenderContext, options: RulesRenderOptions} | null}
     */
    #deferred = null;

    /**
     * Give the instance its own copy of each most-derived method a discovery has to bracket, which calls the prototype's: the build, its configuration, its listeners and its render hooks.
     * @param {PartWaits} waits
     * @returns {PartWaits} the same
     */
    #wire(waits) {
      const proto = /** @type {RulesApplication} */ (Reflect.getPrototypeOf(this));
      const { _prepareContext, _preparePartContext, _configureRenderParts, _attachPartListeners, _onRender, _onFirstRender } = proto;
      /** @param {RulesRenderOptions} options */
      this._configureRenderParts = (options) => waits.configure(stillAsked(/** @type {{PARTS?: object}} */ (this.constructor), options, _configureRenderParts.call(this, options)));
      /** @param {foundry.applications.api.ApplicationV2.RenderOptions & RulesRenderOptions} options */
      this._prepareContext = (options) => waits.buildContext(options.parts, () => _prepareContext.call(this, options), {});
      /**
       * @param {string} partId
       * @param {foundry.applications.api.ApplicationV2.RenderContext} context
       * @param {RulesRenderOptions} options
       */
      this._preparePartContext = (partId, context, options) => waits.buildPart(partId, () => _preparePartContext.call(this, partId, context, options), context);
      /**
       * @param {string} partId
       * @param {HTMLElement} element
       * @param {RulesRenderOptions} options
       */
      this._attachPartListeners = (partId, element, options) => {
        if (isOutline(element) || isFailed(element)) standAsPage(this, partId, element);
        else {
          waits.bindNow(() => {
            _attachPartListeners.call(this, partId, element, options);
          });
        }
      };
      /**
       * @param {foundry.applications.api.ApplicationV2.RenderContext} context
       * @param {RulesRenderOptions} options
       */
      this._onFirstRender = async (context, options) => {
        waits.watch();
        const refused = waits.drawsReal(options.parts) && await waits.bind(() => _onFirstRender.call(this, context, options));
        if (refused || !waits.drawsReal(options.parts)) this.#deferred = { context, options };
      };
      /**
       * @param {RulesContext} context
       * @param {RulesRenderOptions} options
       */
      this._onRender = async (context, options) => {
        if (waits.mark(options.parts)) {
          const held = this.#deferred;
          this.#deferred = null;
          if (held && await waits.bind(() => _onFirstRender.call(this, held.context, held.options))) this.#deferred = held;
          await waits.bind(() => _onRender.call(this, context, options));
        }
        waits.tell(true);
      };
      return waits;
    }

    /**
     * Refuse a press inside the window content while the window is busy.
     * @override
     * @param {foundry.applications.api.ApplicationV2.Configuration} options
     */
    _initializeApplicationOptions(options) {
      const configured = super._initializeApplicationOptions(options);
      for (const [name, entry] of Object.entries(configured.actions)) {
        configured.actions[name] = typeof entry === "function" ? this._refuseWhileBusy(entry) : { ...entry, handler: this._refuseWhileBusy(entry.handler) };
      }
      return configured;
    }

    /**
     * `handler` as an action whose press inside the window content is refused while the window is busy. A window that wraps a handler in a wait of its own applies this last, so the refusal comes before the wait.
     * @param {Command} handler
     * @returns {Press}
     */
    _refuseWhileBusy(handler) {
      return pressInContent(() => this.busy, handler);
    }

    /** Whether the window is waiting: an outline is shown or a wait is loading. */
    get busy() {
      return this.#waits.busy();
    }

    /**
     * Wait, once rendered, until the window draws its own parts and takes presses: before that an outline may stand in their place, with no tab to turn to.
     * @returns {Promise<boolean>} false where it closed first
     */
    rulesDrawn() {
      return this.#waits.whole();
    }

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
     * The sets this window prefetches.
     * @returns {import("./rule-set.mjs").RuleSet[]}
     */
    _ruleSets() {
      return /** @type {typeof RulesApplication} */ (this.constructor).RULE_SETS;
    }

    /**
     * What each part waits on that is not a table, by part id.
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
     * Build one part's context once it is not an outline; a window overrides this. The shared context already holds what the window read from stored data.
     * @param {string} _partId
     * @param {foundry.applications.api.ApplicationV2.RenderContext} context
     * @returns {Promise<foundry.applications.api.ApplicationV2.RenderContext>}
     */
    _prepareRulesPart(_partId, context) {
      return Promise.resolve(context);
    }

    /**
     * @override
     * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
     * @returns {Promise<RulesContext>}
     */
    async _prepareContext(options) {
      this.#waits.begin();
      const context = /** @type {RulesContext} */ (await super._prepareContext(options));
      this.#waits.describe(context);
      return context;
    }

    /**
     * A part that is not an outline is built by `_prepareRulesPart`.
     * @override
     * @param {string} partId
     * @param {foundry.applications.api.ApplicationV2.RenderContext} context
     * @param {RulesRenderOptions} options
     */
    async _preparePartContext(partId, context, options) {
      const shared = await super._preparePartContext(partId, context, options);
      return this.#waits.built(partId) ? this._prepareRulesPart(partId, shared) : shared;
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
