/* global game, CONST, RollTable, Folder, ui */
/**
 * The write half of the `ruledata-import` provider (v2): an imported table
 * that has a codec is written as a RollTable of the world's rules compendium
 * (`rulesPack`), its only copy, and never into the `importedTables` setting.
 *
 * Folders inside the compendium: the document, then (only where the table has
 * sub-tables) the table. Each table document is created under `tableDocId` of
 * its stamp (`table.<docId>.<tableId>[.<subKey>]`, written through
 * `sourceStamp` with its book id (none where its page names several books), its page and the `sum` of its column set), so a
 * reader finds it by id and a result's link to a sub-table is that sub-table's
 * Compendium uuid; each result is stamped `{part, sum}`. A page is the table's
 * (`cites[tableId]`) unless the document's `subCites[tableId][key]` gives a
 * sub-table its own, or, in a table with no sub-table of that key, the row
 * whose part is the key (its stamp then carries `cite`, and `book` where the
 * book differs from the table's). A stamp is replaced whole where it changes,
 * so a key it no longer carries is gone. A re-import rewrites
 * what the Judge has not edited, holds what it has (`planRows`, `planColumns`)
 * and reports the held edits; a `take` decision overwrites them. The switches
 * (`rolled`, `validate`), the table's name and its sheet
 * (`flags.core.sheetClass`, `AcksRuleTableSheet`) are written when a table is
 * made and never after: they are the Judge's. The compendium must be unlocked
 * and owned by the writing seat; otherwise nothing is written and the Judge is
 * told to unlock it. `setTable` is the Judge's own write of one table (no book, no
 * page, rows without a `sum`), the one way a figure a Judge types is stored.
 */
import { MODULE_ID, IMPORT_WRITE, RULE_TABLE_SHEET } from "./constants.mjs";
import { ensureFolderIn, ensureRulesPack } from "../lib/library-target.mjs";
import { rulesPack, shelfIndex } from "../lib/library.mjs";
import { STAMP_KEYS, sourceStamp } from "../lib/source-stamp.mjs";
import {
  codecFor, columnsDigest, columnsOf, columnsOfCodec, decodeTable, planColumns, planHandRows, planRows, rowOf, rowSourcesMoved, sameColumn, tableDocId, tableStampId, toDocsOf, unfitRows,
} from "../lib/table-codecs.mjs";
import { replaced, unset } from "../lib/util.mjs";
import { htmlText } from "../lib/secrets.mjs";
import { sameValue } from "../importer/held-edits.mjs";
import { bookOfCite, booksOfCite } from "../importer/books.mjs";
import { tailListOf } from "../lib/table-shapes.mjs";
import { tableLabel } from "./table-docs.mjs";
import { announceWrite, idsHeld, membersOf, redecode, tableIdsHeld } from "./table-source.mjs";
import { notifyFault } from "../lib/notify.mjs";

/** The kind a table document's stamp names. */
const TABLE_KIND = "kind.tableExtraction";

/**
 * Splits a ruledata document into the tables that have a codec and the rest.
 * @param {{id: string, tables?: object}} doc
 * @returns {{codec: {tableId: string, table: object, codec: object}[], rest: object}} `rest` is the document without the codec tables (and without their cites and sub cites)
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
  const kept = (map) => Object.fromEntries(Object.entries(map).filter(([k]) => k in tables));
  return { codec, rest: { ...doc, tables, ...(doc.cites ? { cites: kept(doc.cites) } : {}), ...(doc.subCites ? { subCites: kept(doc.subCites) } : {}) } };
}

/**
 * Whether this seat may write the rules compendium: a GM, and where the pack
 * exists its OWNER with the pack unlocked (a pack not yet made is the GM's to make).
 */
export const mayWriteTables = () => {
  const user = game.user;
  if (!user?.isGM) return false;
  const pack = rulesPack();
  return !pack || (pack.getUserLevel?.(user) === CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER && !pack.locked);
};

/**
 * Writes the codec tables of one ruledata document into the rules compendium.
 * A seat or pack that may not write it refuses every table (`refused`) with a
 * notice, never a fallback copy.
 *
 * @param {object} doc the ruledata document (`{id, source, cites, subCites, tables}`)
 * @param {{tableId: string, table: object, codec: object}[]} entries `splitCodecTables(doc).codec`
 * @param {object} [options]
 * @param {unknown} [options.decision] the caller's word on held edits, as `decides` takes it
 * @param {object[]|null} [options.edits] receives each held edit, as a repair tally's `edits` does
 * @returns {Promise<{wrote: string[], unchanged: string[], held: object[], refused: string[]}>} table ids by outcome
 */
export async function writeCodecTables(doc, entries, { decision = null, edits = null } = {}) {
  if (!game.user?.isGM) throw new Error(`${MODULE_ID}: only a GM may write the rules tables, so ${doc.id} cannot be imported from here`);
  const report = { wrote: [], unchanged: [], held: [], refused: [] };
  const pack = await ensureRulesPack();
  if (!pack || !mayWriteTables()) {
    notifyFault("error", game.i18n.format(pack?.locked ? "ACKS-LOCATION.tables.packLocked" : "ACKS-LOCATION.tables.packMissing", { doc: doc.id }));
    report.refused.push(...entries.map((e) => e.tableId));
    return report;
  }
  // A stamp is on an index row only once the pack's index is read, and a table made before that would lack its own.
  if (!pack.indexed) await shelfIndex(pack);
  const claims = new Map();
  for (const entry of entries) {
    try {
      const out = await writeOne(doc, entry, { decision, claims, pack });
      report[out.changed ? "wrote" : "unchanged"].push(entry.tableId);
      report.held.push(...out.held);
    } catch (error) {
      console.error(`${MODULE_ID} | writing ${doc.id}.${entry.tableId} failed`, error);
      notifyFault("error", game.i18n.format("ACKS-LOCATION.tables.writeFailed", { table: `${doc.id}.${entry.tableId}`, reason: error?.message ?? String(error) }));
      report.refused.push(entry.tableId);
    }
  }
  if (edits) edits.push(...report.held);
  await redecode(doc.id);
  // The pack-write signal for the tables this import changed, joined to the burst the document hooks raised.
  announceWrite(doc.id, report.wrote);
  return report;
}

/**
 * Writes one table as the Judge's own (`ruledata-import` `setTable`): `data`, the
 * table in the shape the codec reads, replaces what the compendium holds.
 * A table the compendium lacks is created under its derived id with no book and
 * no page, its rows stamped by `part` alone; a table it holds keeps its stamp,
 * and a row whose value differs from the import's reads as edited
 * (`decodeTable`), so a later import holds it. A row the data lacks is removed.
 * Never through `importDoc`: the import stamps each row's `sum`, and a Judge's
 * figure would read as the import's.
 * @param {string} docId
 * @param {string} tableId
 * @param {object} data the table JSON
 * @returns {Promise<boolean>} whether anything was written
 */
export async function setTable(docId, tableId, data) {
  const codec = codecFor(`${docId}.${tableId}`);
  if (!codec) throw new Error(`${MODULE_ID}: ${docId}.${tableId} has no table codec, so it cannot be written by hand`);
  if (!mayWriteTables()) throw new Error(`${MODULE_ID}: only a GM who owns the unlocked rules compendium may write ${docId}.${tableId}`);
  const pack = await ensureRulesPack();
  if (!pack) throw new Error(`${MODULE_ID}: the rules compendium could not be opened for ${docId}.${tableId}`);
  if (!pack.indexed) await shelfIndex(pack);
  const out = await writeOne({ id: docId }, { tableId, table: data, codec }, { decision: null, claims: new Map(), pack, byHand: true });
  await redecode(docId);
  if (out.changed) announceWrite(docId, [tableId]);
  return out.changed;
}

/**
 * One codec table: create what is missing, rewrite what the Judge has not edited, hold what it has. With `byHand` the table is the Judge's own write instead: it names no book or page, a row it creates carries no `sum`, a row it updates keeps its stored stamp, and the table's stamp, columns, name and words are left as they stand.
 */
async function writeOne(doc, { tableId, table, codec }, { decision, claims, pack, byHand = false }) {
  const key = `${doc.id}.${tableId}`;
  const members = await membersOf(pack, key);
  const existing = members.map((m) => ({ parsed: { subKey: m.subKey }, data: m.doc.toObject(), live: m.doc }));
  const bySub = new Map(existing.map((t) => [t.parsed.subKey ?? null, t.data]));
  const liveBySub = new Map(existing.map((t) => [t.parsed.subKey ?? null, t.live]));
  // A table the pack holds keeps its id; a new one is made under the id its stamp derives, which a re-import after a removal derives again.
  const idFor = (subKey) => bySub.get(subKey ?? null)?._id ?? tableDocId(tableStampId(doc.id, tableId, subKey ?? null));
  const uuidFor = (subKey) => pack.getUuid(idFor(subKey));
  const cite = byHand ? undefined : (doc.cites?.[tableId] ?? doc.source?.pages);
  // The stamp's book is a registry id, never the document's source label; a cite naming several books, or none, leaves it out.
  const book = bookOfCite(cite) ?? undefined;
  // A document without `subCites` comes from a writer that read no list's pages (a re-read of the document's other tables):
  // each part keeps the page its stamp carries where that differs from the table's, so two writers never stamp a part in turn.
  const keptSubCites = () => {
    const mainCite = bySub.get(null)?.flags?.[MODULE_ID]?.cookbook?.cite;
    const out = {};
    for (const t of existing) {
      if (t.parsed.subKey) {
        const own = t.data.flags?.[MODULE_ID]?.cookbook?.cite;
        if (own != null && own !== mainCite) out[t.parsed.subKey] = own;
      } else {
        for (const r of t.data.results ?? []) {
          const rs = r.flags?.[MODULE_ID]?.cookbook;
          if (rs?.cite != null) out[String(rs.part)] = rs.cite;
        }
      }
    }
    return out;
  };
  const subCites = byHand ? {} : doc.subCites ? (doc.subCites[tableId] ?? {}) : keptSubCites();
  // A sub-table is stamped with its own page where the document gives one, else its list's (a tail's), else the table's.
  const sourceOf = (subKey) => {
    const list = tailListOf(subKey);
    const own = subKey ? (subCites[subKey] ?? (list ? subCites[list] : undefined) ?? cite) : cite;
    return { cite: own, book: own === cite ? book : (bookOfCite(own) ?? undefined) };
  };
  const made = toDocsOf(codec, table, { idFor, uuidFor });
  const codecColumns = columnsOfCodec(codec, table);
  // A key of `subCites` that names no sub-table is a row of the main table: its stamp carries the page where it differs from the table's.
  const subKeys = new Set(made.map((b) => b.subKey).filter(Boolean));
  const rowCites = new Map(Object.entries(subCites).filter(([key]) => !subKeys.has(key)));
  const withRowSource = (result) => {
    const own = rowCites.get(String(result.flags?.[MODULE_ID]?.cookbook?.part));
    if (own === undefined) return result;
    const ownBook = bookOfCite(own);
    const stamp = { ...result.flags[MODULE_ID].cookbook, ...(own !== cite ? { cite: own } : {}), ...(ownBook && ownBook !== book ? { book: ownBook } : {}) };
    return { ...result, flags: { ...result.flags, [MODULE_ID]: { ...result.flags[MODULE_ID], cookbook: stamp } } };
  };
  const built = rowCites.size ? made.map((b) => (b.subKey ? b : { ...b, data: { ...b.data, results: b.data.results.map(withRowSource) } })) : made;

  for (const { subKey, data } of built) {
    if (!String(data.formula ?? "").trim()) throw new Error(`${key}${subKey ? `.${subKey}` : ""} has no formula`);
  }
  // A codec whose values do not fit its own columns is a bug to be seen, never a table written with validation on and rows it would refuse.
  // Only the columns this write will write are checked: a key whose own column the Judge changed is carried as it stands.
  const misfit = (subKey, data, columns) => {
    const bad = unfitRows(columns, data.results);
    if (bad.length) throw new Error(`${bad.length} value(s) of ${key}${subKey ? `.${subKey}` : ""} do not fit its columns`);
  };

  // A stamped sub-table the codec no longer builds (a tail a re-import no longer needs) is an orphan: it is removed, and while one stands nothing is carried.
  const builtKeys = new Set(built.map((b) => b.subKey ?? null));
  const orphans = existing.filter((t) => !builtKeys.has(t.parsed.subKey ?? null));
  // Nothing differs: the registry's own copy already reads as this table, so a carried table writes nothing.
  const current = !orphans.length && existing.length === built.length && built.every((b) => bySub.has(b.subKey ?? null))
    ? decodeTable(key, existing.map((t) => ({ subKey: t.parsed.subKey, doc: t.data })))
    : null;
  const sameSource = existing.every((t) => {
    const stamp = t.data.flags?.[MODULE_ID]?.cookbook ?? {};
    const want = sourceOf(t.parsed.subKey ?? null);
    return (stamp.cite ?? undefined) === (want.cite ?? undefined) && (stamp.book ?? undefined) === (want.book ?? undefined);
  }) && built.every((b) => !rowSourcesMoved(bySub.get(b.subKey ?? null)?.results, b.data.results));
  const wanted = columnsDigest(codecColumns);
  const sameColumns = existing.every((t) => columnsDigest(columnsOf(t.data)) === wanted);
  if (current && (byHand || (sameSource && sameColumns)) && sameValue(current.table, table)) return { changed: false, held: [] };

  const held = [];
  let changed = false;
  let folderId = null;
  const folder = async () => {
    const hasSubs = built.some((b) => b.subKey);

    folderId ??= (await ensureFolderIn(pack, "RollTable", [tableLabel(doc.id), ...(hasSubs ? [tableLabel(tableId)] : [])], { claims }))?.id ?? null;
    return folderId;
  };
  // A page that names several books has no one book to state, and its stamp does not require one; a page that names none still reports the missing book.
  const stampFor = (subKey, sum) => {
    const src = sourceOf(subKey);
    const bookless = byHand ? STAMP_KEYS.identity.filter((key) => key !== "book" && key !== "cite") : booksOfCite(src.cite).length > 1 ? STAMP_KEYS.identity.filter((key) => key !== "book") : undefined;
    return sourceStamp({ id: tableStampId(doc.id, tableId, subKey), book: src.book, kind: TABLE_KIND, cite: src.cite, sum }, { require: bookless });
  };
  // An update names the stamp whole: a merge would leave a `book` or `cite` the stamp no longer carries. Where the import replaced the table's column set, a row it rewrites also loses the keys of the columns it replaced.
  const withStamp = (result, strays) => {
    const row = rowOf(result);
    const own = result.flags?.[MODULE_ID];
    return { ...result, flags: { ...result.flags, [MODULE_ID]: { ...own, ...(strays.length ? { row: { ...row, ...Object.fromEntries(strays.map((key) => [key, unset()])) } } : {}), cookbook: replaced(own.cookbook) } } };
  };

  const creates = [];
  for (const { subKey, data } of built) {
    const stored = bySub.get(subKey ?? null);
    if (!stored) {
      misfit(subKey, data, codecColumns);
      const results = byHand ? data.results.map((r) => ({ ...r, flags: { ...r.flags, [MODULE_ID]: { ...r.flags[MODULE_ID], cookbook: sourceStamp({ part: r.flags[MODULE_ID].cookbook.part }) } } })) : data.results;
      creates.push({ ...data, results, _id: idFor(subKey), folder: await folder(), flags: { ...data.flags, core: { ...data.flags?.core, sheetClass: RULE_TABLE_SHEET }, [MODULE_ID]: { ...data.flags[MODULE_ID], cookbook: stampFor(subKey, columnsDigest(codecColumns)) } } });
      continue;
    }
    const live = liveBySub.get(subKey ?? null);
    if (!live) continue;
    const stamp = stored.flags?.[MODULE_ID]?.cookbook ?? {};
    const src = sourceOf(subKey);
    const cols = byHand ? { write: false, held: null } : planColumns({ stored: columnsOf(stored), sum: stamp.sum, columns: codecColumns, uuid: live.uuid, name: stored.name, cite: src.cite ?? "", decision });
    const own = cols.write ? codecColumns : columnsOf(stored);
    misfit(subKey, data, codecColumns.filter((c) => own.some((o) => sameColumn(o, c))));
    const rows = byHand ? planHandRows({ stored: stored.results, desired: data.results, columns: codecColumns }) : planRows({ stored: stored.results, desired: data.results, columns: codecColumns, own, later: codec.later, was: cols.write ? columnsOf(stored) : null, uuid: live.uuid, name: stored.name, cite: src.cite ?? "", decision });
    held.push(...(rows.held ?? []), ...(cols.held ? [cols.held] : []));
    const options = { [IMPORT_WRITE]: true };
    const patch = {};
    if (stored.formula !== data.formula) patch.formula = data.formula;
    if (!byHand && htmlText(stored.description) !== htmlText(data.description)) patch.description = data.description;
    const citeMoved = !byHand && ((stamp.cite ?? undefined) !== (src.cite ?? undefined) || (stamp.book ?? undefined) !== (src.book ?? undefined));
    if (Object.keys(patch).length || cols.write || citeMoved) {
      const sum = cols.write ? columnsDigest(codecColumns) : (stamp.sum ?? columnsDigest(codecColumns));
      const flags = { [MODULE_ID]: { ...(cols.write ? { columns: structuredClone(codecColumns) } : {}), cookbook: replaced(stampFor(subKey, sum)) } };
      await live.update({ ...patch, flags }, options);
      changed = true;
    }
    if (rows.remove.length) await live.deleteEmbeddedDocuments("TableResult", rows.remove, options);
    if (rows.update.length) {
      const heldRows = new Map(stored.results.map((r) => [r._id, r]));
      // Where the import replaced the column set, a row loses every key it no longer writes; a hand write drops the codec's keys it no longer gives.
      const strays = (result) => rows.dropped?.[result._id] ?? (cols.write ? Object.keys(rowOf(heldRows.get(result._id))).filter((key) => !(key in rowOf(result))) : []);
      await live.updateEmbeddedDocuments("TableResult", rows.update.map((result) => withStamp(result, strays(result))), options);
    }
    if (rows.create.length) await live.createEmbeddedDocuments("TableResult", rows.create, options);
    if (rows.remove.length || rows.update.length || rows.create.length) changed = true;
  }
  if (orphans.length) {
    await RollTable.deleteDocuments(orphans.map((t) => t.data._id), { pack: pack.collection, [IMPORT_WRITE]: true });
    changed = true;
  }
  if (creates.length) {
    // keepId: an index's results link to its sub-tables by the uuids `uuidFor` built, so those ids must be the ones created.
    const made = await RollTable.createDocuments(creates, { pack: pack.collection, keepId: true, [IMPORT_WRITE]: true });
    if (made.length !== creates.length) throw new Error(`${made.length} of ${creates.length} table(s) of ${key} were created`);
    changed = true;
  }
  return { changed, held };
}

/**
 * Deletes every codec table of one ruledata document id from the rules
 * compendium, and the document's folders there.
 * @param {string} docId
 * @returns {Promise<number>} how many tables were deleted
 */
export async function removeCodecTables(docId) {
  const pack = rulesPack();
  if (!pack) return 0;
  const ids = await idsHeld(pack, docId);
  const tableIds = await tableIdsHeld(pack, docId);
  if (ids.length) await RollTable.deleteDocuments(ids, { pack: pack.collection });
  const folder = [...pack.folders].find((f) => f.type === "RollTable" && !f.folder && f.name === tableLabel(docId));
  if (folder && ids.length) {
    await Folder.deleteDocuments([folder.id], { pack: pack.collection, deleteSubfolders: true, deleteContents: false }).catch((error) =>
      console.warn(`${MODULE_ID} | could not remove the ${docId} folder of the rules compendium`, error),
    );
  }
  await redecode(docId);
  // Core fires no delete hook for a table this seat never loaded, so the deleting seat raises the signal itself.
  announceWrite(docId, tableIds);
  return ids.length;
}
