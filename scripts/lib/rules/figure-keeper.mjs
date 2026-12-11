/* global game, Hooks */
/**
 * The one subscriber that recomputes stored figures when a rules table is
 * written (`stored-figure.mjs`), on one seat, with a mark that survives a
 * closed window. A feature registers its figures at import; the module calls
 * `install` once at `init`.
 *
 * A figure that registers a setting of its own (`world-figure.mjs`) does it in
 * its `install()`, which `install` runs for every figure registered, and for one
 * registered after it.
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
 * A PASS (`run`). Awaits the figure's set. Where the compendium holds some of
 * its tables but the set is not in hand (a failed load) it writes nothing,
 * strips nothing and leaves the mark begun, so the next `ready` retries.
 * Where the compendium holds none, the figure's `absent` policy applies.
 * Otherwise it stores the targets whose stored figure differs from `compute`,
 * so a second pass writes none. Passes of one figure run one after another,
 * and a call made while one is queued shares it. A throwing target is logged
 * and blocks no other. No pass starts at load; at `ready` only a figure whose
 * mark asks runs.
 */
import { MODULE_ID } from "../constants.mjs";
import { onTablesWritten } from "../tables.mjs";
import { packHoldsTable } from "../table-codecs.mjs";
import { serialLane } from "../lanes.mjs";
import { ABSENT } from "./stored-figure.mjs";

/** The world setting that holds the marks. */
export const SETTING_FIGURE_MARKS = "figureMarks";

/** The user flag a writer sets, with no GM online, to the time of each write that needs a pass: `{figureId: time}`. */
const PENDING_FLAG = "figuresPending";

const log = (message, err) => console.error(`${MODULE_ID} | ${message}`, err);

/** The active GM with the lowest id, or null with none online. */
const lowestGMId = () =>
  [...(game.users ?? [])]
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
  const writer = userId ? game.users?.get(userId) : null;
  if (writer?.isGM) return userId === game.userId ? SEAT.RUN : SEAT.SKIP;
  const lowest = lowestGMId();
  if (lowest) return lowest === game.userId ? SEAT.RUN : SEAT.SKIP;
  return userId && userId === game.userId ? SEAT.MARK : SEAT.SKIP;
}

/** The keeper of stored figures. One instance, `figureKeeper`, is the only figure subscriber to `onTablesWritten`. */
export class FigureKeeper {
  /** @type {Map<string, import("./stored-figure.mjs").StoredFigure>} */
  #figures = new Map();

  /** Per figure: `{tail, queued}`, the pass chain and the pass waiting behind the one running. */
  #slots = new Map();

  /** The marks lane: every mark write is read-modify-write of one setting object. */
  #markLane = serialLane();

  /** The marks this keeper last wrote, laid over the setting's value so two writes in a row never lose one. */
  #written = {};

  /** The ids of the figures whose `install` ran: a figure registered after `install()` installs at once, and one registered again installs once. */
  #installed = new Set();

  /** Whether `install()` ran. */
  #started = false;

  #holds;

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
   * @param {import("./stored-figure.mjs").StoredFigure} figure
   * @returns {import("./stored-figure.mjs").StoredFigure} the figure
   */
  register(figure) {
    const { id, version, tables, absent } = figure ?? {};
    if (typeof id !== "string" || !id) throw new Error("FigureKeeper: a figure has a string `id`");
    if (!Number.isInteger(version) || version < 1) throw new Error(`FigureKeeper: "${id}" needs an integer \`version\` of 1 or more`);
    if (!tables || !Object.values(tables).every((ids) => Array.isArray(ids) && ids.length)) throw new Error(`FigureKeeper: "${id}" names its \`tables\` as {docId: [tableId, …]}`);
    if (!Object.values(ABSENT).includes(absent)) throw new Error(`FigureKeeper: "${id}" has an \`absent\` policy of ${Object.values(ABSENT).join(", ")}`);
    this.#figures.set(id, figure);
    if (this.#started) this.#installFigure(figure);
    return figure;
  }

  /** The ids of the registered figures. */
  get ids() {
    return [...this.#figures.keys()];
  }

  /**
   * Register the marks setting, subscribe to table writes and queue the `ready`
   * catch-up. Call once, during `init`.
   */
  install() {
    game.settings.register(MODULE_ID, SETTING_FIGURE_MARKS, { scope: "world", config: false, type: Object, default: {} });
    this.#started = true;
    for (const figure of this.#figures.values()) this.#installFigure(figure);
    onTablesWritten(({ docId, tableIds, userId }) => this.#onWritten(docId, tableIds, userId));
    Hooks.once("ready", () => this.catchUp().catch((err) => log("the stored figures could not be caught up", err)));
  }

  /** Run a figure's own `install` (a world figure registers its setting there), once. */
  #installFigure(figure) {
    if (this.#installed.has(figure.id)) return;
    this.#installed.add(figure.id);
    figure.install?.();
  }

  /** The marks: `{figureId: {begun, finished, version}}`, a copy. What this keeper wrote last stands over the setting's value for a figure unless the setting's mark began later (another seat's). */
  marks() {
    const marks = JSON.parse(JSON.stringify(game.settings.get(MODULE_ID, SETTING_FIGURE_MARKS) ?? {}));
    for (const [id, mine] of Object.entries(this.#written)) {
      if (!marks[id] || (mine.begun ?? 0) >= (marks[id].begun ?? 0)) marks[id] = JSON.parse(JSON.stringify(mine));
    }
    return marks;
  }

  /** The latest time any user's seat marked `figureId` pending, or 0. */
  #pendingAt(figureId) {
    return Math.max(0, ...[...(game.users ?? [])].map((user) => Number(user.getFlag(MODULE_ID, PENDING_FLAG)?.[figureId]) || 0));
  }

  /** The figures a write of `tableIds` of `docId` recomputes. */
  #affected(docId, tableIds) {
    return [...this.#figures.values()].filter((figure) => figure.tables[docId]?.some((id) => tableIds.includes(id)));
  }

  /** A write of rules tables: this seat runs, marks or leaves each affected figure, by `seatFor`. */
  #onWritten(docId, tableIds, userId) {
    const affected = this.#affected(docId, tableIds);
    if (!affected.length) return;
    const seat = seatFor(userId);
    if (seat === SEAT.SKIP) return;
    if (seat === SEAT.RUN) {
      for (const figure of affected) this.run(figure.id);
      return;
    }
    const now = this.#now();
    const pending = { ...(game.user.getFlag(MODULE_ID, PENDING_FLAG) ?? {}) };
    for (const figure of affected) pending[figure.id] = now;
    game.user.setFlag(MODULE_ID, PENDING_FLAG, pending).catch((err) => log("a stored figure could not be marked pending", err));
  }

  /** Write one figure's mark: `change(previous)` gives the new one. A failed write is logged and never stops a pass. */
  #mark(figureId, change) {
    return this.#markLane(async () => {
      const marks = this.marks();
      marks[figureId] = change(marks[figureId] ?? null);
      this.#written = { ...this.#written, [figureId]: marks[figureId] };
      try {
        await game.settings.set(MODULE_ID, SETTING_FIGURE_MARKS, marks);
      } catch (err) {
        log(`the mark of the "${figureId}" figure could not be written`, err);
      }
    });
  }

  /** Whether the compendium holds any of a figure's tables. */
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

  /** One pass of `figure`; see the file header. */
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
        written = await this.#sweep(figure, !holds && figure.absent === ABSENT.STRIP);
      }
      await this.#mark(figure.id, (previous) => ({ begun: previous.begun, finished: Math.max(this.#now(), previous.begun), version: figure.version }));
      return written;
    } catch (err) {
      log(`the "${figure.id}" figure could not be recomputed`, err);
      return 0;
    }
  }

  /** Find the targets whose stored figure differs and store them; `strip` removes the figure from every target that carries one. */
  async #sweep(figure, strip) {
    const pairs = [];
    for (const doc of figure.targets()) {
      try {
        const value = strip ? undefined : figure.compute(doc);
        if (!strip && value === undefined) continue;
        if (strip ? figure.read(doc) === undefined : !figure.differs(doc, value)) continue;
        pairs.push([doc, value]);
      } catch (err) {
        log(`the "${figure.id}" figure could not be computed for ${doc?.name ?? doc?.id ?? "a target"}`, err);
      }
    }
    return pairs.length ? figure.store(pairs) : 0;
  }

  /** Whether a figure's mark asks for a rerun at `ready`. */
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
    const done = {};
    if (!game.user?.isGM || lowestGMId() !== game.userId) return done;
    const marks = this.marks();
    for (const figure of this.#figures.values()) {
      if (this.#stale(figure, marks)) done[figure.id] = await this.run(figure.id);
    }
    return done;
  }
}

/** The one keeper. */
export const figureKeeper = new FigureKeeper();
