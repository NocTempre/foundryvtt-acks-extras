// @ts-check
/* global game, Hooks */
/**
 * The one subscriber that recomputes stored figures when a rules table is
 * written (`stored-figure.mjs`), on one seat, with a mark that survives a
 * closed window. A feature registers its figures at import; the module calls
 * `install` once at `init`.
 *
 * THE SEAT. Exactly one seat runs a pass for a write: the writing seat where
 * it is a GM; else the lowest-id active GM (the calendar's `rebuilderId`
 * pattern, `world-calendar.mjs`, with `isGM` for its settings permission); with
 * no GM online, the writer marks each affected figure pending on its own user's
 * flags (a player cannot write a world setting) and the next GM's `ready` runs it.
 *
 * THE MARK. The world setting `figureMarks` (`config: false`) holds
 * `{figureId: {begun, finished, version}}`, times as counters that only rise.
 * `begun` is written before a pass and `finished` after it. At `ready` the
 * lowest-id active GM reruns every figure whose mark is begun and not
 * finished, whose pending flag is newer than its `finished`, or whose
 * `version` is not the code's. A missing mark counts as version 1 and
 * finished, so a world whose figures were stored by the code a figure ported
 * loads nothing on the first load after the update.
 *
 * AN INSTANCE FIGURE (`instance-figure.mjs`) is also watched at its document's
 * creation: where its tables are in hand `preCreate<Doc>` stores the figure in
 * the new document's own create, and otherwise `create<Doc>` runs a pass on the
 * seat `seatFor` picks (or marks it pending). A compendium document and one the
 * figure does not apply to are left alone, and `applies` is tested before any load.
 *
 * A PASS (`run`). Awaits the figure's set. Where the compendium holds some of
 * its tables but the set is not in hand (a failed load) it writes nothing,
 * strips nothing and leaves the mark begun, so the next `ready` retries.
 * Where the compendium holds none, the figure's `absent` policy applies.
 * Otherwise it stores the targets whose stored figure differs from `compute`,
 * so a second pass writes none. Passes of one figure run one after another,
 * and a call made while one is queued shares it. A throwing target is logged
 * and blocks no other. No pass starts at load; at `ready` only a figure whose
 * mark asks runs.
 *
 * ORDER. A figure whose `compute` reads another figure's stamp on the same
 * document declares `after: [thatFigureId]`. The passes one write or one
 * `ready` starts run after the ones they follow. A pass that stores a figure's
 * stamp on some documents then recomputes each figure after it for those
 * documents alone (no mark, nothing for a document whose value is unchanged),
 * so a document whose dependency landed late (tables cold at its creation, a
 * world updated before its first `ready`) gets its dependent recomputed when
 * the stamp lands. A figure never awaits what it follows. A cycle is refused at
 * `register`, and a figure after one nobody registers at `install`.
 */
import { MODULE_ID } from "../constants.mjs";
import { onTablesWritten } from "../tables.mjs";
import { packHoldsTable } from "../table-codecs.mjs";
import { serialLane } from "../lanes.mjs";
import { ABSENT } from "./stored-figure.mjs";
import { isRecord } from "../sheet-rows.mjs";

/** @typedef {import("./stored-figure.mjs").StoredFigure} StoredFigure */
/** @typedef {import("./stored-figure.mjs").FigureDoc} FigureDoc */
/** @typedef {{begun?: number, finished?: number, version?: number}} Mark One figure's mark; a stored one may lack any member. */
/** @typedef {Record<string, Mark>} Marks */
/** @typedef {import("./instance-figure.mjs").InstanceDoc} InstanceDoc */
/** @typedef {StoredFigure & {id?: unknown, version?: unknown, tables?: unknown, absent?: unknown, after?: unknown, documentName?: unknown, applies?: (doc: InstanceDoc) => boolean}} FigureInput A figure as a feature registers it, before the keeper checks what it declares. */
/** @typedef {StoredFigure & {id: string, version: number, tables: Record<string, string[]>, absent: string, after?: string[], documentName?: string, applies: (doc: InstanceDoc) => boolean}} KeptFigure */

/**
 * The world's setting store as this file reads it: the module's own keys are not in Foundry's setting types.
 * @typedef {object} SettingStore
 * @property {(scope: string, key: string, data: object) => unknown} register
 * @property {(scope: string, key: string) => unknown} get
 * @property {(scope: string, key: string, value: unknown) => Promise<unknown>} set
 */

/** The world setting that holds the marks. */
export const SETTING_FIGURE_MARKS = "figureMarks";

/** The user flag a writer sets, with no GM online, to the time of each write that needs a pass: `{figureId: time}`. */
const PENDING_FLAG = "figuresPending";

/** @type {string[]} */
const ABSENT_POLICIES = Object.values(ABSENT);

/**
 * @param {string} message
 * @param {unknown} err
 */
const log = (message, err) => {
  console.error(`${MODULE_ID} | ${message}`, err);
};

/**
 * The hook registry as this file subscribes to it by a computed name: core's names are typed one by one.
 * @typedef {{on: (name: string, fn: (...args: never[]) => unknown) => number}} NamedHooks
 */

/** @returns {NamedHooks} the global hooks */
function namedHooks() {
  return /** @type {NamedHooks} */ (/** @type {unknown} */ (Hooks));
}

/** @returns {SettingStore} the game's settings */
function settingStore() {
  return /** @type {SettingStore} */ (/** @type {unknown} */ (game.settings));
}

/** @returns {typeof game.users | undefined} the world's users, undefined before the game holds them */
function loadedUsers() {
  return typeof game === "undefined" ? undefined : game.users;
}

/** @returns {typeof game.user | null} the seat's user, null before the game exists */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * The words a log line calls a target by.
 * @param {{name?: string, id?: string | null} | null | undefined} doc
 * @returns {string}
 */
const targetLabel = (doc) => doc?.name ?? doc?.id ?? "a target";

/**
 * A copy of marks as stored, by a JSON round trip.
 * @param {unknown} value
 * @returns {Marks}
 */
function copyMarks(value) {
  /** @type {unknown} */
  const copy = JSON.parse(JSON.stringify(value ?? {}));
  return /** @type {Marks} */ (copy);
}

/**
 * The pending marks a user's seat has set: `{figureId: time}`, empty where none.
 * @param {NonNullable<typeof game.user>} user
 * @returns {Record<string, unknown>}
 */
function pendingOf(user) {
  const flag = user.getFlag(MODULE_ID, PENDING_FLAG);
  return isRecord(flag) ? flag : {};
}

/**
 * Throws unless the figure declares what a pass needs.
 * @param {FigureInput | null | undefined} figure
 * @returns {asserts figure is KeptFigure}
 */
function assertKept(figure) {
  if (!figure) throw new Error("FigureKeeper: a figure has a string `id`");
  const { id, version, tables, absent } = figure;
  if (typeof id !== "string" || !id) throw new Error("FigureKeeper: a figure has a string `id`");
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) throw new Error(`FigureKeeper: "${id}" needs an integer \`version\` of 1 or more`);
  if (!isRecord(tables) || Object.values(tables).some((ids) => !(Array.isArray(ids) && ids.length))) throw new Error(`FigureKeeper: "${id}" names its \`tables\` as {docId: [tableId, …]}`);
  if (typeof absent !== "string" || !ABSENT_POLICIES.includes(absent)) throw new Error(`FigureKeeper: "${id}" has an \`absent\` policy of ${ABSENT_POLICIES.join(", ")}`);
  const { after } = figure;
  if (after !== undefined && !(Array.isArray(after) && after.every((dep) => typeof dep === "string" && dep && dep !== id))) throw new Error(`FigureKeeper: "${id}" names its \`after\` as [figureId, …], never itself`);
}

/** The active GM with the lowest id, or null with none online. */
const lowestGMId = () =>
  [...(loadedUsers() ?? [])]
    .filter((user) => user.active && user.isGM)
    .map((user) => user.id)
    .sort()[0] ?? null;

/** What a seat does for a write of a figure's tables. */
const SEAT = Object.freeze({ RUN: "run", MARK: "mark", SKIP: "skip" });

/**
 * Which seat runs the pass for a write by `userId`: this one (`run`), another
 * (`skip`), or none is online, so this seat, as the writer, only marks it
 * (`mark`). A write with no known writer counts as a player's.
 * @param {string|null} userId
 * @returns {"run"|"mark"|"skip"}
 */
function seatFor(userId) {
  const writer = userId ? loadedUsers()?.get(userId) : null;
  if (writer?.isGM) return userId === game.userId ? SEAT.RUN : SEAT.SKIP;
  const lowest = lowestGMId();
  if (lowest) return lowest === game.userId ? SEAT.RUN : SEAT.SKIP;
  return userId && userId === game.userId ? SEAT.MARK : SEAT.SKIP;
}

/** The keeper of stored figures. One instance, `figureKeeper`, is the only figure subscriber to `onTablesWritten`. */
export class FigureKeeper {
  /** @type {Map<string, KeptFigure>} */
  #figures = new Map();

  /**
   * Per figure: `{tail, queued}`, the pass chain and the pass waiting behind the one running.
   * @type {Map<string, {tail: Promise<unknown>, queued: Promise<number> | null}>}
   */
  #slots = new Map();

  /** The marks lane: every mark write is read-modify-write of one setting object. */
  #markLane = serialLane();

  /**
   * The marks this keeper last wrote, laid over the setting's value so two writes in a row never lose one.
   * @type {Marks}
   */
  #written = {};

  /** @type {Set<string>} The ids of the figures whose documents are watched: a figure registered after `install()` is watched at once, and one registered again once. */
  #installed = new Set();

  /** Whether `install()` ran. */
  #started = false;

  /** @type {(docId: string, tableId: string) => boolean} */
  #holds;

  /** @type {() => number} */
  #now;

  /**
   * @param {{holds?: (docId: string, tableId: string) => boolean, now?: () => number}} [options] `holds` is whether the rules compendium holds a table (default `packHoldsTable`); `now` the clock
   */
  constructor({ holds = packHoldsTable, now = Date.now } = {}) {
    this.#holds = holds;
    this.#now = now;
  }

  /**
   * Register a figure; the keeper recomputes it when a write names one of its
   * tables and at `ready` when its mark asks. Registering the same id again
   * replaces the figure.
   * @param {FigureInput | null | undefined} figure
   * @returns {KeptFigure} the figure
   */
  register(figure) {
    assertKept(figure);
    const cycle = this.#cycleThrough(figure);
    if (cycle) throw new Error(`FigureKeeper: "${figure.id}" closes a cycle of \`after\`: ${cycle.join(" -> ")}`);
    this.#figures.set(figure.id, figure);
    if (this.#started) this.#installFigure(figure);
    return figure;
  }

  /**
   * The ids of a loop of `after` declarations that registering `figure` would close, or null.
   * @param {KeptFigure} figure
   * @returns {string[] | null}
   */
  #cycleThrough(figure) {
    /**
     * @param {string} id
     * @param {string[]} path
     * @returns {string[] | null}
     */
    const walk = (id, path) => {
      if (id === figure.id && path.length) return [...path, id];
      if (path.includes(id)) return null;
      const deps = id === figure.id ? (figure.after ?? []) : (this.#figures.get(id)?.after ?? []);
      for (const dep of deps) {
        const found = walk(dep, [...path, id]);
        if (found) return found;
      }
      return null;
    };
    return walk(figure.id, []);
  }

  /**
   * The registered figures whose `compute` reads the stamp of `figureId`.
   * @param {string} figureId
   * @returns {KeptFigure[]}
   */
  #dependentsOf(figureId) {
    return [...this.#figures.values()].filter((figure) => figure.after?.includes(figureId));
  }

  /**
   * `figureIds` in the order their passes run: a figure after every figure it declares in `after`, otherwise in registration order.
   * @param {string[]} figureIds
   * @returns {string[]}
   */
  #inOrder(figureIds) {
    /** @type {string[]} */
    const order = [];
    /** @param {string} id */
    const visit = (id) => {
      if (order.includes(id) || !this.#figures.has(id)) return;
      for (const dep of this.#figures.get(id)?.after ?? []) visit(dep);
      order.push(id);
    };
    for (const id of this.#figures.keys()) visit(id);
    return order.filter((id) => figureIds.includes(id));
  }

  /**
   * The ids of the registered figures.
   * @returns {string[]}
   */
  get ids() {
    return [...this.#figures.keys()];
  }

  /**
   * Register the marks setting, subscribe to table writes and queue the `ready`
   * catch-up. Call once, during `init`.
   */
  install() {
    for (const figure of this.#figures.values()) {
      const unknown = (figure.after ?? []).find((dep) => !this.#figures.has(dep));
      if (unknown) throw new Error(`FigureKeeper: "${figure.id}" is after "${unknown}", which no feature registers`);
    }
    settingStore().register(MODULE_ID, SETTING_FIGURE_MARKS, { scope: "world", config: false, type: Object, default: {} });
    this.#started = true;
    for (const figure of this.#figures.values()) this.#installFigure(figure);
    onTablesWritten(({ docId, tableIds, userId }) => {
      this.#onWritten(docId, tableIds, userId);
    });
    Hooks.once("ready", () => {
      this.catchUp().catch((/** @type {unknown} */ error) => {
        log("the stored figures could not be caught up", error);
      });
    });
  }

  /**
   * Watch an instance figure's documents, once.
   * @param {KeptFigure} figure
   */
  #installFigure(figure) {
    if (this.#installed.has(figure.id)) return;
    this.#installed.add(figure.id);
    if (figure.documentName) this.watch(figure);
  }

  /**
   * Watch a figure's documents as they are created: `preCreate<Doc>` merges the
   * computed figure into the new document where the tables are in hand, and
   * `create<Doc>` runs the pass (or marks it) for a document created without
   * one. `install` calls it for an instance figure, and a figure registered
   * after `install` is watched at once.
   * @param {KeptFigure} figure
   */
  watch(figure) {
    const name = String(figure.documentName);
    namedHooks().on(`preCreate${name}`, (/** @type {InstanceDoc} */ doc) => {
      this.#stamp(figure, doc);
    });
    namedHooks().on(`create${name}`, (/** @type {InstanceDoc} */ doc, /** @type {unknown} */ _options, /** @type {string | null} */ userId) => {
      if (!this.#carries(figure, doc) || figure.read(doc) !== undefined) return;
      this.#settle([figure.id], userId);
    });
  }

  /**
   * Whether a created document is one the figure stores on: a world document it applies to.
   * @param {KeptFigure} figure
   * @param {InstanceDoc} doc
   * @returns {boolean}
   */
  #carries(figure, doc) {
    return !doc.pack && figure.applies(doc);
  }

  /**
   * Merge the figure into a document being created, from the tables in hand; nothing where they are not.
   * @param {KeptFigure} figure
   * @param {InstanceDoc} doc
   */
  #stamp(figure, doc) {
    if (!this.#carries(figure, doc) || !figure.set.inHand()) return;
    try {
      const data = figure.update(doc, figure.compute(doc));
      if (data) doc.updateSource?.(data);
    } catch (error) {
      log(`the "${figure.id}" figure could not be stored on ${targetLabel(doc)} at its creation`, error);
    }
  }

  /**
   * The marks: `{figureId: {begun, finished, version}}`, a copy. What this keeper wrote last stands over the setting's value for a figure unless the setting's mark began later (another seat's).
   * @returns {Marks}
   */
  marks() {
    const marks = copyMarks(settingStore().get(MODULE_ID, SETTING_FIGURE_MARKS));
    for (const [id, mine] of Object.entries(this.#written)) {
      const stored = marks[id];
      if (!stored || (mine.begun ?? 0) >= (stored.begun ?? 0)) marks[id] = copyMarks(mine);
    }
    return marks;
  }

  /**
   * The latest time any user's seat marked `figureId` pending, or 0.
   * @param {string} figureId
   * @returns {number}
   */
  #pendingAt(figureId) {
    return Math.max(0, ...[...(loadedUsers() ?? [])].map((user) => Number(pendingOf(user)[figureId]) || 0));
  }

  /**
   * The figures a write of `tableIds` of `docId` recomputes.
   * @param {string} docId
   * @param {string[]} tableIds
   * @returns {KeptFigure[]}
   */
  #affected(docId, tableIds) {
    return [...this.#figures.values()].filter((figure) => figure.tables[docId]?.some((id) => tableIds.includes(id)));
  }

  /**
   * A write of rules tables: this seat runs, marks or leaves each affected figure, by `seatFor`.
   * @param {string} docId
   * @param {string[]} tableIds
   * @param {string | null} userId
   */
  #onWritten(docId, tableIds, userId) {
    const affected = this.#affected(docId, tableIds);
    if (affected.length) this.#settle(affected.map((figure) => figure.id), userId);
  }

  /**
   * Run, mark or leave the figures `figureIds` for a write by `userId`, by `seatFor`.
   * @param {string[]} figureIds
   * @param {string | null} userId
   */
  #settle(figureIds, userId) {
    const seat = seatFor(userId);
    if (seat === SEAT.SKIP) return;
    if (seat === SEAT.RUN) {
      void this.#runInOrder(figureIds);
      return;
    }
    const now = this.#now();
    const pending = { ...pendingOf(game.user) };
    for (const id of figureIds) pending[id] = now;
    game.user.setFlag(MODULE_ID, PENDING_FLAG, pending).catch((/** @type {unknown} */ error) => {
      log("a stored figure could not be marked pending", error);
    });
  }

  /**
   * One pass of each figure of `figureIds`, a figure after the figures it is `after`.
   * @param {string[]} figureIds
   * @returns {Promise<void>}
   */
  async #runInOrder(figureIds) {
    for (const id of this.#inOrder(figureIds)) await this.run(id);
  }

  /**
   * Write one figure's mark: `change(previous)` gives the new one. A failed write is logged and never stops a pass.
   * @param {string} figureId
   * @param {(previous: Mark | null) => Mark} change
   * @returns {Promise<void>}
   */
  #mark(figureId, change) {
    return this.#markLane(async () => {
      const marks = this.marks();
      const next = change(marks[figureId] ?? null);
      marks[figureId] = next;
      this.#written = { ...this.#written, [figureId]: next };
      try {
        await settingStore().set(MODULE_ID, SETTING_FIGURE_MARKS, marks);
      } catch (error) {
        log(`the mark of the "${figureId}" figure could not be written`, error);
      }
    });
  }

  /**
   * Whether the compendium holds any of a figure's tables.
   * @param {KeptFigure} figure
   * @returns {boolean}
   */
  #holdsAny(figure) {
    return Object.entries(figure.tables).some(([docId, ids]) => ids.some((id) => this.#holds(docId, id)));
  }

  /**
   * Recompute one figure now, on this seat: the pass above, after the passes of
   * the same figure already queued. A failed pass is logged and resolves to 0;
   * only an unknown id rejects.
   * @param {string} figureId
   * @returns {Promise<number>} how many targets it wrote
   */
  run(figureId) {
    const figure = this.#figures.get(figureId);
    if (!figure) return Promise.reject(new Error(`FigureKeeper: no figure "${figureId}"`));
    const slot = this.#slots.get(figureId) ?? { tail: Promise.resolve(), queued: null };
    this.#slots.set(figureId, slot);
    if (slot.queued) return slot.queued;
    const start = () => {
      slot.queued = null;
      return this.#pass(figure);
    };
    const result = slot.tail.then(start);
    slot.queued = result;
    slot.tail = result;
    return result;
  }

  /**
   * Recompute `figure` for `docs` alone, on this seat, after the passes of the figure already queued. It is never shared with a full `run` and writes no mark.
   * @param {KeptFigure} figure
   * @param {Set<FigureDoc>} docs
   * @returns {Promise<void>}
   */
  #recompute(figure, docs) {
    const slot = this.#slots.get(figure.id) ?? { tail: Promise.resolve(), queued: null };
    this.#slots.set(figure.id, slot);
    const result = slot.tail.then(() => this.#subset(figure, docs));
    slot.tail = result;
    return result;
  }

  /**
   * The recompute of `figure` for `docs`: the pass body without its marks; a failure is logged.
   * @param {KeptFigure} figure
   * @param {Set<FigureDoc>} docs
   * @returns {Promise<void>}
   */
  async #subset(figure, docs) {
    try {
      await figure.set.load();
      const holds = this.#holdsAny(figure);
      if (holds && !figure.set.inHand()) return;
      if (!holds && figure.absent === ABSENT.KEEP) return;
      await figure.prepare();
      const { docs: written } = await this.#sweep(figure, !holds && figure.absent === ABSENT.STRIP, docs);
      await this.#refresh(figure, written);
    } catch (error) {
      log(`the "${figure.id}" figure could not be recomputed after the figure it follows`, error);
    }
  }

  /**
   * The figures that are `after` `figure` recompute for the documents whose stamp it just stored, one figure after another.
   * @param {KeptFigure} figure
   * @param {FigureDoc[]} docs
   * @returns {Promise<void>}
   */
  async #refresh(figure, docs) {
    if (!docs.length) return;
    for (const dependent of this.#dependentsOf(figure.id)) await this.#recompute(dependent, new Set(docs));
  }

  /**
   * One pass of `figure`; see the file header.
   * @param {KeptFigure} figure
   * @returns {Promise<number>} how many targets it wrote
   */
  async #pass(figure) {
    try {
      await this.#mark(figure.id, (previous) => ({
        begun: Math.max(this.#now(), (previous?.begun ?? 0) + 1, (previous?.finished ?? 0) + 1),
        finished: previous?.finished ?? 0,
        version: previous?.version ?? 1,
      }));
      await figure.set.load();
      const holds = this.#holdsAny(figure);
      if (holds && !figure.set.inHand()) {
        console.debug(`${MODULE_ID} | the "${figure.id}" figure was not recomputed: its rules tables did not load`);
        return 0;
      }
      let written = 0;
      if (holds || figure.absent !== ABSENT.KEEP) {
        await figure.prepare();
        const swept = await this.#sweep(figure, !holds && figure.absent === ABSENT.STRIP);
        written = swept.written;
        await this.#refresh(figure, swept.docs);
      }
      await this.#mark(figure.id, (previous) => {
        const begun = previous?.begun ?? 0;
        return { begun, finished: Math.max(this.#now(), begun), version: figure.version };
      });
      return written;
    } catch (error) {
      log(`the "${figure.id}" figure could not be recomputed`, error);
      return 0;
    }
  }

  /**
   * Find the targets whose stored figure differs and store them; `strip` removes the figure from every target that carries one. With `only`, no target outside it is looked at.
   * @param {KeptFigure} figure
   * @param {boolean} strip
   * @param {Set<FigureDoc>} [only]
   * @returns {Promise<{written: number, docs: FigureDoc[]}>} how many targets it wrote, and the documents it found differing
   */
  async #sweep(figure, strip, only) {
    /** @type {Array<[FigureDoc, unknown]>} */
    const pairs = [];
    for (const doc of figure.targets()) {
      if (only && !only.has(doc)) continue;
      try {
        const value = strip ? undefined : figure.compute(doc);
        if (!strip && value === undefined) continue;
        if (strip ? figure.read(doc) === undefined : !figure.differs(doc, value)) continue;
        pairs.push([doc, value]);
      } catch (error) {
        log(`the "${figure.id}" figure could not be computed for ${targetLabel(doc)}`, error);
      }
    }
    return { written: pairs.length ? await figure.store(pairs) : 0, docs: pairs.map(([doc]) => doc) };
  }

  /**
   * Whether a figure's mark asks for a rerun at `ready`.
   * @param {KeptFigure} figure
   * @param {Marks} marks
   * @returns {boolean}
   */
  #stale(figure, marks) {
    const mark = marks[figure.id];
    if ((mark?.version ?? 1) !== figure.version) return true;
    if ((mark?.begun ?? 0) > (mark?.finished ?? 0)) return true;
    return this.#pendingAt(figure.id) > (mark?.finished ?? 0);
  }

  /**
   * The `ready` rerun: on the lowest-id active GM's seat, every figure whose
   * mark is begun and not finished, pending, or of another version runs, one
   * after another. Any other seat does nothing.
   * @returns {Promise<Record<string, number>>} how many targets each rerun figure wrote
   */
  async catchUp() {
    /** @type {Record<string, number>} */
    const done = {};
    if (!seatUser()?.isGM || lowestGMId() !== game.userId) return done;
    const marks = this.marks();
    for (const id of this.#inOrder([...this.#figures.keys()])) {
      const figure = this.#figures.get(id);
      if (figure && this.#stale(figure, marks)) done[id] = await this.run(id);
    }
    return done;
  }
}

/** The one keeper. */
export const figureKeeper = new FigureKeeper();
