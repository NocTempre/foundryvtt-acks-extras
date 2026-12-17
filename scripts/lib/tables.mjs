// @ts-check
/**
 * Layered rules-table registry (see docs/lib/API.md, "`tables`"). Pure module:
 * no Foundry imports; Node tooling and tests import it directly.
 *
 * Documents are plain JSON objects carrying `id`: `{ id, source, tables: {…},
 * throws?: {…} }`. Each id holds at most one document per priority layer;
 * reads resolve the highest layer present:
 *
 *   0  SAMPLE   — module-shipped automation config, never a book value
 *   10 CATALOG  — premium/companion content module
 *   20 WORLD    — per-world imported tables (the `ruledata-import` service)
 *   30 OVERRIDE — GM tweaks parsed from world documents; usually a partial
 *                 doc carrying only the tweaked tables
 *
 * Re-registering at the same layer replaces that layer; unregistering a layer
 * falls back to the next-highest.
 *
 * Reads are layered per table: `getDoc` merges the `tables`/`throws` maps
 * ascending by priority (higher layers win per key; scalar fields come from
 * the highest layer that defines them), so a partial override never hides the
 * rest of the world doc beneath it.
 *
 * A table the registry does not hold may be supplied by a source
 * (`setTableSource`), which loads it into a layer. A table is `held`, `pending`
 * (the source can supply it and it is not decoded yet), `failed` (a load ended
 * without it) or `absent` (nothing can supply it), and `inHand` is the one test
 * a writer or an entry makes of whether its tables are settled. A read of a
 * `pending` table is a missed entry: a load that should have run at the update's
 * entry did not. Each document's read mode decides what a missed entry costs:
 * `report` counts it by call site and answers blank, `refuse` throws
 * `TableNotInHand`, and `peeking` is the scope in which neither happens.
 */
import { isRecord } from "./sheet-rows.mjs";
import { isNotImported, TableNotImported } from "./table-not-imported.mjs";

export { isNotImported, TableNotImported };

/** The registry's priority layers, lowest first; a read takes the highest layer that holds the table. */
export const PRIORITY = Object.freeze({ SAMPLE: 0, CATALOG: 10, WORLD: 20, OVERRIDE: 30 });

/**
 * One layer of a rules document, plain JSON.
 * @typedef {object} TableDoc
 * @property {string} id
 * @property {{book?: string, pages?: string}} [source]  where the import read it
 * @property {Record<string, unknown>} [tables]  each table as stored, of whatever shape: a figure table is the figure itself
 * @property {Record<string, object>} [throws]
 * @property {Record<string, string>} [cites]  `{tableId: "RR p. 505"}`
 * @property {Record<string, Record<string, string>>} [subCites]  `{tableId: {subKey: cite}}`
 * @property {Record<string, import("./table-codecs.mjs").Edited>} [edited]  the tables the Judge changed in a WORLD layer decoded from documents, by table id
 * @property {string} [_registeredBy]
 */

/** @typedef {"held"|"pending"|"failed"|"absent"} TableState */

/**
 * The provider a registry asks for a table it does not hold.
 * @typedef {object} TableProvider
 * @property {(docId: string, tableId?: string) => unknown} present
 * @property {(docId: string, tableIds?: string[]) => unknown} ensure
 * @property {(docId: string, tableId: string) => unknown} [decoded]
 * @property {(docId: string) => string[]} [tableIds]
 */

/**
 * The reads a registry offers; a shared copy attached by another module may lack the optional ones.
 * @typedef {object} TableRegistry
 * @property {(docId: string) => boolean} hasDoc
 * @property {(docId: string, tableId: string) => object | null | undefined} getTable
 * @property {(docId: string, priority: number) => TableDoc | null} [getLayer]
 * @property {(docId: string, tableId: string, subKey?: string | null) => string | null} [citeOf]
 * @property {(docId: string, tableId: string) => TableState} [state]
 * @property {(docId: string, tableIds?: string[]) => Promise<void>} [ensure]
 * @property {typeof PRIORITY} [PRIORITY]
 */

/**
 * docId → Map<priority, doc>
 * @type {Map<string, Map<number, TableDoc>>}
 */
const _layers = new Map();

/**
 * Subscribers told which document changed, in subscription order.
 * @type {Set<(docId: string) => void>}
 */
const _listeners = new Set();

/**
 * Subscribe to registry changes: `listener(docId)` runs after a layer of
 * `docId` is registered or removed, on every client: a layer decoded from the
 * rules compendium is re-registered on each client when its documents change. A
 * surface that draws from a table repaints from it, since a read at draw time
 * sees an override or an import only when something redraws. A throwing
 * listener is logged and never blocks the registration or the other listeners.
 * `resetTables` is silent. Returns the function that unsubscribes.
 * @param {(docId: string) => void} listener
 * @returns {() => boolean}
 */
export function onTablesChanged(listener) {
  _listeners.add(listener);
  return () => _listeners.delete(listener);
}

/**
 * Subscribers told a table document of the rules compendium was written.
 * @type {Set<(write: {docId: string, tableIds: string[], userId: string|null}) => void>}
 */
const _writeListeners = new Set();

/**
 * Subscribe to writes of the rules compendium's table documents and of a
 * Judge's table overrides (`setOverride`, `clearOverride`, raised on the
 * writing seat alone, once the setting has stored it):
 * `listener({docId, tableIds, userId})` runs on every client, once per document
 * for a burst of writes (a table with its results is one edit), after this
 * client has re-decoded what it already held. It fires for a table this client
 * never decoded, which `onTablesChanged` does not: the layer of a table nobody
 * here read has not changed. `userId` is the seat that wrote. A figure stored
 * from a table is recomputed by the figure keeper (`lib/rules/figure-keeper.mjs`),
 * the one subscriber of that kind, which picks the one seat that runs the pass.
 * A write by the importer and the hooks of the same write may raise it twice in
 * one import, so a subscriber is idempotent. A delete of a table document this
 * client never loaded raises nothing on a seat other than the one that deleted
 * it (core fires no document hook for it). A throwing listener is logged and
 * blocks no other. Returns the function that unsubscribes.
 * @param {(write: {docId: string, tableIds: string[], userId: string|null}) => void} listener
 */
export function onTablesWritten(listener) {
  _writeListeners.add(listener);
  return () => _writeListeners.delete(listener);
}

/**
 * Tell every `onTablesWritten` subscriber of one document's write; the table source raises it.
 * @param {{docId: string, tableIds: Iterable<string>, userId?: string|null}} write
 */
export function announceTablesWritten({ docId, tableIds, userId = null }) {
  for (const listener of [..._writeListeners]) {
    try {
      listener({ docId, tableIds: [...tableIds], userId });
    } catch (error) {
      console.error("acks-extras | a tables-written listener threw", error);
    }
  }
}

/**
 * Tell every subscriber that `docId` changed.
 * @param {string} docId
 */
function notifyChanged(docId) {
  for (const key of [..._failed]) {
    if (key.startsWith(`${docId}\0`)) _failed.delete(key);
  }
  for (const listener of [..._listeners]) {
    try {
      listener(docId);
    } catch (error) {
      console.error("acks-extras | a tables listener threw", error);
    }
  }
}

/**
 * Register one parsed ruledata document (must carry `id`).
 * @param {TableDoc | null | undefined} doc
 * @param {{priority?: number, source?: string}} [options]  `source` names who registered the layer
 */
export function registerTable(doc, { priority = PRIORITY.SAMPLE, source } = {}) {
  if (!doc?.id) throw new Error("registerTable: document must carry `id`");
  /** @type {Map<number, TableDoc> | undefined} */
  let layers = _layers.get(doc.id);
  if (!layers) {
    layers = new Map(/** @type {[number, TableDoc][]} */);
    _layers.set(doc.id, layers);
  }
  layers.set(priority, source ? { ...doc, _registeredBy: source } : doc);
  notifyChanged(doc.id);
}

/**
 * Register one document at the default priority: `registerTable(doc)`.
 * @param {TableDoc} doc
 */
export function initTables(doc) {
  registerTable(doc);
}

/**
 * Remove one layer of a document (or every layer when no priority given).
 * @param {string} docId
 * @param {{priority?: number}} [options]
 * @returns {boolean}
 */
export function unregisterTable(docId, { priority } = {}) {
  const layers = _layers.get(docId);
  if (!layers) return false;
  if (priority == null) {
    _layers.delete(docId);
    notifyChanged(docId);
    return true;
  }
  const had = layers.delete(priority);
  if (!layers.size) _layers.delete(docId);
  if (had) notifyChanged(docId);
  return had;
}

/** Remove all registered ruledata (tests). */
export function resetTables() {
  _layers.clear();
  _expected.clear();
  _inflight.clear();
  _failed.clear();
  _readModes.clear();
  _missed.clear();
  _sited.clear();
}

/* ------------------------- a table's source ------------------------- */

/**
 * The provider a registry asks for a table it does not hold, `{present(docId,
 * tableId?) → boolean, decoded(docId, tableId) → boolean, tableIds(docId) →
 * string[], ensure(docId, tableIds?) → Promise}`. Three calls answer at once and
 * start no load: `present` whether the provider can supply the document or
 * table, `decoded` whether it has loaded the table, `tableIds` the tables it can
 * supply for the document. `ensure` loads what it is asked for, the whole
 * document when no ids are given, and registers what it loaded as a layer. A
 * provider without `decoded` is read through the layers it registered, and one
 * without `tableIds` cannot be asked for a document's tables. Null while no
 * provider is set, and then no read asks anything and no table is supplied.
 * @type {TableProvider | null}
 */
let _source = null;

/**
 * Loads in flight, `"<docId>\0<tableId>"` (`"<docId>\0*"` for a whole document) → the promise every waiter shares.
 * @type {Map<string, Promise<unknown>>}
 */
const _inflight = new Map();

/**
 * The key one load is held under.
 * @param {string} docId
 * @param {string | null | undefined} tableId
 * @returns {string}
 */
const loadKey = (docId, tableId) => `${docId}\0${tableId ?? "*"}`;

/**
 * Tables the provider can supply whose last load, named or of the whole
 * document, ended without them (`loadKey`s). No read asks for one again, so a
 * render that redraws on a load's end cannot loop on a failing one; only an
 * `ensure` retries it, and a layer of the document registering clears it. A
 * table the provider cannot supply is never kept here: it reads as absent, and
 * becomes pending again once the provider can supply it (an import wrote it).
 * @type {Set<string>}
 */
const _failed = new Set();

/**
 * Whether a layer the source supplies (WORLD, or the OVERRIDE above it) holds
 * `tableId` right now. A sample or catalog layer beneath does not count: a read
 * would answer from it while the imported table is still unloaded.
 * @param {string} docId
 * @param {string} tableId
 * @returns {boolean}
 */
function holds(docId, tableId) {
  const layers = _layers.get(docId);
  if (!layers) return false;
  for (const [priority, doc] of layers) {
    if (priority >= PRIORITY.WORLD && doc.tables?.[tableId] != null) return true;
  }
  return false;
}

/**
 * Whether the provider can supply `tableId` of `docId` (or the document when no table is named); false with no provider.
 * @param {string} docId
 * @param {string} [tableId]
 * @returns {boolean}
 */
function supplies(docId, tableId) {
  try {
    return Boolean(_source?.present(docId, tableId));
  } catch {
    return false;
  }
}

/**
 * Whether the provider has decoded `tableId` of `docId`: its own answer, else what a layer holds where it keeps none.
 * @param {string} docId
 * @param {string} tableId
 * @returns {boolean}
 */
function isDecoded(docId, tableId) {
  try {
    return _source?.decoded ? Boolean(_source.decoded(docId, tableId)) : holds(docId, tableId);
  } catch {
    return false;
  }
}

/**
 * Whether an `ensure` has a load to start for `tableId`: the provider supplies it and has not decoded it, or a layer does not hold it.
 * @param {string} docId
 * @param {string} tableId
 * @returns {boolean}
 */
const needsLoad = (docId, tableId) => (supplies(docId, tableId) ? !isDecoded(docId, tableId) : !holds(docId, tableId));

/**
 * Set the provider that loads tables a read finds absent (see `_source`'s
 * contract above); `null` removes it. One provider at a time: setting a second
 * replaces the first.
 * @param {TableProvider|null} source
 */
export function setTableSource(source) {
  _source = source ?? null;
}

/**
 * Whether the registry can answer for a document or table: a layer holds it, or
 * the provider says it can supply it. With no provider this is what a layer's
 * own document (no table named) or table (one named) already answers.
 * @param {string} docId
 * @param {string} [tableId] omitted: the document as a whole
 * @returns {boolean}
 */
export function present(docId, tableId) {
  if (tableId == null ? _layers.has(docId) : holds(docId, tableId)) return true;
  return supplies(docId, tableId);
}

/**
 * Where one table stands: `held` (a layer holds it, a read answers; or the
 * provider has decoded it to a blank figure with no load in flight, and a read
 * answers as an absent table does), `pending`
 * (the provider can supply it and it is not held yet, or its load is in
 * flight), `failed` (the provider can supply it and a load ended without it: a
 * read answers blank, starts no load, and is never a missed entry; an `ensure`
 * retries it), `absent` (nothing can supply it).
 * @param {string} docId
 * @param {string} tableId
 * @returns {TableState}
 */
export function state(docId, tableId) {
  if (holds(docId, tableId)) return "held";
  if (_inflight.has(loadKey(docId, tableId)) || _inflight.has(loadKey(docId, null))) return "pending";
  if (supplies(docId, tableId) && isDecoded(docId, tableId)) return "held";
  if (!present(docId, tableId)) return "absent";
  return _failed.has(loadKey(docId, tableId)) ? "failed" : "pending";
}

/**
 * Whether every named table is held right now: a layer at WORLD or above holds
 * it, so a read answers from it. Synchronous, and it starts no load. With no
 * table named, the tables the document declared through `expectTables`; a
 * document that declared none is held when such a layer is registered for it
 * and no load of it is running, which cannot tell a partly decoded document
 * from a whole one, so a caller that needs exact tables names them. `held` is
 * the test for a caller that writes only from a table it has; the writer rule
 * is `inHand`'s.
 * @param {string} docId
 * @param {string[]} [tableIds] omitted: every declared table of the document
 * @returns {boolean}
 */
export function held(docId, tableIds) {
  if (tableIds != null) return tableIds.every((id) => state(docId, id) === "held");
  const declared = _expected.get(docId);
  if (declared?.size) return [...declared].every((id) => state(docId, id) === "held");
  const layers = _layers.get(docId);
  if (!layers || [...layers.keys()].every((p) => !(p >= PRIORITY.WORLD))) return false;
  return !_inflight.has(loadKey(docId, null)) && [..._inflight.keys()].every((k) => !k.startsWith(`${docId}\0`));
}

/**
 * Whether a load of any table of `docId` ended without it (`state` `failed`):
 * a read path that starts loads asks this first, since only an explicit
 * `ensure` retries a failed table.
 * @param {string} docId
 * @returns {boolean}
 */
export function hasFailed(docId) {
  for (const key of _failed) {
    if (key.startsWith(`${docId}\0`)) return true;
  }
  return false;
}

/**
 * Whether the tables are settled: every named table is decoded by the provider,
 * or the provider cannot supply it, so a read of it is the blank the feature
 * answers by its own rule. False when any is pending or failed. This is THE
 * WRITER RULE's test: a writer never writes from a table that is not in hand,
 * because a table that has not loaded reads blank only for want of a load, and
 * a figure derived from that blank would be stored as if the table were empty.
 * Code that stores a figure derived from a table (a token's senses, an effect's
 * weight, a threshold, a payday's due list) writes only where this is true; a
 * writer that has no loaded table `ensure`s it first (an action may) or skips
 * and writes on the first landing (`onTablesChanged`, `onTablesWritten`), and
 * one that runs at load starts no load.
 *
 * Synchronous, and it asks the provider, never a layer: a copy of a table left
 * in a setting makes `held` true while the provider has not decoded it. With no
 * provider nothing can supply a table, so every table is in hand.
 * @param {string} docId
 * @param {string[]} [tableIds] omitted: every table the provider can supply for the document
 * @returns {boolean}
 */
export function inHand(docId, tableIds) {
  if (!_source) return true;
  let ids = tableIds;
  if (ids == null) {
    try {
      ids = _source.tableIds?.(docId) ?? [];
    } catch {
      ids = [];
    }
  }
  return ids.every((id) => !supplies(docId, id) || isDecoded(docId, id));
}

/**
 * Load tables before a read that must not see them missing. Resolves once every
 * named table (the whole document when `tableIds` is omitted) has been loaded
 * or has failed to load, and never rejects: a failed load is logged, marks each
 * table it did not deliver `failed`, and the read that follows answers as an
 * absent table does. A table the provider has decoded, and a load already in
 * flight, are not asked for again; a failed table is, since `ensure` is the one
 * retry. The whole document is the tables the provider lists for it that it has
 * not decoded, so a document in hand resolves with no call to the provider.
 * Without a provider it resolves at once.
 * @param {string} docId
 * @param {string[]} [tableIds] omitted: the whole document; an empty list loads nothing
 * @returns {Promise<void>}
 */
export function ensure(docId, tableIds) {
  const source = _source;
  if (!source || !docId) return Promise.resolve();
  /** @type {string[] | null} */
  let named = tableIds == null ? null : [...tableIds];
  if (named == null && typeof source.tableIds === "function") {
    try {
      named = source.tableIds(docId);
    } catch {
      named = null;
    }
  }
  /** @type {(string | null)[]} */
  const wanted = Array.isArray(named) ? [...new Set(named)].filter((id) => needsLoad(docId, id)) : [null];
  /** @type {Promise<unknown>[]} */
  const waits = [];
  /** @type {(string | null)[]} */
  const fresh = [];
  for (const id of wanted) {
    const running = _inflight.get(loadKey(docId, id)) ?? (id == null ? null : _inflight.get(loadKey(docId, null)));
    if (running) waits.push(running);
    else fresh.push(id);
  }
  if (fresh.length) {
    const loadIds = fresh.filter((id) => id != null);
    // The executor turns a synchronous throw of the provider into a rejection.
    const started = new Promise((resolve) => {
      resolve(source.ensure(docId, fresh[0] == null ? undefined : loadIds));
    });
    const load = started
      .catch((/** @type {unknown} */ error) => {
        console.error(`acks-extras | loading "${docId}" failed`, error);
      })
      .finally(() => {
        for (const id of fresh) {
          if (_inflight.get(loadKey(docId, id)) === load) _inflight.delete(loadKey(docId, id));
        }
        for (const id of fresh) {
          if (id != null && supplies(docId, id) && !isDecoded(docId, id)) _failed.add(loadKey(docId, id));
        }
      });
    for (const id of fresh) {
      _failed.delete(loadKey(docId, id));
      _inflight.set(loadKey(docId, id), load);
    }
    waits.push(load);
  }
  return Promise.all(waits).then(() => undefined);
}

/** Resolves once no load is in flight, including loads begun while it waits. Never rejects. */
export async function settled() {
  while (_inflight.size) await Promise.all([..._inflight.values()]);
}

/**
 * A read found `tableId` of `docId` missing: start its load when it is pending,
 * which a `failed` table is not. The read still answers as missing.
 * @param {TableRegistry} reg
 * @param {string} docId
 * @param {string} tableId
 */
function askSource(reg, docId, tableId) {
  try {
    if (reg.state?.(docId, tableId) === "pending") void reg.ensure?.(docId, [tableId]);
  } catch {
    /* a read never fails for want of a load */
  }
}

/* ------------------------- missed entries ------------------------- */

/** A read mode: `report` counts a missed entry and answers blank, `refuse` throws `TableNotInHand`. */
const READ_MODES = Object.freeze(["report", "refuse"]);

/** The read mode of a document no one set: a single constant a rollout flips. */
export const DEFAULT_READ_MODE = "report";

/**
 * docId → the read mode set for it.
 * @type {Map<string, "report"|"refuse">}
 */
const _readModes = new Map();

/**
 * Set how a document's reads answer a missed entry (`"report"` or `"refuse"`).
 * @param {string} docId
 * @param {"report"|"refuse"} mode
 */
export function setReadMode(docId, mode) {
  if (!READ_MODES.includes(mode)) throw new Error(`setReadMode: unknown mode "${mode}"`);
  _readModes.set(docId, mode);
}

/**
 * @param {string} docId
 * @returns {"report"|"refuse"} how a document's reads answer a missed entry
 */
export function readMode(docId) {
  return _readModes.get(docId) ?? DEFAULT_READ_MODE;
}

/**
 * The error a read of a `refuse` document throws for a table that is pending: a
 * load the update's entry should have awaited did not run. Carries the
 * document and table ids. A reader never catches it to read blank; the entry's
 * refusal does.
 */
export class TableNotInHand extends Error {
  /**
   * @param {string} docId
   * @param {string} tableId
   */
  constructor(docId, tableId) {
    super(`table "${tableId}" of "${docId}" is not in hand: its load did not run at the entry`);
    this.name = "TableNotInHand";
    this.docId = docId;
    this.tableId = tableId;
  }
}

/**
 * Whether a thrown value is a `TableNotInHand`, whichever copy of this module made it.
 * @param {unknown} err
 * @returns {err is TableNotInHand}
 */
export const isNotInHand = (err) => err instanceof TableNotInHand || (isRecord(err) && err["name"] === "TableNotInHand");

/** Depth of the `peeking` scopes open now. */
let _peeking = 0;

/**
 * Run `fn` in the lenient scope a core synchronous path reads in (a render hook
 * that redraws once when the load lands): a read of a pending table inside it
 * answers blank and starts its load, and is neither counted as a missed entry
 * nor refused, whatever the document's read mode. Synchronous: the scope ends
 * when `fn` returns, so an `await` inside it leaves the scope. Nests, and
 * restores on a throw.
 * @template T
 * @param {() => T} fn
 * @returns {T} what `fn` returns
 */
export function peeking(fn) {
  _peeking++;
  try {
    return fn();
  } finally {
    _peeking--;
  }
}

/** How many reads of a pending table have been logged: the last sequence number given, never reset. */
let _readSeq = 0;

/**
 * docId → the sequence number of its latest read of a pending table (`logRead`).
 * @type {Map<string, number>}
 */
const _lastRead = new Map();

/**
 * Log a read of a pending table of `docId`, whatever the document's read mode, before it is refused or counted.
 * @param {string} docId
 */
function logRead(docId) {
  _lastRead.set(docId, ++_readSeq);
}

/**
 * The current read mark: pass it to `readsSince` after work that may read tables.
 * @returns {number}
 */
export function readMark() {
  return _readSeq;
}

/**
 * The documents a pending table of which was read after `mark`, in the order first read since; a `failed` or `absent` table is never logged. A read made by anything running meanwhile is included.
 * @param {number} mark a `readMark()` taken earlier
 * @returns {string[]}
 */
export function readsSince(mark) {
  return [..._lastRead].filter(([, seq]) => seq > mark).sort((a, b) => a[1] - b[1]).map(([docId]) => docId);
}

/** @typedef {{docId: string, tableId: string, site: string, count: number, commands: Record<string, number>}} MissedEntry */

/**
 * `"<docId>\0<tableId>\0<site>"` → `{docId, tableId, site, count, commands}`: the missed entries of `report` documents.
 * @type {Map<string, MissedEntry>}
 */
const _missed = new Map();

/**
 * `"<docId>\0<tableId>"` → how many of its misses had their call site read.
 * @type {Map<string, number>}
 */
const _sited = new Map();

/**
 * How many misses of one table have their call site read from a stack; later
 * misses of it are counted under `"(more)"`. A stack costs more than the read it
 * reports, and a hot path (an actor's prepare on a cold seat) would pay it on
 * every call: a bound of the module's choosing.
 */
const SITE_SAMPLES = 20;

/** How many frames a missed read's stack keeps: enough to reach a command's wrapper below the readers it went through. */
const STACK_FRAMES = 120;

/**
 * The name a rule-set command's wrapper carries, this and the set's serial
 * (`lib/rules/rule-set.mjs`). A read made inside a command's awaited chain has
 * the wrapper's frame in its stack, and a read made beside it (a hook, a timer)
 * has not, so a missed entry counts the commands it was read under
 * (`commands`), whatever else was running.
 */
export const COMMAND_FRAME = "acksExtrasRuleCommand";

/** How many commands are running. While one is, every missed read takes its stack, so the commands it was read under are found. */
let _running = 0;

/**
 * Count a command in (`1`) or out (`-1`); `lib/rules/rule-set.mjs`'s wrapper alone calls it.
 * @param {number} delta
 */
export function commandRunning(delta) {
  _running += delta;
}

/**
 * The current stack, `STACK_FRAMES` deep.
 * @returns {string}
 */
function readStack() {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = STACK_FRAMES;
  try {
    return new Error().stack ?? "";
  } finally {
    Error.stackTraceLimit = limit;
  }
}

/**
 * The first frame of `stack` outside the registry and its source: where the read was made from.
 * @param {string} stack
 * @returns {string}
 */
function siteIn(stack) {
  const lines = stack.split("\n").slice(1);
  const frame = lines.find((line) => !/\/(?:lib\/tables|location\/table-source)\.mjs[:)]/u.test(line.replaceAll("\\", "/")));
  return frame ? frame.trim().replace(/^at\s+/u, "") : "unknown";
}

/**
 * The serials of the commands whose wrapper frames `stack` holds.
 * @param {string} stack
 * @returns {Set<string>}
 */
const commandsIn = (stack) => new Set([...stack.matchAll(new RegExp(`${COMMAND_FRAME}(\\d+)`, "gu"))].flatMap((match) => match[1] ?? []));

/**
 * The missed entries counted so far, one per document, table and call site:
 * `{docId, tableId, site, count, commands}`, `commands` the reads of `count`
 * made inside a command, by the serial of its set (`COMMAND_FRAME`).
 * @returns {MissedEntry[]}
 */
export function missedEntries() {
  return [..._missed.values()].map((entry) => ({ ...entry, commands: { ...entry.commands } }));
}

/** Forget the missed entries counted so far. */
export function resetMissedEntries() {
  _missed.clear();
  _sited.clear();
}

/**
 * A read of `tableId` of `docId` is about to answer blank for want of a table:
 * when the table is pending and no `peeking` scope is open, a `refuse` document
 * throws `TableNotInHand` and a `report` document counts the miss by call site,
 * and by the commands it was read under while one is running. Any other state,
 * a failed table included, is not a missed entry. Throws before the caller
 * starts a load. `stackOf` is a stack shared by one call's reads.
 * @param {string} docId
 * @param {string} tableId
 * @param {() => string} [stackOf]
 */
function missedRead(docId, tableId, stackOf = readStack) {
  if (_peeking || state(docId, tableId) !== "pending") return;
  logRead(docId);
  if (readMode(docId) === "refuse") throw new TableNotInHand(docId, tableId);
  const table = `${docId}\0${tableId}`;
  const sampled = _sited.get(table) ?? 0;
  const stack = sampled < SITE_SAMPLES || _running ? stackOf() : null;
  if (stack != null && sampled < SITE_SAMPLES) _sited.set(table, sampled + 1);
  const site = stack == null ? "(more)" : siteIn(stack);
  const key = `${table}\0${site}`;
  let entry = _missed.get(key);
  if (!entry) _missed.set(key, (entry = { docId, tableId, site, count: 0, commands: {} }));
  entry.count++;
  if (_running && stack != null) {
    for (const serial of commandsIn(stack)) entry.commands[serial] = (entry.commands[serial] ?? 0) + 1;
  }
}

/**
 * The tables of `docId` the provider can supply that are pending, in the provider's order; none with no provider or one that cannot list.
 * @param {string} docId
 * @returns {string[]}
 */
function pendingTables(docId) {
  /** @type {string[]} */
  let ids;
  try {
    ids = _source?.tableIds?.(docId) ?? [];
  } catch {
    ids = [];
  }
  return ids.filter((id) => state(docId, id) === "pending");
}

/* ------------------------- expectations ------------------------- */
/**
 * docId → Set<tableId> that consumer modules declare they will read.
 * @type {Map<string, Set<string>>}
 */
const _expected = new Map();

/**
 * Declare tables a consumer expects a document to carry. Import/materialize
 * UX uses this to name what is missing and to generate EMPTY placeholder
 * tables (first of their kind) that a GM can fill or replace by drag-drop.
 * @param {string} docId
 * @param {Iterable<string>} [tableIds]
 */
export function expectTables(docId, tableIds = []) {
  if (!docId) return;
  let set = _expected.get(docId);
  if (!set) _expected.set(docId, (set = new Set()));
  for (const id of tableIds) set.add(id);
}

/**
 * Everything declared via expectTables: [{docId, tableIds}].
 * @returns {{docId: string, tableIds: string[]}[]}
 */
export function expectedTables() {
  return [..._expected.entries()].map(([docId, set]) => ({ docId, tableIds: [...set] }));
}

/**
 * Which of the documents a feature reads are NOT fully supplied: one entry per
 * incomplete document, `{docId, expected, present, missing, incomplete}`
 * (table ids). `incomplete` lists `{tableId, rows}` for each present table that
 * holds rows the import could not read (see `incompleteRows`); a document whose
 * tables all arrived but not all their rows is still reported, with `missing`
 * empty. A document nothing declared has every table it holds checked.
 *
 * Registration of an id is not presence of its tables, so a missing-tables
 * notice asks this and never `hasDoc`: a module's own automation layer can
 * claim an id while supplying none of the tables consumers declared.
 *
 * A document nothing declared through `expectTables` can only be judged on its
 * id, and is reported with empty table lists when no layer holds it.
 *
 * A table the source can supply but no layer holds yet (unread in the rules
 * compendium) counts as supplied: it is imported, only not loaded. Its rows are
 * checked for gaps once it is held.
 * @param {Iterable<string>} [docIds]
 * @returns {{docId: string, expected: string[], present: string[], missing: string[], incomplete: {tableId: string, rows: string[]}[]}[]}
 */
export function missingCoverage(docIds = []) {
  /** @type {ReturnType<typeof missingCoverage>} */
  const out = [];
  for (const docId of docIds) {
    const expected = [...(_expected.get(docId) ?? [])];
    if (!expected.length) {
      if (!_layers.has(docId)) {
        if (!present(docId)) out.push({ docId, expected, present: [], missing: [], incomplete: [] });
        continue;
      }
      const incomplete = incompleteOf(docId, Object.keys(mergedDoc(docId).tables ?? {}));
      if (incomplete.length) out.push({ docId, expected, present: [], missing: [], incomplete });
      continue;
    }
    /** @type {Record<string, unknown>} */
    let tables = {};
    try {
      tables = mergedDoc(docId).tables ?? {};
    } catch {
      tables = {}; // unregistered: an expected table the source cannot supply is missing
    }
    /** @param {string} id */
    const isSupplied = (id) => tables[id] != null || present(docId, id);
    const supplied = expected.filter(isSupplied);
    const incomplete = incompleteOf(docId, supplied.filter((id) => tables[id] != null));
    if (supplied.length === expected.length && !incomplete.length) continue;
    out.push({ docId, expected, present: supplied, missing: expected.filter((id) => !isSupplied(id)), incomplete });
  }
  return out;
}

/**
 * `{tableId, rows}` for each of `tableIds` holding rows an import could not read.
 * @param {string} docId
 * @param {string[]} tableIds
 * @returns {{tableId: string, rows: string[]}[]}
 */
function incompleteOf(docId, tableIds) {
  return tableIds.map((tableId) => ({ tableId, rows: incompleteRows(docId, tableId) })).filter((t) => t.rows.length);
}

/**
 * Whether the registry can answer for a document: any layer of `docId` is
 * registered, or, for a document in `refuse` mode, the provider can supply it,
 * so the read that follows (`getDoc`) is the one that refuses a table not in
 * hand. Never counts a missed entry.
 * @param {string} docId
 * @returns {boolean}
 */
export function hasDoc(docId) {
  return _layers.has(docId) || (readMode(docId) === "refuse" && supplies(docId));
}

/**
 * Every registered layer, for missing-tables UX and diagnostics.
 * @returns {{id: string, priority: number, source: string | null}[]}
 */
export function docInfo() {
  /** @type {ReturnType<typeof docInfo>} */
  const out = [];
  for (const [id, layers] of _layers) {
    for (const [priority, doc] of layers) {
      out.push({ id, priority, source: doc._registeredBy ?? doc.source?.book ?? null });
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id) || a.priority - b.priority);
}

/**
 * The ruledata document, layered per table (see header). A read while any table
 * the provider can supply for the document is pending is a missed entry, one
 * for each such table: a `refuse` document throws `TableNotInHand` for the
 * first, a `report` one counts them and answers as it always has. It starts no
 * load. Outside a `peeking` scope only. A `refuse` document the provider
 * supplies, with no layer and no table pending (every load failed), answers
 * `{id, tables: {}}`: the blank a failed table reads, not an unregistered
 * document.
 * @param {string} docId
 * @returns {TableDoc}
 */
export function getDoc(docId) {
  const pending = _peeking ? [] : pendingTables(docId);
  const [firstPending] = pending;
  if (firstPending !== undefined) {
    if (readMode(docId) === "refuse") {
      logRead(docId);
      throw new TableNotInHand(docId, firstPending);
    }
    // One stack read for the call, shared by its tables.
    /** @type {string | null} */
    let stack = null;
    const stackOf = () => (stack ??= readStack());
    for (const tableId of pending) missedRead(docId, tableId, stackOf);
  }
  if (!_layers.has(docId) && readMode(docId) === "refuse" && supplies(docId)) return { id: docId, tables: {} };
  return mergedDoc(docId);
}

/**
 * The merged document without the read contract: the registry's own reads use it, and none of them is a missed entry.
 * @param {string} docId
 * @returns {TableDoc}
 */
function mergedDoc(docId) {
  const layers = _layers.get(docId);
  if (!layers?.size) throw new Error(`getDoc: ruledata "${docId}" not registered`);
  const ordered = [...layers].sort(([a], [b]) => a - b);
  const [only] = ordered;
  if (ordered.length === 1 && only) return only[1];
  /** @type {Record<string, unknown>} */
  const tables = {};
  /** @type {Record<string, object>} */
  const throwDefs = {};
  /** @type {{tables: Record<string, unknown>, throws?: Record<string, object>, [key: string]: unknown}} */
  const out = { tables, throws: throwDefs };
  for (const [, doc] of ordered) {
    Object.assign(tables, doc.tables);
    Object.assign(throwDefs, doc.throws);
    for (const [k, v] of Object.entries(doc)) {
      if (k !== "tables" && k !== "throws") out[k] = v;
    }
  }
  if (!Object.keys(throwDefs).length) delete out.throws;
  return { ...out, id: docId };
}

/**
 * One layer of a document exactly as registered, or null; never merged. An
 * import that merges into what it imported before reads its own layer this
 * way, since `getDoc` would carry a GM's override or a shipped sample down into
 * the import.
 * @param {string} docId
 * @param {number} priority
 * @returns {TableDoc | null}
 */
export function getLayer(docId, priority) {
  return _layers.get(docId)?.get(priority) ?? null;
}

/**
 * Whether a layer's `edited` mark names the table, or only its row `part` where one is asked: the Judge changed a row the import wrote, added one, or changed the table's columns.
 * @param {TableDoc | null | undefined} layer
 * @param {string} tableId
 * @param {string | null} [part]
 * @returns {boolean}
 */
function markedEdited(layer, tableId, part = null) {
  const mark = layer?.edited?.[tableId];
  if (!mark) return false;
  return part === null || mark.columns || mark.parts.includes(part);
}

/**
 * Whether the figure is the Judge's: the override layer holds the table, or the
 * WORLD layer marks it edited (a row the import wrote was changed, or a row or
 * column added). The one test a "where did this figure come from" reader makes
 * before asking `citeOf` for a page. `part` narrows the ask to one row of the
 * table, by the part its stamp carries; a changed column set counts for every row.
 * @param {string} docId
 * @param {string} tableId
 * @param {string | null} [part]
 * @returns {boolean}
 */
export function isOverridden(docId, tableId, part = null) {
  return getLayer(docId, PRIORITY.OVERRIDE)?.tables?.[tableId] != null || markedEdited(getLayer(docId, PRIORITY.WORLD), tableId, part);
}

/**
 * One table of a ruledata document. Throws `TableNotImported` when the table is not held. A table
 * that is pending is a missed entry: a `refuse` document throws
 * `TableNotInHand` and starts no load, a `report` one counts it and starts its
 * load where the provider can supply it, and a caller that cannot accept the
 * throw awaits `ensure(docId, [tableId])` first. A `failed` table throws as an
 * absent one does and starts nothing.
 * @param {string} docId
 * @param {string} tableId
 * @returns {object}
 */
export function getTable(docId, tableId) {
  const table = _layers.has(docId) ? mergedDoc(docId).tables?.[tableId] : null;
  if (table == null) {
    missedRead(docId, tableId);
    askSource(registry(), docId, tableId);
    throw new TableNotImported(docId, tableId);
  }
  return table;
}

/**
 * The registry a read goes through, resolved at call time: the family's shared
 * `acksExtras.lib.tables` where one is attached, else this module's own.
 * @returns {TableRegistry}
 */
function registry() {
  const shared = /** @type {{acksExtras?: {lib?: {tables?: TableRegistry}}}} */ (globalThis).acksExtras?.lib?.tables;
  return shared ?? { hasDoc, getTable, getLayer, citeOf, state, ensure, PRIORITY };
}

/**
 * One table of a ruledata document, or `null` when the document is not
 * imported, holds no such table, or the registry cannot answer. For a reader
 * that degrades gracefully; a feature that requires the table uses `getTable`
 * and surfaces the missing-tables notice. A table is returned as stored, of
 * whatever shape, so a caller that wants an object checks it. A pending table
 * is a missed entry as `getTable` has it, and `TableNotInHand` is the one
 * throw this does not turn into `null`.
 * @param {string} docId
 * @param {string} tableId
 * @returns {object|null}
 */
export function optTable(docId, tableId) {
  const reg = registry();
  try {
    if (reg.hasDoc(docId)) {
      const found = reg.getTable(docId, tableId) ?? null;
      if (found != null) return found;
    } else {
      missedRead(docId, tableId);
    }
  } catch (error) {
    if (isNotInHand(error)) throw error;
    /* a missing table is the answer below */
  }
  // A cold table answers null now and starts loading; a reader that must not see it missing awaits `ensure` first.
  askSource(reg, docId, tableId);
  return null;
}

/**
 * Where a table's figures come from right now: `override` when a Judge's
 * layer holds the table or the Judge changed what the import wrote
 * (`isOverridden`), `imported` with the page it was read from, else
 * `missing`. `citeOf` answers null for both an override and an absent table,
 * so the layer is asked first. A caller whose figure is narrower than the
 * table (a table that holds the rest of its page but not this figure) passes
 * `read` false for `missing`.
 * @param {string} docId
 * @param {string} tableId
 * @param {boolean} [read] whether the figure itself was read; true when left out
 * @returns {{state: "override"|"imported"|"missing", cite: string|null}}
 */
export function optOrigin(docId, tableId, read = true) {
  if (!read || !optTable(docId, tableId)) return { state: "missing", cite: null };
  const reg = registry();
  if (reg.PRIORITY && (reg.getLayer?.(docId, reg.PRIORITY.OVERRIDE)?.tables?.[tableId] != null || markedEdited(reg.getLayer?.(docId, reg.PRIORITY.WORLD), tableId))) return { state: "override", cite: null };
  return { state: "imported", cite: reg.citeOf?.(docId, tableId) ?? null };
}

/**
 * @param {string} docId
 * @param {string} throwId
 * @returns {object} one throw definition of a ruledata document
 */
export function getThrowDef(docId, throwId) {
  const doc = mergedDoc(docId);
  const def = doc.throws?.[throwId];
  if (!def) throw new Error(`getThrowDef: no throw "${throwId}" in ruledata "${docId}"`);
  return def;
}

/**
 * Whether a row is the placeholder an import leaves where the page held no such
 * row (`{__missing: true}`, plus whatever key it was emitted under). The
 * placeholder stays in the stored table so a later import can see the gap, and
 * no read may treat it as a row: it carries no bounds and no values.
 * @param {unknown} row
 * @returns {row is Record<string, unknown> & {__missing: true}}
 */
export function isMissingRow(row) {
  return row != null && typeof row === "object" && "__missing" in row && row.__missing === true;
}

/**
 * The first row of `rows` satisfying `test`, never a missing-row placeholder.
 * @template T
 * @param {ReadonlyArray<T> | null | undefined} rows
 * @param {(row: T) => boolean} test
 * @returns {T | undefined}
 */
export function findRow(rows, test) {
  return (rows ?? []).find((r) => !isMissingRow(r) && test(r));
}

/**
 * Find the row of a bracket table whose [min, max] contains `value`.
 * Rows with a null/undefined max are open-ended; a missing-row placeholder
 * (no bounds) never matches.
 * @param {ReadonlyArray<Record<string, unknown> | null | undefined> | null | undefined} rows
 * @param {number} value
 * @param {string} [minKey]
 * @param {string} [maxKey]
 * @returns {Record<string, unknown> | null | undefined}
 */
export function bracketRow(rows, value, minKey = "min", maxKey = "max") {
  return findRow(rows, (r) => {
    const lo = r?.[minKey];
    const hi = r?.[maxKey];
    return value >= Number(lo ?? -Infinity) && (hi == null || value <= Number(hi));
  });
}

/**
 * The one die a bracket table rolled on a single die is thrown with, read from
 * its own rows: as many faces as its highest band edge reaches. It holds for a
 * table whose bands run up from 1, or from a lowest band open below, which is
 * what a modifier applied to the throw needs. Null when no row carries an edge.
 * @param {ReadonlyArray<Record<string, unknown> | null | undefined> | null | undefined} rows
 * @param {string} [minKey]
 * @param {string} [maxKey]
 * @returns {string | null}
 */
export function bandDie(rows, minKey = "min", maxKey = "max") {
  const edges = (rows ?? []).flatMap((r) => (r && !isMissingRow(r) ? [r[maxKey], r[minKey]] : [])).map(Number).filter(Number.isInteger);
  const top = edges.length ? Math.max(...edges) : 0;
  return top > 0 ? `1d${top}` : null;
}

/** Deepest nesting `missingRowKeys` follows inside one table. */
const INCOMPLETE_DEPTH = 6;

/**
 * The rows of one table value that an import could not read, as identifiers safe
 * to show a Judge: a keyed row reports its key, an array row its first scalar
 * field (the key field the extractor emits first) or its index, nested rows their
 * dotted path. Never row content beyond that key.
 *
 * @param {unknown} table - one table exactly as stored
 * @returns {string[]}
 */
export function missingRowKeys(table) {
  /** @type {string[]} */
  const out = [];
  /**
   * @param {unknown} node
   * @param {(string | number)[]} path
   * @param {number} depth
   */
  const walk = (node, path, depth) => {
    if (node == null || typeof node !== "object" || depth > INCOMPLETE_DEPTH) return;
    const isArray = Array.isArray(node);
    /** @type {[string | number, unknown][]} */
    const entries = isArray ? node.map((/** @type {unknown} */ v, /** @type {number} */ i) => [i, v]) : Object.entries(node);
    for (const [k, v] of entries) {
      if (isMissingRow(v)) {
        const key = isArray ? Object.values(v).find((x) => typeof x === "string" || typeof x === "number") : null;
        out.push([...path, typeof key === "string" || typeof key === "number" ? key : k].join("."));
      } else {
        walk(v, [...path, k], depth + 1);
      }
    }
  };
  walk(table, [], 0);
  return out;
}

/**
 * The rows of one registered table an import could not read (see
 * `missingRowKeys`). Reads the merged document, so the layer a read would take
 * the table from decides. Empty for an unregistered document or table.
 *
 * @param {string} docId
 * @param {string} tableId
 * @returns {string[]}
 */
export function incompleteRows(docId, tableId) {
  try {
    return missingRowKeys(mergedDoc(docId).tables?.[tableId]);
  } catch {
    return [];
  }
}

/* ------------------------- where a table was read ------------------------- */

/**
 * The page a table was read from, as its importer recorded it in the
 * document's `cites` (`{tableId: "RR p. 505"}`), else the document's own
 * `source.pages`; with `subKey`, the page of that sub-table (or keyed row) from
 * `subCites` (`{tableId: {subKey: cite}}`) first. Answers for the layer a read
 * takes the table from, and null
 * when that layer is a Judge's override or a module's sample: neither holds a
 * page's rows, so neither has a page to point at. A table no layer holds starts
 * its load where the provider can supply it, and answers null meanwhile.
 * @param {string} docId
 * @param {string} tableId
 * @param {string | null} [subKey]
 * @returns {string | null}
 */
export function citeOf(docId, tableId, subKey = null) {
  const layers = _layers.get(docId);
  const top = layers?.size ? [...layers.keys()].sort((a, b) => b - a).find((p) => layers.get(p)?.tables?.[tableId] != null) : null;
  if (top == null) askSource(registry(), docId, tableId);
  if (!layers || top == null || top === PRIORITY.OVERRIDE || top === PRIORITY.SAMPLE) return null;
  const doc = layers.get(top);
  return (subKey == null ? null : doc?.subCites?.[tableId]?.[subKey]) ?? doc?.cites?.[tableId] ?? doc?.source?.pages ?? null;
}

/* ------------------------- a printed result's words ------------------------- */

/**
 * The words a table prints for one result, in either form a table holds them
 * in: the string itself, or a row's `{text}`. Null for a key the import did not
 * read (a missing row, a blank, any other kind), so a card names the result
 * alone and no empty block stands in its place.
 *
 * @param {Record<string, unknown>|null|undefined} table the table's JSON
 * @param {string} key the result's key in it
 * @returns {string|null}
 */
export function resultText(table, key) {
  const cell = table?.[key];
  const text = isRecord(cell) ? cell["text"] : cell;
  return typeof text === "string" && text.trim() ? text.trim() : null;
}

/* ------------------------- a printed quantity ------------------------- */

/**
 * A printed quantity in its one stored shape, `{value, atLeast, per}`, from
 * either form a table holds it in: a bare number, or that object. `atLeast`
 * marks a floor, met by the value or anything more; `per` names the unit the
 * value is counted out in, once per unit. Null for anything holding no
 * number, so a reader refuses instead of reading 0.
 *
 * @param {unknown} x
 * @returns {{value: number, atLeast: boolean, per: string|null}|null}
 */
export function quantity(x) {
  if (typeof x === "number") return Number.isFinite(x) ? { value: x, atLeast: false, per: null } : null;
  if (!isRecord(x) || x["value"] == null || x["value"] === "") return null;
  const value = Number(x["value"]);
  if (!Number.isFinite(value)) return null;
  const rawPer = x["per"];
  const per = typeof rawPer === "string" && rawPer.trim() ? rawPer.trim() : null;
  return { value, atLeast: x["atLeast"] === true, per };
}

/**
 * Whether `amount` meets a quantity read as a threshold: its value or more
 * when it is a floor, exactly its value otherwise. False when either side
 * holds no number.
 * @param {unknown} q
 * @param {unknown} amount
 * @returns {boolean}
 */
export function meetsQuantity(q, amount) {
  const n = quantity(q);
  const a = typeof amount === "number" ? amount : Number.NaN;
  if (!n || !Number.isFinite(a)) return false;
  return n.atLeast ? a >= n.value : a === n.value;
}

/**
 * A quantity counted out: its value once per unit of `count` when it names a
 * `per` unit, its value alone when it does not. Null when it holds no number,
 * or names a unit and `count` is not a number.
 * @param {unknown} q
 * @param {unknown} [count]
 * @returns {number | null}
 */
export function scaleQuantity(q, count = 1) {
  const n = quantity(q);
  if (!n) return null;
  if (!n.per) return n.value;
  return typeof count === "number" && Number.isFinite(count) ? n.value * count : null;
}
