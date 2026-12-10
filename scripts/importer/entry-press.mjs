/**
 * The entry press: the source adapter that reads one cookbook entry off the
 * seat's open book through the executor and returns staging records in memory,
 * `{source, entry, field, value, in}`, one for each field the read returned and
 * always one for `name` and `description` (null where the entry reads none).
 * The transforms under `transforms/` read the records and nothing else does;
 * `transforms/records.mjs` `nodeOfRecords` folds them back into the node shape
 * the binders take.
 *
 * The entry runs as the one entry of a view of its own book, so the executor
 * scans exactly that page. A caller that wants the entry read differently passes
 * its own `entry` for the view (`ability-press.mjs` leaves an effects extraction
 * out of it).
 */
import { executeEntry } from "./executor.mjs";
import { verifyDoc } from "./book-handle.mjs";
import { ctx, data, cookbookEntry, bookOf } from "./importing/state.mjs";

/**
 * Press one entry off the seat's own book. `records` carries the entry's book and
 * first page in each record's `in`. `reason` is null where the page was read,
 * else why not: `book-closed` when the entry's book is not open here or its file
 * cannot be opened and fingerprinted (`verifyDoc`), `needs-pdf` when its text is
 * read from a picture and no PDF is here, `no-match` when its page no longer
 * matches the cookbook; `records` is empty then. A throw from the read is the
 * caller's to catch, as `executeEntry`'s is. With
 * `partial`, a read that failed after locating some fields returns those fields'
 * records with `reason` `partial` and `misses`, how many locators found nothing.
 *
 * @param {string} id the entry's cookbook id
 * @param {object} [options]
 * @param {object} [options.entry] the entry to read in place of the cookbook's own
 * @param {object} [options.opts] `executeEntry`'s options
 * @param {boolean} [options.partial] keep the fields a failed read located
 * @returns {Promise<{records: {source: string, entry: string, field: string, value: *, in: {book: string|null, page: number|null}}[], reason: string|null, misses: number}>}
 */
export async function pressEntry(id, { entry, opts = {}, partial = false } = {}) {
  const found = cookbookEntry(id);
  const session = found ? ctx.sessionDocs.get(bookOf(found)) : null;
  if (!session || !(await verifyDoc(session.doc))) return { records: [], reason: "book-closed", misses: 0 };
  const view = { ...found.cb, entries: { [id]: entry ?? found.entry } };
  const node = await executeEntry(session.doc, view, data.registers, id, opts);
  const where = { book: node?.book ?? null, page: node?.page ?? null };
  const source = bookOf(found);
  const recordsOf = (fields) => Object.entries({ name: null, description: null, ...fields }).map(([field, value]) => ({ source, entry: id, field, value, in: where }));
  if (node?.ok) return { records: recordsOf(node.fields), reason: null, misses: 0 };
  if (partial && Object.keys(node?.fields ?? {}).length) return { records: recordsOf(node.fields), reason: "partial", misses: node.misses?.length ?? 0 };
  return { records: [], reason: node?.reason === "needs-pdf" ? "needs-pdf" : "no-match", misses: 0 };
}
