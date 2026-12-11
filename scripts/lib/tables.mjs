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
 */

/** The registry's priority layers, lowest first; a read takes the highest layer that holds the table. */
export const PRIORITY = Object.freeze({ SAMPLE: 0, CATALOG: 10, WORLD: 20, OVERRIDE: 30 });

/** docId → Map<priority, doc> */
const _layers = new Map();

/** Subscribers told which document changed, in subscription order. */
const _listeners = new Set();

/**
 * Subscribe to registry changes: `listener(docId)` runs after a layer of
 * `docId` is registered or removed, on every client: a layer decoded from the
 * rules compendium is re-registered on each client when its documents change. A
 * surface that draws from a table repaints from it, since a read at draw time
 * sees an override or an import only when something redraws. A throwing
 * listener is logged and never blocks the registration or the other listeners.
 * `resetTables` is silent. Returns the function that unsubscribes.
 */
export function onTablesChanged(listener) {
  _listeners.add(listener);
  return () => _listeners.delete(listener);
}

/** Subscribers told a table document of the rules compendium was written. */
const _writeListeners = new Set();

/**
 * Subscribe to writes of the rules compendium's table documents:
 * `listener({docId, tableIds, userId})` runs on every client, once per document
 * for a burst of writes (a table with its results is one edit), after this
 * client has re-decoded what it already held. It fires for a table this client
 * never decoded, which `onTablesChanged` does not: the layer of a table nobody
 * here read has not changed. `userId` is the seat that wrote, so a derived
 * figure is recomputed by the writing seat alone (`userId === game.userId`).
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

/** Tell every `onTablesWritten` subscriber of one document's write; the table source raises it. */
export function announceTablesWritten({ docId, tableIds, userId = null }) {
  for (const listener of [..._writeListeners]) {
    try {
      listener({ docId, tableIds: [...tableIds], userId });
    } catch (err) {
      console.error("acks-extras | a tables-written listener threw", err);
    }
  }
}

/** Tell every subscriber that `docId` changed. */
function notifyChanged(docId) {
  for (const key of [..._failedAt.keys()]) if (key.startsWith(`${docId}\0`)) _failedAt.delete(key);
  for (const listener of [..._listeners]) {
    try {
      listener(docId);
    } catch (err) {
      console.error("acks-extras | a tables listener threw", err);
    }
  }
}

/** Register one parsed ruledata document (must carry `id`). */
export function registerTable(doc, { priority = PRIORITY.SAMPLE, source } = {}) {
  if (!doc?.id) throw new Error("registerTable: document must carry `id`");
  let layers = _layers.get(doc.id);
  if (!layers) _layers.set(doc.id, (layers = new Map()));
  layers.set(priority, source ? { ...doc, _registeredBy: source } : doc);
  notifyChanged(doc.id);
}

/** Register one document at the default priority: `registerTable(doc)`. */
export function initTables(doc) {
  registerTable(doc);
}

/** Remove one layer of a document (or every layer when no priority given). */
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
  _failedAt.clear();
}

/* ------------------------- a table's source ------------------------- */

/**
 * The provider a registry asks for a table it does not hold, `{present(docId,
 * tableId?) → boolean, ensure(docId, tableIds?) → Promise}`: `present` answers
 * at once whether the provider can supply the document or table, `ensure`
 * loads it and registers what it loaded as a layer. Null while no provider is
 * set, and then no read asks anything.
 */
let _source = null;

/** Loads in flight, `"<docId>\0<tableId>"` (`"<docId>\0*"` for a whole document) → the promise every waiter shares. */
const _inflight = new Map();

/** The key one load is held under. */
const loadKey = (docId, tableId) => `${docId}\0${tableId ?? "*"}`;

/**
 * Tables the provider said it could supply whose last load still ended without
 * them, `loadKey` → when it ended: a read does not ask for one again within
 * `LOAD_RETRY_MS`, so a render that redraws on a load's end cannot loop on a
 * failing one. A layer of the document registering, or an `ensure`, clears it.
 * A table the provider cannot supply is never marked: it reads as absent, and
 * becomes pending again once the provider can supply it (an import wrote it).
 */
const _failedAt = new Map();

/** How long a failed load keeps reads from asking for the same table again: a timing choice of the module. */
const LOAD_RETRY_MS = 30_000;

/**
 * Whether a layer the source supplies (WORLD, or the OVERRIDE above it) holds
 * `tableId` right now. A sample or catalog layer beneath does not count: a read
 * would answer from it while the imported table is still unloaded.
 */
function holds(docId, tableId) {
  const layers = _layers.get(docId);
  if (!layers) return false;
  for (const [priority, doc] of layers) if (priority >= PRIORITY.WORLD && doc?.tables?.[tableId] != null) return true;
  return false;
}

/**
 * Set the provider that loads tables a read finds absent (see `_source`'s
 * contract above); `null` removes it. One provider at a time: setting a second
 * replaces the first.
 * @param {{present: Function, ensure: Function}|null} source
 */
export function setTableSource(source) {
  _source = source ?? null;
}

/**
 * Whether the registry can answer for a document or table: a layer holds it, or
 * the provider says it can supply it. With no provider this is what `hasDoc`
 * (no table named) or a layer's own table (one named) already answers.
 * @param {string} docId
 * @param {string} [tableId] omitted: the document as a whole
 * @returns {boolean}
 */
export function present(docId, tableId) {
  if (tableId == null ? hasDoc(docId) : holds(docId, tableId)) return true;
  try {
    return !!_source?.present?.(docId, tableId);
  } catch {
    return false;
  }
}

/**
 * Where one table stands: `held` (a layer holds it, a read answers), `pending`
 * (the provider can supply it and it is not held yet, or its load is in
 * flight), `absent` (nothing can supply it).
 * @returns {"held"|"pending"|"absent"}
 */
export function state(docId, tableId) {
  if (holds(docId, tableId)) return "held";
  if (_inflight.has(loadKey(docId, tableId)) || _inflight.has(loadKey(docId, null))) return "pending";
  const failed = _failedAt.get(loadKey(docId, tableId));
  if (failed != null) {
    if (Date.now() - failed < LOAD_RETRY_MS) return "absent";
    _failedAt.delete(loadKey(docId, tableId));
  }
  return present(docId, tableId) ? "pending" : "absent";
}

/**
 * Whether every named table is held right now: a layer at WORLD or above holds
 * it, so a read answers from it. Synchronous, and it starts no load. With no
 * table named, the tables the document declared through `expectTables`; a
 * document that declared none is held when such a layer is registered for it
 * and no load of it is running, which cannot tell a partly decoded document
 * from a whole one, so a caller that needs exact tables names them.
 *
 * THE WRITER RULE: a writer never writes from a pending table. Code that
 * stores a figure derived from a table (a token's senses, an effect's weight,
 * a threshold) writes only where `state` is not `pending` for every table it
 * read: held, or absent, which answers as a blank by the feature's own rule. A
 * pending table reads blank only because it has not loaded, and a figure
 * derived from that blank would be stored as if the table were empty. A
 * writer that has no loaded table `ensure`s it first (an action may) or skips
 * and writes on the first landing (`onTablesChanged`, `onTablesWritten`); one
 * that runs at load starts no load. `held` is the test for a caller that
 * writes only from a table it has.
 * @param {string} docId
 * @param {string[]} [tableIds] omitted: every declared table of the document
 * @returns {boolean}
 */
export function held(docId, tableIds) {
  if (tableIds != null) return tableIds.every((id) => state(docId, id) === "held");
  const declared = _expected.get(docId);
  if (declared?.size) return [...declared].every((id) => state(docId, id) === "held");
  const layers = _layers.get(docId);
  if (!layers || ![...layers.keys()].some((p) => p >= PRIORITY.WORLD)) return false;
  return !_inflight.has(loadKey(docId, null)) && ![..._inflight.keys()].some((k) => k.startsWith(`${docId}\0`));
}

/**
 * Load tables before a read that must not see them missing. Resolves once every
 * named table (the whole document when `tableIds` is omitted) has been loaded
 * or has failed to load, and never rejects: a failed load is logged and the
 * read that follows answers as an absent table does. A table already held, and
 * a load already in flight, are not asked for again. Without a provider it
 * resolves at once.
 * @param {string} docId
 * @param {string[]} [tableIds] omitted: the whole document; an empty list loads nothing
 * @returns {Promise<void>}
 */
export function ensure(docId, tableIds) {
  const source = _source;
  if (!source?.ensure || !docId) return Promise.resolve();
  const wanted = tableIds == null ? [null] : [...new Set(tableIds)].filter((id) => !holds(docId, id));
  const waits = [];
  const fresh = [];
  for (const id of wanted) {
    const running = _inflight.get(loadKey(docId, id)) ?? (id == null ? null : _inflight.get(loadKey(docId, null)));
    if (running) waits.push(running);
    else fresh.push(id);
  }
  if (fresh.length) {
    let started;
    try {
      started = Promise.resolve(source.ensure(docId, fresh[0] == null ? undefined : fresh));
    } catch (err) {
      started = Promise.reject(err);
    }
    const load = started
      .catch((err) => console.error(`acks-extras | loading "${docId}" failed`, err))
      .finally(() => {
        for (const id of fresh) {
          if (_inflight.get(loadKey(docId, id)) === load) _inflight.delete(loadKey(docId, id));
          if (id != null && !holds(docId, id) && present(docId, id)) _failedAt.set(loadKey(docId, id), Date.now());
        }
      });
    for (const id of fresh) {
      _failedAt.delete(loadKey(docId, id));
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

/** A read found `tableId` of `docId` missing: start its load when the provider can supply it. The read still answers as missing. */
function askSource(reg, docId, tableId) {
  try {
    if (reg.state?.(docId, tableId) === "pending") reg.ensure?.(docId, [tableId]);
  } catch {
    /* a read never fails for want of a load */
  }
}

/* ------------------------- expectations ------------------------- */
/** docId → Set<tableId> that consumer modules declare they will read. */
const _expected = new Map();

/**
 * Declare tables a consumer expects a document to carry. Import/materialize
 * UX uses this to name what is missing and to generate EMPTY placeholder
 * tables (first of their kind) that a GM can fill or replace by drag-drop.
 */
export function expectTables(docId, tableIds = []) {
  if (!docId) return;
  let set = _expected.get(docId);
  if (!set) _expected.set(docId, (set = new Set()));
  for (const id of tableIds) set.add(id);
}

/** Everything declared via expectTables: [{docId, tableIds}]. */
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
 */
export function missingCoverage(docIds = []) {
  const out = [];
  for (const docId of docIds) {
    const expected = [...(_expected.get(docId) ?? [])];
    if (!expected.length) {
      if (!hasDoc(docId)) {
        if (!present(docId)) out.push({ docId, expected, present: [], missing: [], incomplete: [] });
        continue;
      }
      const incomplete = incompleteOf(docId, Object.keys(getDoc(docId).tables ?? {}));
      if (incomplete.length) out.push({ docId, expected, present: [], missing: [], incomplete });
      continue;
    }
    let tables = {};
    try {
      tables = getDoc(docId).tables ?? {};
    } catch {
      tables = {}; // unregistered: an expected table the source cannot supply is missing
    }
    const isSupplied = (id) => tables[id] != null || present(docId, id);
    const supplied = expected.filter(isSupplied);
    const incomplete = incompleteOf(docId, supplied.filter((id) => tables[id] != null));
    if (supplied.length === expected.length && !incomplete.length) continue;
    out.push({ docId, expected, present: supplied, missing: expected.filter((id) => !isSupplied(id)), incomplete });
  }
  return out;
}

/** `{tableId, rows}` for each of `tableIds` holding rows an import could not read. */
function incompleteOf(docId, tableIds) {
  return tableIds.map((tableId) => ({ tableId, rows: incompleteRows(docId, tableId) })).filter((t) => t.rows.length);
}

/** @returns {boolean} whether any layer of `docId` is registered */
export function hasDoc(docId) {
  return _layers.has(docId);
}

/** Every registered layer, for missing-tables UX and diagnostics. */
export function docInfo() {
  const out = [];
  for (const [id, layers] of _layers)
    for (const [priority, doc] of layers)
      out.push({ id, priority, source: doc._registeredBy ?? doc.source?.book ?? null });
  return out.sort((a, b) => a.id.localeCompare(b.id) || a.priority - b.priority);
}

/** @returns {object} the ruledata document, layered per table (see header) */
export function getDoc(docId) {
  const layers = _layers.get(docId);
  if (!layers?.size) throw new Error(`getDoc: ruledata "${docId}" not registered`);
  const priorities = [...layers.keys()].sort((a, b) => a - b);
  if (priorities.length === 1) return layers.get(priorities[0]);
  const out = { tables: {}, throws: {} };
  for (const p of priorities) {
    const doc = layers.get(p);
    for (const [k, v] of Object.entries(doc)) {
      if (k === "tables" || k === "throws") Object.assign(out[k], v ?? {});
      else out[k] = v;
    }
  }
  if (!Object.keys(out.throws).length) delete out.throws;
  return out;
}

/**
 * One layer of a document exactly as registered, or null; never merged. An
 * import that merges into what it imported before reads its own layer this
 * way, since `getDoc` would carry a GM's override or a shipped sample down into
 * the import.
 */
export function getLayer(docId, priority) {
  return _layers.get(docId)?.get(priority) ?? null;
}

/** Whether a Judge's override layer holds the table: the one test a "where did this figure come from" reader makes before asking `citeOf` for a page. */
export function isOverridden(docId, tableId) {
  return getLayer(docId, PRIORITY.OVERRIDE)?.tables?.[tableId] != null;
}

/**
 * One table of a ruledata document. Throws when the table is not held, and
 * starts its load where the provider can supply it: a caller that cannot
 * accept the throw awaits `ensure(docId, [tableId])` first.
 * @returns {object}
 */
export function getTable(docId, tableId) {
  const table = _layers.has(docId) ? getDoc(docId).tables?.[tableId] : null;
  if (!table) {
    askSource(registry(), docId, tableId);
    if (!_layers.has(docId)) getDoc(docId);
    throw new Error(`getTable: no table "${tableId}" in ruledata "${docId}"`);
  }
  return table;
}

/**
 * The registry a read goes through, resolved at call time: the family's shared
 * `acksExtras.lib.tables` where one is attached, else this module's own.
 */
function registry() {
  return globalThis.acksExtras?.lib?.tables ?? { hasDoc, getTable, getLayer, citeOf, state, ensure, PRIORITY };
}

/**
 * One table of a ruledata document, or `null` when the document is not
 * imported, holds no such table, or the registry cannot answer. For a reader
 * that degrades gracefully; a feature that requires the table uses `getTable`
 * and surfaces the missing-tables notice. A table is returned as stored, of
 * whatever shape, so a caller that wants an object checks it.
 * @returns {object|null}
 */
export function optTable(docId, tableId) {
  const reg = registry();
  try {
    const found = reg.hasDoc(docId) ? (reg.getTable(docId, tableId) ?? null) : null;
    if (found != null) return found;
  } catch {
    /* a missing table is the answer below */
  }
  // A cold table answers null now and starts loading; a reader that must not see it missing awaits `ensure` first.
  askSource(reg, docId, tableId);
  return null;
}

/**
 * Where a table's figures come from right now: `override` when a Judge's
 * layer holds the table, `imported` with the page it was read from, else
 * `missing`. `citeOf` answers null for both an override and an absent table,
 * so the layer is asked first. A caller whose figure is narrower than the
 * table (a table that holds the rest of its page but not this figure) passes
 * `read` false for `missing`.
 * @param {boolean} [read=true] whether the figure itself was read
 * @returns {{state: "override"|"imported"|"missing", cite: string|null}}
 */
export function optOrigin(docId, tableId, read = true) {
  if (!read || !optTable(docId, tableId)) return { state: "missing", cite: null };
  const reg = registry();
  if (reg.PRIORITY && reg.getLayer?.(docId, reg.PRIORITY.OVERRIDE)?.tables?.[tableId] != null) return { state: "override", cite: null };
  return { state: "imported", cite: reg.citeOf?.(docId, tableId) ?? null };
}

/** @returns {object} one throw definition of a ruledata document */
export function getThrowDef(docId, throwId) {
  const doc = getDoc(docId);
  const def = doc.throws?.[throwId];
  if (!def) throw new Error(`getThrowDef: no throw "${throwId}" in ruledata "${docId}"`);
  return def;
}

/**
 * Whether a row is the placeholder an import leaves where the page held no such
 * row (`{__missing: true}`, plus whatever key it was emitted under). The
 * placeholder stays in the stored table so a later import can see the gap, and
 * no read may treat it as a row: it carries no bounds and no values.
 */
export function isMissingRow(row) {
  return row != null && typeof row === "object" && row.__missing === true;
}

/** The first row of `rows` satisfying `test`, never a missing-row placeholder. */
export function findRow(rows, test) {
  return (rows ?? []).find((r) => !isMissingRow(r) && test(r));
}

/**
 * Find the row of a bracket table whose [min, max] contains `value`.
 * Rows with a null/undefined max are open-ended; a missing-row placeholder
 * (no bounds) never matches.
 */
export function bracketRow(rows, value, minKey = "min", maxKey = "max") {
  return findRow(rows, (r) => value >= (r[minKey] ?? -Infinity) && (r[maxKey] == null || value <= r[maxKey]));
}

/**
 * The one die a bracket table rolled on a single die is thrown with, read from
 * its own rows: as many faces as its highest band edge reaches. It holds for a
 * table whose bands run up from 1, or from a lowest band open below, which is
 * what a modifier applied to the throw needs. Null when no row carries an edge.
 */
export function bandDie(rows, minKey = "min", maxKey = "max") {
  const edges = (rows ?? []).filter((r) => r && !isMissingRow(r)).flatMap((r) => [r[maxKey], r[minKey]]).map(Number).filter(Number.isInteger);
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
 * @param {*} table - one table exactly as stored
 * @returns {string[]}
 */
export function missingRowKeys(table) {
  const out = [];
  const walk = (node, path, depth) => {
    if (node == null || typeof node !== "object" || depth > INCOMPLETE_DEPTH) return;
    const isArray = Array.isArray(node);
    const entries = isArray ? node.map((v, i) => [i, v]) : Object.entries(node);
    for (const [k, v] of entries) {
      if (isMissingRow(v)) {
        const key = isArray ? Object.values(v).find((x) => typeof x === "string" || typeof x === "number") : null;
        out.push([...path, key ?? k].join("."));
      } else walk(v, [...path, k], depth + 1);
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
 * @returns {string[]}
 */
export function incompleteRows(docId, tableId) {
  try {
    return missingRowKeys(getDoc(docId).tables?.[tableId]);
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
 */
export function citeOf(docId, tableId, subKey = null) {
  const layers = _layers.get(docId);
  const top = layers?.size ? [...layers.keys()].sort((a, b) => b - a).find((p) => layers.get(p)?.tables?.[tableId] != null) : null;
  if (top == null) askSource(registry(), docId, tableId);
  if (top == null || top === PRIORITY.OVERRIDE || top === PRIORITY.SAMPLE) return null;
  const doc = layers.get(top);
  return (subKey == null ? null : doc.subCites?.[tableId]?.[subKey]) ?? doc.cites?.[tableId] ?? doc.source?.pages ?? null;
}

/* ------------------------- a printed result's words ------------------------- */

/**
 * The words a table prints for one result, in either form a table holds them
 * in: the string itself, or a row's `{text}`. Null for a key the import did not
 * read (a missing row, a blank, any other kind), so a card names the result
 * alone and no empty block stands in its place.
 *
 * @param {object|null|undefined} table the table's JSON
 * @param {string} key the result's key in it
 * @returns {string|null}
 */
export function resultText(table, key) {
  const cell = table?.[key];
  const text = typeof cell === "string" ? cell : cell?.text;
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
 * @returns {{value: number, atLeast: boolean, per: string|null}|null}
 */
export function quantity(x) {
  if (typeof x === "number") return Number.isFinite(x) ? { value: x, atLeast: false, per: null } : null;
  if (x == null || typeof x !== "object" || x.value == null || x.value === "") return null;
  const value = Number(x.value);
  if (!Number.isFinite(value)) return null;
  const per = typeof x.per === "string" && x.per.trim() ? x.per.trim() : null;
  return { value, atLeast: x.atLeast === true, per };
}

/**
 * Whether `amount` meets a quantity read as a threshold: its value or more
 * when it is a floor, exactly its value otherwise. False when either side
 * holds no number.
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
 */
export function scaleQuantity(q, count = 1) {
  const n = quantity(q);
  if (!n) return null;
  if (!n.per) return n.value;
  return typeof count === "number" && Number.isFinite(count) ? n.value * count : null;
}
