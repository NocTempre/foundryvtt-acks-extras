// @ts-check
/**
 * What a window with rule parts keeps while it opens before its tables load:
 * which parts draw as an outline, the loads it starts, and the coalesced redraw
 * of the parts a landing fills (`RulesMixin` owns the window; this owns the
 * waiting). Foundry-free: the window hands in what it reads and the one call
 * that draws.
 */
import { MODULE_ID } from "../constants.mjs";
import { missedEntries, onTablesChanged } from "../tables.mjs";

/** How long a burst of table changes settles before the one render, in milliseconds. */
export const RULES_SETTLE_MS = 60;

/** The template a part draws from while its waits run. */
const PENDING_TEMPLATE = `modules/${MODULE_ID}/templates/lib/rules-pending-part.hbs`;

/** The class on a part's element while its waits run. */
const PENDING_CLASS = "acks-extras-rules-pending";

/** @typedef {import("./rule-set.mjs").RulePart} RulePart */
/** @typedef {{set: RulePart, docIds: string[]}} RulesUnloaded */
/** @typedef {{rulesPending?: string[], rulesUnloaded?: RulesUnloaded[], rulesNotImported?: string}} RulesFields */
/** @typedef {foundry.applications.api.HandlebarsApplicationMixin.HandlebarsTemplatePart} PartDescriptor */

/**
 * What the window lends: its waits, its drawn parts and the call that draws.
 * @typedef {object} PartHost
 * @property {string} name what a log line calls the window
 * @property {() => import("./rule-set.mjs").RuleSet[]} sets the sets the window waits on whole
 * @property {() => Record<string, RulePart[]>} parts what each part waits on
 * @property {() => Record<string, HTMLElement>} elements the parts drawn now
 * @property {() => boolean} rendered whether the window is on screen
 * @property {(parts: string[] | null) => void} draw render those parts, or the whole window for `null`
 * @property {() => number | undefined} settleMs the window's own settle
 * @property {(key: string) => string} localize
 */

/** `"<window>\0<part>\0<doc>\0<site>"` of every undeclared read reported, so one is logged once per session. */
const _reported = new Set();

/**
 * Every missed read counted so far, by document, table and call site.
 * @returns {Map<string, number>}
 */
function missedCounts() {
  return new Map(missedEntries().map((entry) => [`${entry.docId}\0${entry.tableId}\0${entry.site}`, entry.count]));
}

/** The waiting of one window with rule parts. */
export class PartWaits {
  /** @type {PartHost} */
  #host;

  /** @type {(() => boolean) | null} */
  #unsubscribe = null;

  /** @type {ReturnType<typeof setTimeout> | null} */
  #timer = null;

  /** Whether the whole-window wait of a window with no parts is running: a change landing in it is already in the context that follows. */
  #whole = false;

  /** How many contexts have been prepared. */
  #serial = 0;

  /**
   * The parts the render being configured draws as an outline.
   * @type {Set<string>}
   */
  #renderPending = new Set();

  /**
   * The parts whose element in the window is an outline now.
   * @type {Set<string>}
   */
  #shown = new Set();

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

  /** @param {PartHost} host */
  constructor(host) {
    this.#host = host;
  }

  /** How many contexts have been prepared: the render a `RenderMemo` answers for. */
  get serial() {
    return this.#serial;
  }

  /**
   * Every wait of the window, whole sets and parts together.
   * @returns {RulePart[]}
   */
  waits() {
    return [...new Set([...this.#host.sets(), ...Object.values(this.#host.parts()).flat()])];
  }

  /** Whether the window declares parts, and so opens before its tables load. */
  progressive() {
    return Object.keys(this.#host.parts()).length > 0;
  }

  /**
   * Whether `partId` is built from settled waits in the render being prepared.
   * @param {string} partId
   * @returns {boolean}
   */
  built(partId) {
    return this.progressive() && !this.#renderPending.has(partId);
  }

  /**
   * Swap the template of each part that is not settled for the outline, and drop its forms.
   * @param {Record<string, PartDescriptor>} descriptors
   * @returns {Record<string, PartDescriptor>} the same record
   */
  outline(descriptors) {
    this.#renderPending = new Set();
    for (const [id, waits] of Object.entries(this.#host.parts())) {
      const part = descriptors[id];
      if (!part || waits.every((wait) => wait.settled())) continue;
      this.#renderPending.add(id);
      const outline = { ...part, template: PENDING_TEMPLATE, templates: [] };
      delete outline.forms;
      descriptors[id] = outline;
    }
    return descriptors;
  }

  /**
   * Begin a render: a window with parts starts the loads it needs and goes on, a window without parts waits for its sets.
   * @returns {Promise<void>}
   */
  async begin() {
    this.#serial++;
    if (this.progressive()) {
      for (const wait of this.waits()) this.#start(wait);
      return;
    }
    this.#whole = true;
    try {
      await Promise.all(this.waits().map((wait) => wait.load()));
    } finally {
      this.#whole = false;
    }
  }

  /**
   * Put what the render knows of its waits on the shared context.
   * @param {RulesFields} context
   */
  describe(context) {
    context.rulesPending = [...this.#renderPending];
    context.rulesUnloaded = this.waits()
      .filter((wait) => wait.settled() && !wait.inHand())
      .map((set) => ({ set, docIds: set.missing() }));
    if (context.rulesUnloaded.length) context.rulesNotImported = this.#host.localize("ACKS-LIB.rules.notImportedPart");
  }

  /**
   * Build one settled part and log a read it made of a document its waits do not name.
   * @template T
   * @param {string} partId
   * @param {() => Promise<T>} build
   * @returns {Promise<T>}
   */
  async census(partId, build) {
    const before = missedCounts();
    const built = await build();
    const waits = this.#host.parts()[partId] ?? [];
    for (const entry of missedEntries()) {
      if ((before.get(`${entry.docId}\0${entry.tableId}\0${entry.site}`) ?? 0) >= entry.count) continue;
      if (waits.some((wait) => wait.includes(entry.docId))) continue;
      const memo = `${this.#host.name}\0${partId}\0${entry.docId}\0${entry.site}`;
      if (_reported.has(memo)) continue;
      _reported.add(memo);
      console.error(`acks-extras | part "${partId}" of ${this.#host.name} read "${entry.docId}", which its waits do not name (table "${entry.tableId}" at ${entry.site})`);
    }
    return built;
  }

  /**
   * Whether every part in `ids` is an outline in the render being drawn.
   * @param {string[]} ids
   * @returns {boolean}
   */
  outlinesOnly(ids) {
    return ids.length > 0 && ids.every((id) => this.#renderPending.has(id));
  }

  /**
   * Record which of the parts just drawn are outlines, and grey those: inert, and the pending class.
   * @param {string[]} ids the parts the render drew
   * @returns {boolean} whether a part of the window is real now
   */
  mark(ids) {
    const elements = this.#host.elements();
    for (const id of ids) {
      if (!this.#renderPending.has(id)) {
        this.#shown.delete(id);
        continue;
      }
      this.#shown.add(id);
      const element = elements[id];
      if (!element) continue;
      element.inert = true;
      element.classList.add(PENDING_CLASS);
    }
    const drawn = Object.keys(elements);
    if (this.#owed()) this.#soon();
    return drawn.length === 0 || drawn.some((id) => !this.#shown.has(id));
  }

  /** Follow the changes of the documents the window's waits name, until `close`. */
  watch() {
    this.#unsubscribe ??= onTablesChanged((docId) => {
      if (this.#whole || this.waits().every((wait) => !wait.includes(docId))) return;
      this.#dirty.add(docId);
      this.#soon();
    });
  }

  /** End the subscription and forget what was drawn. */
  close() {
    this.#unsubscribe?.();
    this.#unsubscribe = null;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#dirty.clear();
    this.#shown.clear();
    this.#renderPending.clear();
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
      if (!this.#host.rendered()) return;
      const parts = this.#landing();
      if (parts?.length !== 0) this.#host.draw(parts);
    }, this.#host.settleMs() ?? RULES_SETTLE_MS);
  }

  /**
   * The parts to draw now, with the changes they answer cleared: an outline part whose waits have settled, and a real part that names a changed document. `null` is the whole window, for one without parts.
   * @returns {string[] | null}
   */
  #landing() {
    const changed = [...this.#dirty];
    this.#dirty.clear();
    if (!this.progressive()) return changed.length ? null : [];
    const elements = this.#host.elements();
    return Object.entries(this.#host.parts())
      .filter(([id, waits]) => {
        if (!Object.hasOwn(elements, id)) return false;
        if (this.#shown.has(id)) return waits.every((wait) => wait.settled());
        return changed.some((docId) => waits.some((wait) => wait.includes(docId)));
      })
      .map(([id]) => id);
  }

  /** Whether a draw is owed: a change not yet answered, or an outline part whose waits have settled. */
  #owed() {
    const declared = this.#host.parts();
    return this.#dirty.size > 0 || [...this.#shown].some((id) => declared[id]?.every((wait) => wait.settled()));
  }
}
