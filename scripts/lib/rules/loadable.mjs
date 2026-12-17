// @ts-check
/* global game */
import { notifyGuidance } from "../notify.mjs";

/** @typedef {import("./rule-set.mjs").Command} Command */
/** @typedef {import("./rule-set.mjs").WrappedCommand} WrappedCommand */

/**
 * A press that is refused with the window's notice while `loading()` answers true, and otherwise runs `pressed`. The one refusal a window's press makes while its tables load, for a set and a loadable alike.
 * @param {() => boolean} loading
 * @param {WrappedCommand} pressed
 * @returns {WrappedCommand}
 */
export function unlessLoading(loading, pressed) {
  /**
   * @this {unknown}
   * @param {unknown[]} args
   * @returns {Promise<unknown>}
   */
  return async function pressUnlessLoading(...args) {
    if (loading()) {
      const localizer = typeof game === "undefined" ? undefined : game.i18n;
      notifyGuidance("warn", localizer?.localize("ACKS-LIB.rules.stillLoading") ?? "acks-extras | the tables this window reads are still loading");
      return undefined;
    }
    /** @type {unknown} */
    const outcome = await Reflect.apply(pressed, this, args);
    return outcome;
  };
}

/**
 * A wait that is not a rules table (a class lookup, a catalogue, a size table)
 * and answers to a window's part as a set does. It is settled once `held()`
 * answers true or, with no `held`, once its load has ended; a load that throws
 * settles it without holding. A `held` that answers false after a load ended
 * holding takes the wait back to unsettled, and the next start loads again.
 * @public
 */
export class Loadable {
  /** @type {string} */
  #name;

  /** @type {() => Promise<unknown>} */
  #load;

  /** @type {(() => boolean) | undefined} */
  #held;

  /**
   * The load in flight, shared by every caller.
   * @type {Promise<void> | null}
   */
  #running = null;

  /** Whether a load has ended, whatever it delivered. */
  #ended = false;

  /** Whether the last load that ended threw. */
  #failed = false;

  /** Whether `held` answered true when the last load ended. */
  #endedHeld = false;

  /**
   * @param {string} name what a log line calls the wait
   * @param {() => Promise<unknown>} load starts the wait
   * @param {() => boolean} [held] whether what it waits for is in hand now
   */
  constructor(name, load, held) {
    this.#name = name;
    this.#load = load;
    this.#held = held;
  }

  /** What a log line calls the wait. */
  get name() {
    return this.#name;
  }

  /** No rules documents: a change of a document never redraws a part for it. */
  get docs() {
    return /** @type {readonly string[]} */ ([]);
  }

  /**
   * @param {string} _docId
   * @returns {boolean} always false
   */
  includes(_docId) {
    return false;
  }

  /**
   * Start the wait or share the one running. Resolves when it has ended, and never rejects.
   * @returns {Promise<void>}
   */
  load() {
    if (this.#held?.()) return Promise.resolve();
    this.#running ??= Promise.resolve()
      .then(() => this.#load())
      .then(
        () => {
          this.#failed = false;
        },
        (/** @type {unknown} */ error) => {
          this.#failed = true;
          console.error(`acks-extras | loading "${this.#name}" failed`, error);
        },
      )
      .finally(() => {
        this.#endedHeld = Boolean(this.#held?.());
        this.#ended = true;
        this.#running = null;
      });
    return this.#running;
  }

  /** Whether the wait is over: what it waits for is held, or a load has ended. */
  settled() {
    return this.#held ? this.#held() || (this.#ended && !this.#endedHeld) : this.#ended;
  }

  /** Whether the wait is running. */
  loading() {
    return this.#running !== null;
  }

  /**
   * An ApplicationV2 `actions` map with every handler refused while this wait
   * `loading()` and otherwise run once its load has ended, as `RuleSet.actions`
   * does for a set. An entry may be a function or `{handler, buttons}`, and its
   * other keys are kept.
   * @param {Record<string, Command | {handler: Command}>} map
   * @returns {Record<string, WrappedCommand | {handler: WrappedCommand}>}
   */
  actions(map) {
    /** @type {Record<string, WrappedCommand | {handler: WrappedCommand}>} */
    const wrapped = {};
    for (const [action, entry] of Object.entries(map)) {
      wrapped[action] = typeof entry === "function" ? this.#pressed(entry) : { ...entry, handler: this.#pressed(entry.handler) };
    }
    return wrapped;
  }

  /**
   * A press that awaits this wait's load before it runs, and is refused while the load is running.
   * @param {Command} fn
   * @returns {WrappedCommand}
   */
  #pressed(fn) {
    const settled = () => this.settled();
    const load = () => this.load();
    /**
     * @this {unknown}
     * @param {unknown[]} args
     * @returns {Promise<unknown>}
     */
    async function pressAfterLoad(...args) {
      if (!settled()) await load();
      /** @type {unknown} */
      const outcome = Reflect.apply(fn, this, args);
      return outcome;
    }
    return unlessLoading(() => this.loading(), pressAfterLoad);
  }

  /** Whether what it waits for is in hand: held, or a load ended without failing. */
  inHand() {
    return this.#held ? this.#held() : this.#ended && !this.#failed;
  }

  /**
   * The wait's name when it is not in hand.
   * @returns {string[]}
   */
  missing() {
    return this.inHand() ? [] : [this.#name];
  }
}
