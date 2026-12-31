// @ts-check
/**
 * What a window with rule parts keeps while its tables load: which parts draw as
 * an outline, the loads it starts, and the coalesced redraw of the parts a
 * landing fills (`RulesMixin` owns the window; this owns the waiting). A part
 * learns the documents it waits on from its own build: a build that was refused
 * a pending table, or that read one, is an outline (`census`); the window learns
 * those its element binders read the same way (`bind`). Foundry-free: the
 * window hands in what it reads and the one call that draws.
 */
import { MODULE_ID } from "../constants.mjs";
import { inHand, isNotImported, isNotInHand, onTablesWritten, readMark, readsSince } from "../tables.mjs";
import { RuleSet } from "./rule-set.mjs";

/** How long a burst of table changes settles before the one render, in milliseconds. */
const RULES_SETTLE_MS = 60;

/** The template a part draws from while its waits run. */
const PENDING_TEMPLATE = `modules/${MODULE_ID}/templates/lib/rules-pending-part.hbs`;

/** The class on the root of an outline part, which its template gives it. */
const PENDING_CLASS = "acks-extras-rules-pending";

/** The template a part draws from when its build met a table that is not imported. */
const FAILED_TEMPLATE = `modules/${MODULE_ID}/templates/lib/rules-failed-part.hbs`;

/** The class on the root of a part drawn as the not-imported line, which its template gives it. */
const FAILED_CLASS = "acks-extras-rules-failed";

/** The key under which the waits a window's element binders discovered are kept: no part has this id. */
const WINDOW_WAITS = "\0window";

/** @typedef {import("./rule-set.mjs").RulePart} RulePart */
/** @typedef {{set: RulePart, docIds: string[]}} RulesUnloaded */
/** @typedef {{rulesUnloaded?: RulesUnloaded[], rulesNotImported?: string}} RulesFields */
/** @typedef {foundry.applications.api.HandlebarsApplicationMixin.HandlebarsTemplatePart} PartDescriptor */

/**
 * What the window lends: its declared waits, its drawn parts and the call that draws.
 * @typedef {object} PartHost
 * @property {() => RuleSet[]} sets the sets the window prefetches
 * @property {() => Record<string, RulePart[]>} parts the waits a part declares that are not read from a table
 * @property {() => Record<string, HTMLElement>} elements the parts drawn now
 * @property {() => boolean} rendered whether the window is on screen
 * @property {(parts: string[] | null) => void} draw render those parts, or the whole window for `null`
 * @property {() => number | undefined} settleMs the window's own settle
 * @property {(key: string) => string} localize
 */

/**
 * Whether `element` is a part drawn as the outline.
 * @param {HTMLElement | undefined} element
 * @returns {boolean}
 */
export const isOutline = (element) => element?.classList.contains(PENDING_CLASS) ?? false;

/**
 * Whether `element` is a part drawn as the not-imported line.
 * @param {HTMLElement | undefined} element
 * @returns {boolean}
 */
export const isFailed = (element) => element?.classList.contains(FAILED_CLASS) ?? false;

/** How many builds in a row must log a read of the same pending table before a part that is drawn takes the read for its own. */
const OWN_READS = 3;

/** The waiting of one window with rule parts. */
export class PartWaits {
  /** @type {PartHost} */
  #host;

  /** @type {(() => boolean) | null} */
  #unsubscribe = null;

  /** @type {ReturnType<typeof setTimeout> | null} */
  #timer = null;

  /** How many contexts have been prepared. */
  #serial = 0;

  /**
   * The descriptors of the render being prepared, which a discovered outline swaps in place.
   * @type {Record<string, PartDescriptor>}
   */
  #descriptors = {};

  /**
   * The parts whose element in the window is an outline now.
   * @type {Set<string>}
   */
  #shown = new Set();

  /**
   * The documents a part's build read before they were in hand, as the waits that load them, by part.
   * @type {Map<string, RuleSet[]>}
   */
  #discovered = new Map();

  /**
   * The wait for each document discovered.
   * @type {Map<string, RuleSet>}
   */
  #byDoc = new Map();

  /**
   * The waits a landing is already subscribed to.
   * @type {Set<RulePart>}
   */
  #awaiting = new Set();

  /**
   * The documents whose discovered load has ended: one that still reads pending is read blank, not waited for again, until a write.
   * @type {Set<string>}
   */
  #landed = new Set();

  /**
   * The waits a window's element binders discovered, whose landing redraws the whole window.
   * @type {Set<RulePart>}
   */
  #whole = new Set();

  /** Whether a write of a held document is owed a redraw of the whole window. */
  #rewrite = false;

  /**
   * Who waits for the window to be drawn whole, each told whether it is still open.
   * @type {((isOpen: boolean) => void)[]}
   */
  #watchers = [];

  /** @param {PartHost} host */
  constructor(host) {
    this.#host = host;
  }

  /** How many contexts have been prepared: the render a `RenderMemo` answers for. */
  get serial() {
    return this.#serial;
  }

  /**
   * Every wait the window declares for a part.
   * @returns {RulePart[]}
   */
  waits() {
    return [...new Set(Object.values(this.#host.parts()).flat())];
  }

  /**
   * Whether the window is busy: an outline is shown, or a wait is loading. A press in the window is refused while it is.
   * @returns {boolean}
   */
  busy() {
    return this.#shown.size > 0 || [...this.waits(), ...[...this.#discovered.values()].flat()].some((wait) => wait.loading());
  }

  /**
   * Wait until the open window is not busy.
   * @returns {Promise<boolean>} false where it closed first
   */
  async whole() {
    if (!this.busy()) return true;
    /** @type {boolean} */
    const isOpen = await new Promise((resolve) => {
      this.#watchers.push(resolve);
    });
    return isOpen && this.whole();
  }

  /**
   * Have those who wait for the window look again: a render or a load has ended, or the window has closed.
   * @param {boolean} isOpen
   */
  tell(isOpen) {
    for (const heard of this.#watchers.splice(0)) heard(isOpen);
  }

  /**
   * Whether `partId` is drawn from its own build in the render being prepared: not as an outline and not as the not-imported line.
   * @param {string} partId
   * @returns {boolean}
   */
  built(partId) {
    const template = this.#descriptors[partId]?.template;
    return template !== PENDING_TEMPLATE && template !== FAILED_TEMPLATE;
  }

  /**
   * Keep the render's descriptors, give each the outline template to load, and swap the template of each part whose waits are not settled for the outline. A part the window no longer has is waited on no more.
   * @param {Record<string, PartDescriptor>} descriptors
   * @returns {Record<string, PartDescriptor>} the same record
   */
  configure(descriptors) {
    this.#descriptors = descriptors;
    for (const id of [...this.#shown]) {
      if (Object.hasOwn(descriptors, id)) continue;
      this.#shown.delete(id);
      this.#discovered.delete(id);
    }
    const declared = this.#host.parts();
    for (const [id, part] of Object.entries(descriptors)) {
      part.templates = [...(part.templates ?? []), PENDING_TEMPLATE, FAILED_TEMPLATE];
      const waits = [...(declared[id] ?? []), ...(this.#discovered.get(id) ?? [])];
      if (waits.some((wait) => !wait.settled())) this.#swap(part);
    }
    return descriptors;
  }

  /**
   * Draw `part` as the outline: its template swapped, its forms dropped.
   * @param {PartDescriptor} part
   */
  #swap(part) {
    part.template = PENDING_TEMPLATE;
    delete part.forms;
  }

  /** Begin a render: start the declared waits, which draw their parts when they end, and prefetch the window's sets without awaiting them. */
  begin() {
    this.#serial++;
    for (const wait of this.waits()) this.#fetch(wait, false);
    for (const set of this.#host.sets()) {
      if (!set.settled()) void set.load();
    }
  }

  /**
   * Put what the render knows of its declared waits on the shared context: the ones that ended without the tables.
   * @param {RulesFields} context
   */
  describe(context) {
    context.rulesUnloaded = this.waits()
      .filter((wait) => wait.settled() && !wait.inHand())
      .map((set) => ({ set, docIds: set.missing() }));
    if (context.rulesUnloaded.length) context.rulesNotImported = this.#host.localize("ACKS-LIB.rules.notImportedPart");
  }

  /**
   * Run `build` and say what it came to: `built`; an `outline`, naming the documents it met before they were in hand (the one a `TableNotInHand` refused it, and every pending table logged as read while it ran, whether it returned or threw; a build that ran beside a read of another document names that document too); or `failed`, where a `TableNotImported` ended it with no pending read to wait on.
   * Where `isDrawn`, the part keeps its content through a read that another window made: a table is its own only where each of `OWN_READS` builds in a row read it.
   * @template T
   * @param {() => Promise<T>} build
   * @param {boolean} [isDrawn] whether the part stands in the window from its own build
   * @returns {Promise<{state: "built", value: T} | {state: "outline", docs: string[]} | {state: "failed"}>}
   */
  async census(build, isDrawn = false) {
    let done = await this.#counted(build);
    if (!isDrawn) return done;
    for (let builds = 1; builds < OWN_READS && done.state === "outline" && !done.isRefused; builds++) {
      const { docs: before } = done;
      const next = await this.#counted(build);
      // Once a table of the last build has come in, this one may have read on to another that is its own: it is counted anew.
      if (next.state === "outline" && !next.isRefused && before.every((docId) => !this.#waitFor(docId).settled())) {
        const docs = next.docs.filter((docId) => before.includes(docId));
        if (docs.length === 0) return { state: "built", value: next.value };
        done = { ...next, docs };
      } else done = next;
    }
    return done;
  }

  /**
   * One build of `census`; an outline whose build was not refused says what it came to all the same.
   * @template T
   * @param {() => Promise<T>} build
   * @returns {Promise<{state: "built", value: T} | {state: "outline", docs: string[], isRefused: false, value: T} | {state: "outline", docs: string[], isRefused: true} | {state: "failed"}>}
   */
  async #counted(build) {
    const mark = readMark();
    /** @type {string | null} */
    let refused = null;
    let missing = false;
    /** @type {T | undefined} */
    let value;
    try {
      value = await build();
    } catch (error) {
      if (isNotImported(error)) missing = true;
      else if (isNotInHand(error)) refused = error.docId;
      else throw error;
    }
    const read = readsSince(mark);
    const docs = refused === null ? read.filter((docId) => !this.#landed.has(docId)) : [...new Set([...read, refused])];
    if (refused !== null || (docs.length > 0 && missing)) return { state: "outline", docs, isRefused: true };
    if (docs.length > 0) return { state: "outline", docs, isRefused: false, value: /** @type {T} */ (value) };
    return missing ? { state: "failed" } : { state: "built", value: /** @type {T} */ (value) };
  }

  /**
   * Prepare the shared context; where its build met a pending table, the render draws every part it renders as an outline, and where it met a table that is not imported, as the not-imported line.
   * @template T
   * @param {string[] | undefined} partIds the parts the render draws, none where the context alone is asked for
   * @param {() => Promise<T>} build
   * @param {T} blank what the render carries when its context was refused
   * @returns {Promise<T>}
   */
  async buildContext(partIds, build, blank) {
    const ids = partIds ?? [];
    const done = await this.census(build, ids.some((id) => this.#isDrawn(id)));
    if (done.state === "built") return done.value;
    for (const id of ids) {
      if (done.state === "outline") this.#outline(id, done.docs);
      else this.#fail(id);
    }
    return blank;
  }

  /**
   * Prepare one part's context; where its build met a pending table, the part is an outline, and where it met a table that is not imported, the not-imported line; its result is dropped.
   * @template T
   * @param {string} partId
   * @param {() => Promise<T>} build
   * @param {T} context what an outline part draws from
   * @returns {Promise<T>}
   */
  async buildPart(partId, build, context) {
    if (!this.built(partId)) return context;
    const done = await this.census(build, this.#isDrawn(partId));
    if (done.state === "built") {
      this.#discovered.delete(partId);
      return done.value;
    }
    if (done.state === "outline") this.#outline(partId, done.docs);
    else this.#fail(partId);
    return context;
  }

  /**
   * Draw `partId` as the not-imported line in the render being drawn; it waits on nothing.
   * @param {string} partId
   */
  #fail(partId) {
    const part = this.#descriptors[partId];
    if (!part) return;
    this.#discovered.delete(partId);
    part.template = FAILED_TEMPLATE;
    delete part.forms;
  }

  /**
   * Make `partId` an outline in the render being drawn, wait on `docs`, and start their loads.
   * @param {string} partId
   * @param {string[]} docs
   */
  #outline(partId, docs) {
    const part = this.#descriptors[partId];
    if (!part) return;
    this.#swap(part);
    const waits = docs.map((docId) => this.#waitFor(docId));
    this.#discovered.set(partId, waits);
    for (const wait of waits) this.#fetch(wait, true);
  }

  /**
   * Run an element binder that awaits (a render hook) and answer for the tables it read pending: a `TableNotInHand` it throws is caught, and each document it read or was refused becomes a wait of the whole window, loaded now, that redraws the window when it lands. Any other error propagates.
   * @param {() => unknown} run
   * @returns {Promise<boolean>} whether the binder was refused, and so did not finish
   */
  async bind(run) {
    const mark = readMark();
    /** @type {string | null} */
    let refused = null;
    try {
      await run();
    } catch (error) {
      if (!isNotInHand(error)) throw error;
      refused = error.docId;
    }
    this.#awaitWindow(mark, refused);
    return refused !== null;
  }

  /**
   * `bind` for a binder that does not await (a listener attach).
   * @param {() => void} run
   */
  bindNow(run) {
    const mark = readMark();
    /** @type {string | null} */
    let refused = null;
    try {
      run();
    } catch (error) {
      if (!isNotInHand(error)) throw error;
      refused = error.docId;
    }
    this.#awaitWindow(mark, refused);
  }

  /**
   * Make a whole-window wait of each document a binder read pending since `mark`, or was refused: a document whose load already ended is not waited for again.
   * @param {number} mark
   * @param {string | null} refused the document a `TableNotInHand` named
   */
  #awaitWindow(mark, refused) {
    const read = readsSince(mark);
    const docs = refused === null ? read.filter((docId) => !this.#landed.has(docId)) : [...new Set([...read, refused])];
    if (docs.length === 0) return;
    const waits = docs.map((docId) => this.#waitFor(docId));
    this.#discovered.set(WINDOW_WAITS, [...new Set([...(this.#discovered.get(WINDOW_WAITS) ?? []), ...waits])]);
    for (const wait of waits) {
      this.#whole.add(wait);
      this.#fetch(wait, true);
    }
  }

  /**
   * The one wait for `docId`.
   * @param {string} docId
   * @returns {RuleSet}
   */
  #waitFor(docId) {
    const held = this.#byDoc.get(docId) ?? RuleSet.of([docId]);
    this.#byDoc.set(docId, held);
    return held;
  }

  /**
   * Whether `partId` stands in the window from its own build.
   * @param {string} partId
   * @returns {boolean}
   */
  #isDrawn(partId) {
    const element = this.#host.elements()[partId];
    return element?.isConnected === true && !isOutline(element) && !isFailed(element);
  }

  /**
   * Whether a render drew a real part among `ids`: an empty list is the whole window.
   * @param {string[]} ids
   * @returns {boolean}
   */
  drawsReal(ids) {
    const elements = this.#host.elements();
    return ids.length === 0 || ids.some((id) => !isOutline(elements[id]) && !isFailed(elements[id]));
  }

  /**
   * Record which of the parts just drawn are outlines, and make those inert; owe a redraw to an outline whose waits ended.
   * @param {string[]} ids the parts the render drew
   * @returns {boolean} whether a real part was among them
   */
  mark(ids) {
    const elements = this.#host.elements();
    for (const id of ids) {
      const element = elements[id];
      if (element && isOutline(element) && Object.hasOwn(this.#descriptors, id)) {
        this.#shown.add(id);
        element.inert = true;
      } else this.#shown.delete(id);
    }
    if (this.#owed()) this.#soon();
    return this.drawsReal(ids);
  }

  /** Follow the writes of the documents this seat holds, until `close`: the open window draws once more. */
  watch() {
    this.#unsubscribe ??= onTablesWritten(({ docId }) => {
      if (!inHand(docId)) return;
      this.#landed.clear();
      this.#rewrite = true;
      this.#soon();
    });
  }

  /** End the subscription and forget what was drawn. */
  close() {
    this.#unsubscribe?.();
    this.#unsubscribe = null;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#shown.clear();
    this.#discovered.clear();
    this.#whole.clear();
    this.#landed.clear();
    this.#rewrite = false;
    this.#descriptors = {};
    this.tell(false);
  }

  /**
   * Start a wait, without awaiting it, and draw when it ends. A declared wait that is settled is not started; a discovered one is, since its document was read pending.
   * @param {RulePart} wait
   * @param {boolean} discovered
   */
  #fetch(wait, discovered) {
    if (this.#awaiting.has(wait) || (!discovered && wait.settled())) return;
    this.#awaiting.add(wait);
    void wait.load().then(() => {
      this.#awaiting.delete(wait);
      for (const docId of wait.docs) this.#landed.add(docId);
      if (this.#whole.delete(wait)) this.#rewrite = true;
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
      this.tell(true);
    }, this.#host.settleMs() ?? RULES_SETTLE_MS);
  }

  /**
   * The waits of a part: the ones it declares and the ones its build discovered.
   * @param {string} partId
   * @returns {RulePart[]}
   */
  #waitsOf(partId) {
    return [...(this.#host.parts()[partId] ?? []), ...(this.#discovered.get(partId) ?? [])];
  }

  /**
   * The parts to draw now: an outline part whose waits have settled; `null` is the whole window, owed a write of a held document.
   * @returns {string[] | null}
   */
  #landing() {
    if (this.#rewrite) {
      this.#rewrite = false;
      return null;
    }
    const elements = this.#host.elements();
    return [...this.#shown].filter((id) => Object.hasOwn(elements, id) && this.#waitsOf(id).every((wait) => wait.settled()));
  }

  /** Whether a draw is owed: a write not yet answered, or an outline part whose waits have settled. */
  #owed() {
    return this.#rewrite || [...this.#shown].some((id) => this.#waitsOf(id).every((wait) => wait.settled()));
  }
}
