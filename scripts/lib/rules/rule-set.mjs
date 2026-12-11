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

/** Whether a thrown value is a `TableNotInHand`, whichever copy of the registry made it. */
const isNotInHand = (err) => err instanceof TableNotInHand || err?.name === "TableNotInHand";

/** `"<set name>\0<docId>\0<site>"` of every census report made, so a call site is reported once per session. */
const _reported = new Set();

/** How many sets have been made: the last serial given. */
let _serials = 0;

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
  const i18n = globalThis.game?.i18n;
  const text = i18n?.format?.("ACKS-LIB.tables.unloaded", { docs: docIds.join(", ") });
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

  /**
   * @param {{docs: string[]}} definition the rules document ids the set reads
   * @param {string} [name] what a log line calls the set; defaults to the ids joined with `+`
   */
  constructor(definition, name) {
    const docs = definition?.docs;
    if (!Array.isArray(docs) || !docs.length || docs.some((id) => typeof id !== "string" || !id)) {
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

  /** Whether the set names `docId`. */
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
    return Promise.all(this.#docs.map((docId) => ensure(docId))).then(() => undefined);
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
   * @param {Function} fn the command
   * @param {{refuse?: (info: RefusalInfo) => unknown}} [options] `refuse` is the feature's refusal (an `err("tablesUnloaded")` answer, a notification); omitted, a warning with the module's own words and `undefined`
   * @returns {(...args: any[]) => Promise<any>}
   */
  command(fn, { refuse = warnUnloaded } = {}) {
    const set = this;
    const frame = `${COMMAND_FRAME}${set.#serial}`;
    return {
      async [frame](...args) {
        await set.load();
        const absent = set.missing();
        if (absent.length) return set.#refuse(refuse, { set, docIds: absent });
        commandRunning(1);
        try {
          return await fn.apply(this, args);
        } catch (err) {
          if (isNotInHand(err)) return set.#refuse(refuse, { set, docIds: [err.docId] });
          throw err;
        } finally {
          commandRunning(-1);
          set.#audit();
        }
      },
    }[frame];
  }

  /**
   * An ApplicationV2 `actions` map with every handler wrapped by `command`. Core
   * calls an action with `this` the application and `(event, target)`; an entry
   * may be a function or `{handler, buttons}`, and its other keys are kept.
   * @param {Record<string, Function|{handler: Function}>} map
   * @param {{refuse?: (info: RefusalInfo) => unknown}} [options] as `command`
   */
  actions(map, options) {
    const wrapped = {};
    for (const [action, entry] of Object.entries(map)) {
      wrapped[action] = typeof entry === "function" ? this.command(entry, options) : { ...entry, handler: this.command(entry.handler, options) };
    }
    return wrapped;
  }

  /** Count one refusal (a debug line, never a warning) and answer the feature's own. */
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
 * @param {Function} fn
 * @returns {(...args: any[]) => any}
 */
export function whenInHand(set, fn) {
  return function (...args) {
    if (!set.inHand()) {
      if (!set.docs.some(hasFailed)) set.load();
      return null;
    }
    return fn.apply(this, args);
  };
}
