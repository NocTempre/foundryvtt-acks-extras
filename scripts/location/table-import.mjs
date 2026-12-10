/* global game, foundry, RollTable, ui */
/**
 * The write half of the `ruledata-import` provider (v2): an imported table
 * that has a codec is written as world RollTables, its only copy, and never
 * into the `importedTables` setting.
 *
 * Folders in the RollTables tab: `ACKS Imported Tables`, then the document,
 * then (only where the table has sub-tables) the table. Each table document is
 * stamped through `sourceStamp` with `table.<docId>.<tableId>[.<subKey>]`, its
 * book and page, and the `sum` of its column set; each result is stamped
 * `{part, sum}`. A re-import rewrites what the Judge has not edited, holds what
 * it has (`planRows`, `planColumns`) and reports the held edits; a `take`
 * decision overwrites them. The switches (`rolled`, `validate`), the table's
 * name and its sheet (`flags.core.sheetClass`, `AcksRuleTableSheet`) are written
 * when a table is made and never after: they are the Judge's.
 */
import { MODULE_ID, IMPORT_WRITE, RULE_TABLE_SHEET } from "./constants.mjs";
import { ensureFolderIn } from "../lib/library-target.mjs";
import { sourceStamp } from "../lib/source-stamp.mjs";
import {
  codecFor, columnsDigest, columnsOf, decodeTable, planColumns, planRows, sameColumn, tableStampId, toDocsOf, unfitRows,
} from "../lib/table-codecs.mjs";
import { htmlText } from "../lib/secrets.mjs";
import { sameValue } from "../importer/held-edits.mjs";
import { bookOfCite } from "../importer/books.mjs";
import { FOLDER_NAME, tableLabel } from "./table-docs.mjs";
import { codecTables, rehydrate } from "./table-hydrate.mjs";

/** The kind a table document's stamp names. */
const TABLE_KIND = "kind.tableExtraction";

/**
 * Splits a ruledata document into the tables that have a codec and the rest.
 * @param {{id: string, tables?: object}} doc
 * @returns {{codec: {tableId: string, table: object, codec: object}[], rest: object}} `rest` is the document without the codec tables (and without their cites)
 */
export function splitCodecTables(doc) {
  const codec = [];
  const tables = {};
  for (const [tableId, table] of Object.entries(doc?.tables ?? {})) {
    const found = codecFor(`${doc.id}.${tableId}`);
    if (found) codec.push({ tableId, table, codec: found });
    else tables[tableId] = table;
  }
  if (!codec.length) return { codec, rest: doc };
  const cites = Object.fromEntries(Object.entries(doc.cites ?? {}).filter(([k]) => k in tables));
  return { codec, rest: { ...doc, tables, ...(doc.cites ? { cites } : {}) } };
}

/** Whether this seat may create RollTables: core's own test for the document. */
export const mayWriteTables = () => {
  const user = game.user;
  return RollTable.canUserCreate ? !!RollTable.canUserCreate(user) : !!user?.isGM;
};

/**
 * Writes the codec tables of one ruledata document as RollTables.
 *
 * @param {object} doc the ruledata document (`{id, source, cites, tables}`)
 * @param {{tableId: string, table: object, codec: object}[]} entries `splitCodecTables(doc).codec`
 * @param {object} [options]
 * @param {unknown} [options.decision] the caller's word on held edits, as `decides` takes it
 * @param {object[]|null} [options.edits] receives each held edit, as a repair tally's `edits` does
 * @returns {Promise<{wrote: string[], unchanged: string[], held: object[], refused: string[]}>} table ids by outcome
 */
export async function writeCodecTables(doc, entries, { decision = null, edits = null } = {}) {
  if (!mayWriteTables()) throw new Error(`${MODULE_ID}: this seat may not create RollTables, so ${doc.id} cannot be imported from here`);
  const report = { wrote: [], unchanged: [], held: [], refused: [] };
  const claims = new Map();
  for (const entry of entries) {
    try {
      const out = await writeOne(doc, entry, { decision, claims });
      report[out.changed ? "wrote" : "unchanged"].push(entry.tableId);
      report.held.push(...out.held);
    } catch (err) {
      console.error(`${MODULE_ID} | writing ${doc.id}.${entry.tableId} failed`, err);
      ui.notifications?.error(game.i18n.format("ACKS-LOCATION.tables.writeFailed", { table: `${doc.id}.${entry.tableId}`, reason: err?.message ?? String(err) }));
      report.refused.push(entry.tableId);
    }
  }
  if (edits) edits.push(...report.held);
  rehydrate(doc.id);
  return report;
}

/** The live RollTable document behind a plain table's data. */
const liveOf = (data) => game.tables.get(data._id);

/** One codec table: create what is missing, rewrite what the Judge has not edited, hold what it has. */
async function writeOne(doc, { tableId, table, codec }, { decision, claims }) {
  const key = `${doc.id}.${tableId}`;
  const existing = codecTables(doc.id).filter((t) => t.parsed.key === key);
  const bySub = new Map(existing.map((t) => [t.parsed.subKey ?? null, t.data]));
  const minted = new Map();
  const idFor = (subKey) => {
    const sub = subKey ?? null;
    if (bySub.has(sub)) return bySub.get(sub)._id;
    if (!minted.has(sub)) minted.set(sub, foundry.utils.randomID());
    return minted.get(sub);
  };
  const cite = doc.cites?.[tableId] ?? doc.source?.pages;
  // The stamp's book is a registry id, never the document's source label; a cite naming several books, or none, leaves it out.
  const book = bookOfCite(cite) ?? undefined;
  const built = toDocsOf(codec, table, { idFor });

  for (const { subKey, data } of built) {
    if (!String(data.formula ?? "").trim()) throw new Error(`${key}${subKey ? `.${subKey}` : ""} has no formula`);
  }
  // A codec whose values do not fit its own columns is a bug to be seen, never a table written with validation on and rows it would refuse.
  // Only the columns this write will write are checked: a key whose own column the Judge changed is carried as it stands.
  const misfit = (subKey, data, columns) => {
    const bad = unfitRows(columns, data.results);
    if (bad.length) throw new Error(`${bad.length} value(s) of ${key}${subKey ? `.${subKey}` : ""} do not fit its columns`);
  };

  // Nothing differs: the registry's own copy already reads as this table, so a carried table writes nothing.
  const current = existing.length === built.length && built.every((b) => bySub.has(b.subKey ?? null))
    ? decodeTable(key, existing.map((t) => ({ subKey: t.parsed.subKey, doc: t.data })))
    : null;
  const sameSource = existing.every((t) => {
    const stamp = t.data.flags?.[MODULE_ID]?.cookbook ?? {};
    return (stamp.cite ?? undefined) === (cite ?? undefined) && (stamp.book ?? undefined) === (book ?? undefined);
  });
  const wanted = columnsDigest(codec.columns);
  const sameColumns = existing.every((t) => columnsDigest(columnsOf(t.data)) === wanted);
  if (current && sameSource && sameColumns && sameValue(current.table, table)) return { changed: false, held: [] };

  const held = [];
  let changed = false;
  let folderId = null;
  const folder = async () => {
    const hasSubs = built.some((b) => b.subKey);
    folderId ??= (await ensureFolderIn(null, "RollTable", [FOLDER_NAME, tableLabel(doc.id), ...(hasSubs ? [tableLabel(tableId)] : [])], { claims, stampSidebar: true, maxDepth: 3 }))?.id ?? null;
    return folderId;
  };
  const stampFor = (subKey, sum) => sourceStamp({ id: tableStampId(doc.id, tableId, subKey), book, kind: TABLE_KIND, cite, sum });

  const creates = [];
  for (const { subKey, data } of built) {
    const stored = bySub.get(subKey ?? null);
    if (!stored) {
      misfit(subKey, data, codec.columns);
      creates.push({ ...data, _id: idFor(subKey), folder: await folder(), flags: { ...data.flags, core: { ...data.flags?.core, sheetClass: RULE_TABLE_SHEET }, [MODULE_ID]: { ...data.flags[MODULE_ID], cookbook: stampFor(subKey, columnsDigest(codec.columns)) } } });
      continue;
    }
    const live = liveOf(stored);
    if (!live) continue;
    const stamp = stored.flags?.[MODULE_ID]?.cookbook ?? {};
    const cols = planColumns({ stored: columnsOf(stored), sum: stamp.sum, columns: codec.columns, uuid: live.uuid, name: stored.name, cite: cite ?? "", decision });
    const own = cols.write ? codec.columns : columnsOf(stored);
    misfit(subKey, data, codec.columns.filter((c) => own.some((o) => sameColumn(o, c))));
    const rows = planRows({ stored: stored.results, desired: data.results, columns: codec.columns, own, uuid: live.uuid, name: stored.name, cite: cite ?? "", decision });
    held.push(...rows.held, ...(cols.held ? [cols.held] : []));
    const options = { [IMPORT_WRITE]: true };
    const patch = {};
    if (stored.formula !== data.formula) patch.formula = data.formula;
    if (htmlText(stored.description) !== htmlText(data.description)) patch.description = data.description;
    const citeMoved = (stamp.cite ?? undefined) !== (cite ?? undefined) || (stamp.book ?? undefined) !== (book ?? undefined);
    if (Object.keys(patch).length || cols.write || citeMoved) {
      const sum = cols.write ? columnsDigest(codec.columns) : (stamp.sum ?? columnsDigest(codec.columns));
      const flags = { [MODULE_ID]: { ...(cols.write ? { columns: structuredClone(codec.columns) } : {}), cookbook: stampFor(subKey, sum) } };
      await live.update({ ...patch, flags }, options);
      changed = true;
    }
    if (rows.remove.length) await live.deleteEmbeddedDocuments("TableResult", rows.remove, options);
    if (rows.update.length) await live.updateEmbeddedDocuments("TableResult", rows.update, options);
    if (rows.create.length) await live.createEmbeddedDocuments("TableResult", rows.create, options);
    if (rows.remove.length || rows.update.length || rows.create.length) changed = true;
  }
  if (creates.length) {
    // keepId: an index's results link to its sub-tables by the ids minted above, so those ids must be the ones created.
    const made = await RollTable.createDocuments(creates, { keepId: true, [IMPORT_WRITE]: true });
    if (made.length !== creates.length) throw new Error(`${made.length} of ${creates.length} table(s) of ${key} were created`);
    changed = true;
  }
  return { changed, held };
}

/**
 * Deletes every codec table of one ruledata document id.
 * @param {string} docId
 * @returns {Promise<number>} how many tables were deleted
 */
export async function removeCodecTables(docId) {
  const ids = codecTables(docId).map((t) => t.data._id);
  if (ids.length) await RollTable.deleteDocuments(ids);
  rehydrate(docId);
  return ids.length;
}
