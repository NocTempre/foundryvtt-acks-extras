/**
 * Table import binding: write the rules tables the table press read off the
 * seat's books (`table-press.mjs`), folded by `transforms/rules-tables.mjs`,
 * through the lib `ruledata-import` contract
 * (provider: the location feature) at world priority, where other features read
 * them from the lib's tables registry. It reads records only.
 * Tables MERGE into any doc already imported, so coverage grows one book or
 * one table at a time.
 */
import { pausePoint } from "./import-run.mjs";
import { tableDocs, tablePress } from "./table-press.mjs";
import { tableDocument } from "./transforms/rules-tables.mjs";
import { isRawTable } from "../lib/table-codecs.mjs";
import { BOOKS } from "./books.mjs";
import { MODULE_ID } from "./constants.mjs";
import * as services from "../lib/services.mjs";
import { getLayer, missingRowKeys, PRIORITY } from "../lib/tables.mjs";

/**
 * The tables layer `P` holds for `docId`, less any the layers beneath it supply
 * identically. Such a table changes no read, and keeping it would freeze the
 * lower layer's copy. A raw table is left out too: a new read of a document
 * replaces the earlier reads of it.
 * @param {string} docId
 * @param {number} P
 */
export function ownTables(docId, P) {
  const beneath = {};
  for (const q of Object.values(PRIORITY).filter((x) => x < P).sort((a, b) => a - b)) {
    Object.assign(beneath, getLayer(docId, q)?.tables ?? {});
  }
  const same = (k, v) => k in beneath && JSON.stringify(beneath[k]) === JSON.stringify(v);
  return Object.fromEntries(Object.entries(getLayer(docId, P)?.tables ?? {}).filter(([k, v]) => !isRawTable(docId, k) && !same(k, v)));
}

/**
 * Reads the page reads of these documents again and holds them for the session: a reload lets go of them, and no
 * finished table is written.
 * @param {string[]} docIds
 * @returns {Promise<string[]>} the labels of the books they want that this seat has not connected
 */
export async function holdPageReads(docIds) {
  const provider = /** @type {{importDoc: (doc: object) => Promise<unknown>}|null|undefined} */ (services.get("ruledata-import"));
  const labels = /** @type {Record<string, {label: string}|undefined>} */ (BOOKS);
  const press = tablePress();
  const wanted = /** @type {Set<string>} */ (new Set());
  for (const { docId, source } of tableDocs().filter((doc) => docIds.includes(doc.docId))) {
    await pausePoint();
    const { records, closed } = await press(docId);
    for (const { book, optional } of closed) if (!optional) wanted.add(labels[book]?.label ?? book);
    const made = tableDocument(records.filter(({ field }) => isRawTable(docId, field)), { docId, source }, { tables: {}, cites: {} });
    if (made) await provider?.importDoc(made.doc);
  }
  return [...wanted];
}

/**
 * Read the ruledata tables from the connected books and merge each document
 * into the store's world layer.
 *
 * A page is extracted once per call however many extractions search it, and read
 * again by the next call.
 * See docs/importer/DECISIONS.md, "A bulk import reads each page once".
 *
 * @param {object} [options]
 * @param {number} [options.priority] - acksLib table priority (default WORLD)
 * @param {(name: string) => void} [options.onProgress] - called once per extraction,
 *        found or not: locating a table scans pages until it hits, so a full run
 *        is minutes and the caller is the one holding the progress bar.
 * @param {string[]|Set<string>} [options.only] - ruledata document ids to read;
 *        omitted, every one. A subset is what makes re-reading ONE document
 *        affordable — a full run scans pages for every extraction there is.
 * @returns {Promise<{imported, missingBooks, optionalBooks, missingTables, incomplete}>}
 *   `missingBooks` and `optionalBooks` are book labels; a book any required
 *   extraction needs is listed only as missing. `incomplete` is one
 *   `{docId, tableId, rows}` per table this run read whose page held no such
 *   row, `rows` the missing row keys (a table stores a placeholder there, which
 *   no read matches).
 */
export async function importTables({ priority, onProgress, only = null } = {}) {
  const pick = only ? new Set(only) : null;
  const svc = services.get("ruledata-import");
  if (!svc) {
    throw new Error(`${MODULE_ID}: the ruledata-import service is not registered. The location feature registers it when the world starts; reload the world, and read the console for the error that stopped it if it is still missing.`);
  }
  const P = priority ?? PRIORITY.WORLD;
  const report = { imported: [], missingBooks: new Set(), missingTables: [], incomplete: [] };
  const optionalBooks = new Set();
  const press = tablePress({ onProgress, citeOf: (docId, tableId) => getLayer(docId, P)?.cites?.[tableId] });

  for (const { docId, source } of tableDocs()) {
    if (pick && !pick.has(docId)) continue;
    await pausePoint();
    const { records, gaps, closed } = await press(docId);
    report.missingTables.push(...gaps);
    for (const { book, optional } of closed) (optional ? optionalBooks : report.missingBooks).add(book);
    // Merge over what the import itself holds for this doc (`ownTables`), so
    // coverage accumulates and no other layer is carried into it.
    const made = records.length ? tableDocument(records, { docId, source }, { tables: ownTables(docId, P), cites: getLayer(docId, P)?.cites ?? {} }) : null;
    if (!made) continue;
    const { doc, fresh } = made;
    await svc.importDoc(doc, { priority: P, source: MODULE_ID });
    report.imported.push({ docId, tables: Object.keys(fresh) });
    for (const [tableId, table] of Object.entries(fresh)) {
      const rows = missingRowKeys(table);
      if (rows.length) report.incomplete.push({ docId, tableId, rows });
    }
  }
  const label = (b) => BOOKS[b]?.label ?? b;
  report.optionalBooks = [...optionalBooks].filter((b) => !report.missingBooks.has(b)).map(label);
  report.missingBooks = [...report.missingBooks].map(label);
  return report;
}
