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
 * frame and `rulesUnloaded` names the ones that did not.
 *
 * While the window is rendered, a change of a document its parts name draws
 * those parts once more, a burst coalesced, and the subscription ends when it
 * closes.
 */
import { MODULE_ID } from "../constants.mjs";
import { missedEntries, onTablesChanged } from "../tables.mjs";

/** How long a burst of table changes settles before the one render, in milliseconds. A window sets `static RULES_SETTLE_MS` to change it. */
export const RULES_SETTLE_MS = 60;

/** The template a part draws from while its waits run. */
export const RULES_PENDING_TEMPLATE = `modules/${MODULE_ID}/templates/lib/rules-pending-part.hbs`;

/** The class on a part's element while its waits run. */
export const RULES_PENDING_CLASS = "acks-extras-rules-pending";

/** @typedef {import("./rule-set.mjs").RulePart} RulePart */
/** @typedef {{set: RulePart, docIds: string[]}} RulesUnloaded */
/** @typedef {foundry.applications.api.ApplicationV2.RenderContext & {rulesPending: string[], rulesUnloaded: RulesUnloaded[], rulesNotImported?: string}} RulesContext */
/** @typedef {foundry.applications.api.ApplicationV2.RenderOptions & {parts?: string[]}} RulesRenderOptions */

/** `"<class>\0<part>\0<doc>\0<site>"` of every undeclared read reported, so one is logged once per session. */
const _reported = new Set();

/**
 * A value two parts of one render share, built once for the render. A window
 * holds one per shared piece of work and reads it with `_rulesRender`.
 * @template T
 */
export class RenderMemo {
  /**
   * @type {{serial: number, value: T} | null}
   */
  #held = null;

  /**
   * The value of render `serial`, built by `compute` the first time it is asked for in that render.
   * @param {number} serial the window's `_rulesRender`
   * @param {() => T} compute
   * @returns {T}
   */
  get(serial, compute) {
    if (this.#held?.serial !== serial) this.#held = { serial, value: compute() };
    return this.#held.value;
  }
}

/**
 * Every missed read counted so far, by document, table and call site.
 * @returns {Map<string, number>}
 */
function missedCounts() {
  return new Map(missedEntries().map((entry) => [`${entry.docId}\0${entry.tableId}\0${entry.site}`, entry.count]));
}

/**
 * Add the rules wait and redraw to a window. `Base` is a
 * `HandlebarsApplicationMixin` over an ApplicationV2.
 * @template {import("../picks.mjs").HandlebarsBase} TBase
 * @param {TBase} Base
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

    /** Whether the whole-window wait is running: a change landing in it is already in the context that follows. */
    #loading = false;

    /** How many contexts have been prepared: the render a `RenderMemo` answers for. */
    #serial = 0;

    /**
     * The parts the render being configured draws as an outline, read where its templates are chosen.
     * @type {Set<string>}
     */
    #renderPending = new Set();

    /**
     * The parts whose element in the window is an outline now.
     * @type {Set<string>}
     */
    #shownPending = new Set();

    /**
     * The documents that changed since the last landing.
     * @type {Set<string>}
     */
    #dirty = new Set();

    /**
     * The waits a landing is already subscribed to.
     * @type {Set<RulePart>}
     */
    #awaiting = new Set();

    /**
     * The first-render arguments held back while the window is only outlines.
     * @type {{context: foundry.applications.api.ApplicationV2.RenderContext, options: foundry.applications.api.ApplicationV2.RenderOptions} | null}
     */
    #deferred = null;

    /**
     * The sets this window reads whole.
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
     * The render being prepared: the key a `RenderMemo` is read with, which changes with every render.
     * @returns {number}
     */
    get _rulesRender() {
      return this.#serial;
    }

    /**
     * Build one part's context, once the part's waits are settled. A window overrides this; the shared context already holds what the window read from stored data.
     * @param {string} _partId
     * @param {foundry.applications.api.ApplicationV2.RenderContext} context
     * @returns {Promise<foundry.applications.api.ApplicationV2.RenderContext>}
     */
    async _prepareRulesPart(_partId, context) {
      return context;
    }

    /**
     * Every wait of the window, whole sets and parts together.
     * @returns {RulePart[]}
     */
    #everyWait() {
      return [...new Set([...this._ruleSets(), ...Object.values(this._ruleParts()).flat()])];
    }

    /** Whether the window declares parts, and so opens before its tables load. */
    #progressive() {
      return Object.keys(this._ruleParts()).length > 0;
    }

    /**
     * Mark a part that is not settled: its template is the outline, and its forms wait for the real part.
     * @override
     * @param {RulesRenderOptions} options
     */
    _configureRenderParts(options) {
      const parts = super._configureRenderParts(options);
      this.#renderPending = new Set();
      for (const [id, waits] of Object.entries(this._ruleParts())) {
        const part = parts[id];
        if (!part || waits.every((wait) => wait.settled())) continue;
        this.#renderPending.add(id);
        const outline = { ...part, template: RULES_PENDING_TEMPLATE, templates: [] };
        delete outline.forms;
        parts[id] = outline;
      }
      return parts;
    }

    /**
     * @override
     * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
     * @returns {Promise<RulesContext>}
     */
    async _prepareContext(options) {
      this.#serial++;
      const waits = this.#everyWait();
      if (this.#progressive()) {
        for (const wait of waits) this.#start(wait);
      } else {
        this.#loading = true;
        try {
          await Promise.all(waits.map((wait) => wait.load()));
        } finally {
          this.#loading = false;
        }
      }
      const context = /** @type {RulesContext} */ (await super._prepareContext(options));
      context.rulesPending = [...this.#renderPending];
      context.rulesUnloaded = waits.filter((wait) => wait.settled() && !wait.inHand()).map((set) => ({ set, docIds: set.missing() }));
      if (context.rulesUnloaded.length) context.rulesNotImported = game.i18n.localize("ACKS-LIB.rules.notImportedPart");
      return context;
    }

    /**
     * An outline part gets the shared context as it is; a settled part is built by `_prepareRulesPart`, and a read it makes of a document its waits do not name is logged.
     * @override
     * @param {string} partId
     * @param {foundry.applications.api.ApplicationV2.RenderContext} context
     * @param {RulesRenderOptions} options
     */
    async _preparePartContext(partId, context, options) {
      const shared = await super._preparePartContext(partId, context, options);
      if (this.#renderPending.has(partId) || !this.#progressive()) return shared;
      const before = missedCounts();
      const built = await this._prepareRulesPart(partId, shared);
      this.#report(partId, before);
      return built;
    }

    /**
     * Log, once per class, part, document and call site, a read of a pending table of a document the part's waits do not name.
     * @param {string} partId
     * @param {Map<string, number>} before the missed reads counted before the part was built
     */
    #report(partId, before) {
      const waits = this._ruleParts()[partId] ?? [];
      for (const entry of missedEntries()) {
        if ((before.get(`${entry.docId}\0${entry.tableId}\0${entry.site}`) ?? 0) >= entry.count) continue;
        if (waits.some((wait) => wait.includes(entry.docId))) continue;
        const memo = `${this.constructor.name}\0${partId}\0${entry.docId}\0${entry.site}`;
        if (_reported.has(memo)) continue;
        _reported.add(memo);
        console.error(`acks-extras | part "${partId}" of ${this.constructor.name} read "${entry.docId}", which its waits do not name (table "${entry.tableId}" at ${entry.site})`);
      }
    }

    /**
     * Start a wait that is not settled, without awaiting it, and draw when it ends.
     * @param {RulePart} wait
     */
    #start(wait) {
      if (wait.settled() || this.#awaiting.has(wait)) return;
      this.#awaiting.add(wait);
      void wait.load().then(() => {
        this.#awaiting.delete(wait);
        this.#soon();
      });
    }

    /** Draw once more after a burst of changes settles, while the window is open. */
    #soon() {
      if (this.#timer) return;
      this.#timer = setTimeout(() => {
        this.#timer = null;
        if (!this.rendered) return;
        const parts = this.#landing();
        if (parts?.length === 0) return;
        Promise.resolve(this.render(parts ? { parts } : {})).catch((/** @type {unknown} */ error) => {
          console.error("acks-extras | a rules window could not redraw", error);
        });
      }, /** @type {typeof RulesApplication} */ (this.constructor).RULES_SETTLE_MS ?? RULES_SETTLE_MS);
    }

    /**
     * The parts to draw now, and the changes they answer cleared: an outline part whose waits have settled, and a filled part that names a changed document. `null` draws the whole window, for one without parts.
     * @returns {string[] | null}
     */
    #landing() {
      const changed = [...this.#dirty];
      this.#dirty.clear();
      const declared = this._ruleParts();
      if (!this.#progressive()) return changed.length ? null : [];
      return Object.entries(declared)
        .filter(([id, waits]) => {
          if (!Object.hasOwn(this.parts, id)) return false;
          if (this.#shownPending.has(id)) return waits.every((wait) => wait.settled());
          return changed.some((docId) => waits.some((wait) => wait.includes(docId)));
        })
        .map(([id]) => id);
    }

    /** Whether a draw is owed now: a change not yet answered, or an outline part whose waits have settled. */
    #owed() {
      if (this.#dirty.size) return true;
      const declared = this._ruleParts();
      return [...this.#shownPending].some((id) => declared[id]?.every((wait) => wait.settled()));
    }

    /**
     * Subscribe to changes, and hold the first-render hook back while no part of the window is real yet.
     * @override
     * @param {foundry.applications.api.ApplicationV2.RenderContext} context
     * @param {RulesRenderOptions} options
     */
    async _onFirstRender(context, options) {
      this.#unsubscribe ??= onTablesChanged((docId) => {
        if (this.#loading || !this.#everyWait().some((wait) => wait.includes(docId))) return;
        this.#dirty.add(docId);
        this.#soon();
      });
      const drawn = options.parts ?? [];
      if (drawn.length && drawn.every((id) => this.#renderPending.has(id))) {
        this.#deferred = { context, options };
        return;
      }
      await super._onFirstRender(context, options);
    }

    /**
     * Grey an outline part and make it inert, run the held first-render hook once a part is real, and draw what landed while this render ran.
     * @override
     * @param {RulesContext} context
     * @param {RulesRenderOptions} options
     */
    async _onRender(context, options) {
      await super._onRender(context, options);
      for (const id of options.parts ?? []) {
        if (!this.#renderPending.has(id)) {
          this.#shownPending.delete(id);
          continue;
        }
        this.#shownPending.add(id);
        const element = this.parts[id];
        if (!element) continue;
        element.inert = true;
        element.classList.add(RULES_PENDING_CLASS);
      }
      const held = this.#deferred;
      if (held && !Object.keys(this.parts).every((id) => this.#shownPending.has(id))) {
        this.#deferred = null;
        await super._onFirstRender(held.context, held.options);
      }
      if (this.#owed()) this.#soon();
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
      this.#dirty.clear();
      this.#shownPending.clear();
      this.#renderPending.clear();
      this.#deferred = null;
      await super._onClose(options);
    }
  };
}
