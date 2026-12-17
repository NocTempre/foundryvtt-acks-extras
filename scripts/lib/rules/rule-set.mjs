// @ts-check
/* global game */
/**
 * The rules documents an update reads, and the entry that loads them. A feature
 * names them once, as data (`<feature>/rule-sets.mjs`, turned into sets by
 * `ruleSets`), and wraps each command that changes something in its set's
 * `command`: the wrapper awaits the load, refuses once where a document did not
 * load, and runs the command otherwise. Readers keep their synchronous reads
 * (`lib/tables.mjs`); this module is where a load is awaited and the one place
 * a refusal is made. Foundry-free: `ui` and `game` are read from `globalThis` when
 * a refusal is shown.
 */
import { COMMAND_FRAME, commandRunning, ensure, hasFailed, inHand, missedEntries, TableNotInHand } from "../tables.mjs";
import { notifyGuidance } from "../notify.mjs";
import { isRecord } from "../sheet-rows.mjs";

/**
 * A command as a feature writes it: any function. A wrapped command takes
 * whatever its caller passes and answers what the command or the refusal does.
 * @typedef {(...args: never[]) => unknown} Command
 */
/** @typedef {(...args: unknown[]) => Promise<unknown>} WrappedCommand */
/** @typedef {RuleSet | Loadable} RulePart What a window's part waits on. */

/**
 * Whether a thrown value is a `TableNotInHand`, whichever copy of the registry made it.
 * @param {unknown} err
 * @returns {err is TableNotInHand}
 */
const isNotInHand = (err) => err instanceof TableNotInHand || (isRecord(err) && err["name"] === "TableNotInHand");

/**
 * Foundry's localizer, or undefined where `game` is not defined (offline tooling).
 * @returns {typeof game.i18n | undefined}
 */
function localizer() {
  return typeof game === "undefined" ? undefined : game.i18n;
}

/** `"<set name>\0<docId>\0<site>"` of every census report made, so a call site is reported once per session. */
const _reported = new Set();

/** How many sets have been made: the last serial given. */
let _serials = 0;

/**
 * @param {unknown} id
 * @returns {id is string}
 */
const isDocId = (id) => typeof id === "string" && id !== "";

/**
 * What a refusal carries: the set that refused and the documents that were not
 * in hand (the one a `TableNotInHand` named, when a read inside the command
 * threw it).
 * @typedef {{set: RuleSet, docIds: string[]}} RefusalInfo
 */

/**
 * The refusals made so far, `{set, docIds}` each in the order made: the census
 * a refusal leaves in place of a console line (a refusal is the command's
 * designed answer to tables that did not load, never a fault of the module).
 * @type {{set: string, docIds: string[]}[]}
 */
const _refusals = [];

/** The refusals made so far, as copies. */
export function refusals() {
  return _refusals.map((entry) => ({ set: entry.set, docIds: [...entry.docIds] }));
}

/** Forget the refusals counted so far. */
export function resetRefusals() {
  _refusals.length = 0;
}

/**
 * The refusal a command makes when its set did not load and the feature gave
 * none: one guidance notification in the module's words (`lib/notify.mjs`
 * `notifyGuidance`, kept off the console), and `undefined`.
 * @param {RefusalInfo} info
 */
function warnUnloaded({ docIds }) {
  const text = localizer()?.format("ACKS-LIB.tables.unloaded", { docs: docIds.join(", ") });
  notifyGuidance("warn", text ?? `acks-extras | the rules tables did not load: ${docIds.join(", ")}`);
}

/**
 * A named group of rules documents that one family of updates reads, as data:
 * built from a literal entry naming documents only (`{ docs: ["wages",
 * "availability"] }`), never table lists. A set is document grain: loading it
 * is the registry's whole-document `ensure` of each, which skips what this seat
 * has decoded, so a set in hand costs no call.
 *
 * Where the wrapper goes: on the command function itself, which a relay handler
 * and an owner seat's local branch both call. Never inside `registerHandler` or
 * `executeAsGM` (`relayToGM(…, here)` and a local branch skip them) and never
 * inside `serializeMarketWrite` (a lane that henchmen writes share, which a
 * network load would hold). A relayed press has two entries: the asking seat's
 * pre-check, and the seat that writes.
 */
export class RuleSet {
  /** @type {readonly string[]} */
  #docs;

  /** @type {string} */
  #name;

  /** The set's serial, which its commands' wrappers carry in their name (`COMMAND_FRAME`): two features' sets may share a name. */
  #serial = String(++_serials);

  /** How many `load()` calls are running on this set. */
  #running = 0;

  /**
   * @param {{docs?: unknown} | null | undefined} definition the rules document ids the set reads
   * @param {string} [name] what a log line calls the set; defaults to the ids joined with `+`
   */
  constructor(definition, name) {
    const docs = definition?.docs;
    if (!Array.isArray(docs) || !docs.length || !docs.every(isDocId)) {
      throw new Error("RuleSet: a set names its rules documents as `{ docs: [id, …] }`");
    }
    this.#docs = Object.freeze([...new Set(docs)]);
    this.#name = name ?? this.#docs.join("+");
  }

  /**
   * A set over document ids computed at run time.
   * @param {string[]} docIds
   * @param {string} [name]
   * @returns {RuleSet}
   */
  static of(docIds, name) {
    return new RuleSet({ docs: [...docIds] }, name);
  }

  /** What a log line calls the set. */
  get name() {
    return this.#name;
  }

  /** The documents of the set, in the order named. */
  get docs() {
    return this.#docs;
  }

  /**
   * Whether the set names `docId`.
   * @param {string} docId
   * @returns {boolean}
   */
  includes(docId) {
    return this.#docs.includes(docId);
  }

  /**
   * Load every document of the set. Resolves when each is loaded or has failed
   * to load, and never rejects; a load in flight is shared and a document in
   * hand makes no call, so a failed document retries here and nowhere else.
   * @returns {Promise<void>}
   */
  load() {
    this.#running++;
    return Promise.all(this.#docs.map((docId) => ensure(docId))).then(() => {
      this.#running--;
    });
  }

  /** Whether every document of the set is held, has failed to load, or is not in the index; synchronous, starts no load. A failed document is settled, and its set is not in hand. */
  settled() {
    return this.#docs.every((docId) => inHand(docId) || hasFailed(docId));
  }

  /** Whether a `load()` of this set is running and the set is not settled: the state in which a press is refused. A set nobody has started to load is not loading, so a command on it still awaits its own load. */
  loading() {
    return this.#running > 0 && !this.settled();
  }

  /** Whether every document of the set is in hand (`lib/tables.mjs` `inHand`); synchronous, starts no load. */
  inHand() {
    return this.#docs.every((docId) => inHand(docId));
  }

  /** The documents of the set that are not in hand. */
  missing() {
    return this.#docs.filter((docId) => !inHand(docId));
  }

  /**
   * Wrap a command so the set is loaded before it runs. The returned async
   * function keeps `this` and the arguments. It awaits `load()`; when a
   * document is still not in hand it makes the refusal, counts it (`refusals`,
   * with a debug line) and returns the refusal's value without running `fn`. Otherwise it
   * runs `fn`: a `TableNotInHand` thrown from inside it is turned into the same
   * refusal, any other error is rethrown untouched. A read of a pending table
   * of a document outside the set made inside `fn`'s awaited chain is a missed
   * entry the set does not cover and is logged to the console once per set,
   * document and call site; it changes nothing. The wrapper is named for the set
   * (`COMMAND_FRAME`), so such a read is the one whose stack holds the wrapper's
   * frame: a read made beside the command while it awaits, by a hook or a
   * timer, is not charged to it, and an engine that keeps no async frames
   * reports only the reads made before `fn`'s first `await`.
   * @param {Command} fn the command
   * @param {{refuse?: (info: RefusalInfo) => unknown}} [options] `refuse` is the feature's refusal (an `err("tablesUnloaded")` answer, a notification); omitted, a warning with the module's own words and `undefined`
   * @returns {WrappedCommand}
   */
  command(fn, { refuse = warnUnloaded } = {}) {
    const set = this;
    const frame = `${COMMAND_FRAME}${set.#serial}`;
    /** @type {Record<string, WrappedCommand>} */
    const named = {
      /**
       * @this {unknown}
       * @param {unknown[]} args
       * @returns {Promise<unknown>}
       */
      async [frame](...args) {
        await set.load();
        const absent = set.missing();
        if (absent.length) return set.#refuse(refuse, { set, docIds: absent });
        commandRunning(1);
        try {
          /** @type {unknown} */
          const outcome = Reflect.apply(fn, this, args);
          return await outcome;
        } catch (error) {
          if (isNotInHand(error)) return set.#refuse(refuse, { set, docIds: [error.docId] });
          throw error;
        } finally {
          commandRunning(-1);
          set.#audit();
        }
      },
    };
    return /** @type {WrappedCommand} */ (named[frame]);
  }

  /**
   * An ApplicationV2 `actions` map with every handler wrapped by `command` and
   * refused while the set `loading()`. Core calls an action with `this` the
   * application and `(event, target)`; an entry may be a function or
   * `{handler, buttons}`, and its other keys are kept.
   * @param {Record<string, Command | {handler: Command}>} map
   * @param {{refuse?: (info: RefusalInfo) => unknown}} [options] as `command`
   * @returns {Record<string, WrappedCommand | {handler: WrappedCommand}>}
   */
  actions(map, options) {
    /** @type {Record<string, WrappedCommand | {handler: WrappedCommand}>} */
    const wrapped = {};
    for (const [action, entry] of Object.entries(map)) {
      wrapped[action] = typeof entry === "function" ? this.#unlessLoading(this.command(entry, options)) : { ...entry, handler: this.#unlessLoading(this.command(entry.handler, options)) };
    }
    return wrapped;
  }

  /**
   * A press that is refused with the window's notice while the set is loading.
   * @param {WrappedCommand} pressed
   * @returns {WrappedCommand}
   */
  #unlessLoading(pressed) {
    const set = this;
    /**
     * @this {unknown}
     * @param {unknown[]} args
     * @returns {Promise<unknown>}
     */
    return async function pressUnlessLoading(...args) {
      if (set.loading()) {
        notifyGuidance("warn", localizer()?.localize("ACKS-LIB.rules.stillLoading") ?? "acks-extras | the tables this window reads are still loading");
        return undefined;
      }
      return Reflect.apply(pressed, this, args);
    };
  }

  /**
   * Count one refusal (a debug line, never a warning) and answer the feature's own.
   * @param {(info: RefusalInfo) => unknown} refuse
   * @param {RefusalInfo} info
   * @returns {unknown}
   */
  #refuse(refuse, info) {
    _refusals.push({ set: this.#name, docIds: [...info.docIds] });
    console.debug(`acks-extras | rule set "${this.#name}" refused: not in hand: ${info.docIds.join(", ")}`);
    return refuse(info);
  }

  /** Report each table of a document outside the set that one of its commands read before it was in hand, once per call site. */
  #audit() {
    for (const entry of missedEntries()) {
      if (!entry.commands[this.#serial] || this.includes(entry.docId)) continue;
      const memo = `${this.#name}\0${entry.docId}\0${entry.site}`;
      if (_reported.has(memo)) continue;
      _reported.add(memo);
      console.error(`acks-extras | a command of rule set "${this.#name}" read "${entry.docId}", which the set does not name (table "${entry.tableId}" at ${entry.site})`);
    }
  }
}

/**
 * A wait that is not a rules table (a class lookup, a catalogue, a size table)
 * and answers to a window's part as a set does. It is settled once `held()`
 * answers true or, with no `held`, once its load has ended; a load that throws
 * settles it without holding.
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
        this.#ended = true;
        this.#running = null;
      });
    return this.#running;
  }

  /** Whether the wait is over: what it waits for is held, or a load has ended. */
  settled() {
    return this.#held ? this.#held() || this.#ended : this.#ended;
  }

  /** Whether the wait is running. */
  loading() {
    return this.#running !== null;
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

/**
 * A `Loadable` for a window part that waits on something other than a rules table.
 * @param {string} name
 * @param {() => Promise<unknown>} load
 * @param {() => boolean} [held] whether what it waits for is in hand now; omitted, the wait is over once `load` has ended
 * @returns {Loadable}
 */
export function loadable(name, load, held) {
  return new Loadable(name, load, held);
}

/**
 * Turn a feature's `rule-sets.mjs` data (`{ <setName>: { docs: [...] } }`) into
 * its sets, `{ <setName>: RuleSet }`. Call once at module level.
 * @param {Record<string, {docs: string[]}>} definitions
 * @returns {Readonly<Record<string, RuleSet>>}
 */
export function ruleSets(definitions) {
  return Object.freeze(Object.fromEntries(Object.entries(definitions).map(([name, definition]) => [name, new RuleSet(definition, name)])));
}

/**
 * Wrap a synchronous public API export: it answers `fn(...args)` while the set
 * is in hand, and otherwise answers `null` and starts the set's load without
 * awaiting it, so a caller that asks again after the load gets the figure. A
 * set holding a failed table starts nothing: an export called from a render
 * would retry it on every draw, and only an explicit load retries one. Keeps
 * `this`.
 * @param {RuleSet} set
 * @param {Command} fn
 * @returns {(...args: unknown[]) => unknown}
 */
export function whenInHand(set, fn) {
  /**
   * @this {unknown}
   * @param {unknown[]} args
   * @returns {unknown}
   */
  return function whenSetInHand(...args) {
    if (!set.inHand()) {
      if (!set.docs.some(hasFailed)) void set.load();
      return null;
    }
    /** @type {unknown} */
    const answer = Reflect.apply(fn, this, args);
    return answer;
  };
}
