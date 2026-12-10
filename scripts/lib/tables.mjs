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
 * `docId` is registered or removed, on every client: a layer hydrated from the
 * world's table documents is re-registered on each client when they change. A
 * surface that draws from a table repaints from it, since a read at draw time
 * sees an override or an import only when something redraws. A throwing
 * listener is logged and never blocks the registration or the other listeners.
 * `resetTables` is silent. Returns the function that unsubscribes.
 */
export function onTablesChanged(listener) {
  _listeners.add(listener);
  return () => _listeners.delete(listener);
}

/** Tell every subscriber that `docId` changed. */
function notifyChanged(docId) {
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
 */
export function missingCoverage(docIds = []) {
  const out = [];
  for (const docId of docIds) {
    const expected = [...(_expected.get(docId) ?? [])];
    if (!expected.length) {
      if (!hasDoc(docId)) {
        out.push({ docId, expected, present: [], missing: [], incomplete: [] });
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
      tables = {}; // unregistered: every expected table is missing
    }
    const present = expected.filter((id) => tables[id] != null);
    const incomplete = incompleteOf(docId, present);
    if (present.length === expected.length && !incomplete.length) continue;
    out.push({ docId, expected, present, missing: expected.filter((id) => tables[id] == null), incomplete });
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

/** @returns {object} one table of a ruledata document */
export function getTable(docId, tableId) {
  const doc = getDoc(docId);
  const table = doc.tables?.[tableId];
  if (!table) throw new Error(`getTable: no table "${tableId}" in ruledata "${docId}"`);
  return table;
}

/**
 * The registry a read goes through, resolved at call time: the family's shared
 * `acksExtras.lib.tables` where one is attached, else this module's own.
 */
function registry() {
  return globalThis.acksExtras?.lib?.tables ?? { hasDoc, getTable, getLayer, citeOf, PRIORITY };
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
  try {
    const reg = registry();
    return reg.hasDoc(docId) ? (reg.getTable(docId, tableId) ?? null) : null;
  } catch {
    return null;
  }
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
 * `source.pages`. Answers for the layer a read takes the table from, and null
 * when that layer is a Judge's override or a module's sample: neither holds a
 * page's rows, so neither has a page to point at.
 */
export function citeOf(docId, tableId) {
  const layers = _layers.get(docId);
  if (!layers?.size) return null;
  const top = [...layers.keys()].sort((a, b) => b - a).find((p) => layers.get(p)?.tables?.[tableId] != null);
  if (top == null || top === PRIORITY.OVERRIDE || top === PRIORITY.SAMPLE) return null;
  const doc = layers.get(top);
  return doc.cites?.[tableId] ?? doc.source?.pages ?? null;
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
