// @ts-check
/**
 * A window that loads its rules tables when it opens and writes nothing: an
 * explanation, or a procedure console. A window that stores something is a
 * command and wraps it with `RuleSet.command` instead. The window's sets are
 * `static RULE_SETS` (an array of `RuleSet`), or an instance `_ruleSets()` where
 * they depend on state. `_prepareContext` awaits each set's load before the
 * window builds its context and adds `rulesUnloaded` (the sets not in hand, as
 * `{set, docIds}`) for the template to say so. While the window is rendered, a
 * change of a document of its sets draws it once more, a burst coalesced, and
 * the subscription ends when it closes.
 */
import { onTablesChanged } from "../tables.mjs";

/** How long a burst of table changes settles before the one render, in milliseconds. A window sets `static RULES_SETTLE_MS` to change it. */
export const RULES_SETTLE_MS = 60;

/**
 * Add the rules wait and redraw to a window. `Base` is a
 * `HandlebarsApplicationMixin` over an ApplicationV2.
 * @template {import("../picks.mjs").HandlebarsBase} TBase
 * @param {TBase} Base
 */
export function RulesMixin(Base) {
  return class RulesApplication extends Base {
    /**
     * The `RuleSet`s of every window of the class; an instance with state overrides `_ruleSets()` instead.
     * @type {import("./rule-set.mjs").RuleSet[]}
     */
    static RULE_SETS = [];

    /**
     * The settle a window with its own figure sets.
     * @type {number | undefined}
     */
    static RULES_SETTLE_MS;

    /**
     * Ends the `onTablesChanged` subscription while the window is open.
     * @type {(() => boolean) | null}
     */
    #unsubscribe = null;

    /**
     * The timer of the coalesced redraw.
     * @type {ReturnType<typeof setTimeout> | null}
     */
    #timer = null;

    /** Whether the window's own load is running: a change landing in it is already in the context that follows. */
    #loading = false;

    /**
     * The sets this window reads.
     * @returns {import("./rule-set.mjs").RuleSet[]}
     */
    _ruleSets() {
      return /** @type {typeof RulesApplication} */ (this.constructor).RULE_SETS;
    }

    /**
     * @override
     * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
     */
    async _prepareContext(options) {
      const sets = this._ruleSets();
      this.#loading = true;
      try {
        await Promise.all(sets.map((set) => set.load()));
      } finally {
        this.#loading = false;
      }
      const context = /** @type {foundry.applications.api.ApplicationV2.RenderContext & {rulesUnloaded?: {set: import("./rule-set.mjs").RuleSet, docIds: string[]}[]}} */ (
        await super._prepareContext(options)
      );
      context.rulesUnloaded = sets.filter((set) => !set.inHand()).map((set) => ({ set, docIds: set.missing() }));
      return context;
    }

    /** Draw once more after a burst of changes settles, while the window is open. */
    #soon() {
      if (this.#timer) return;
      this.#timer = setTimeout(() => {
        this.#timer = null;
        if (!this.rendered) return;
        Promise.resolve(this.render()).catch((/** @type {unknown} */ error) => {
          console.error("acks-extras | a rules window could not redraw", error);
        });
      }, /** @type {typeof RulesApplication} */ (this.constructor).RULES_SETTLE_MS ?? RULES_SETTLE_MS);
    }

    /**
     * @override
     * @param {foundry.applications.api.ApplicationV2.RenderContext} context
     * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
     */
    async _onFirstRender(context, options) {
      await super._onFirstRender(context, options);
      this.#unsubscribe ??= onTablesChanged((docId) => {
        if (!this.#loading && this._ruleSets().some((set) => set.includes(docId))) this.#soon();
      });
    }

    /**
     * @override
     * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
     */
    async _onClose(options) {
      this.#unsubscribe?.();
      this.#unsubscribe = null;
      if (this.#timer) clearTimeout(this.#timer);
      this.#timer = null;
      await super._onClose(options);
    }
  };
}
