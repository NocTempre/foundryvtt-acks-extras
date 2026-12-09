/**
 * The ability press: the source adapter for the abilities whose effect specs
 * are all declarations (`effects-origin.mjs` `declaresOnly`). It reads the
 * seat's open book as `readForImport` does and returns staging records in
 * memory, `{source, entry, field, value, in}`, which
 * `transforms/ability-effects.mjs` reads and nothing else does.
 *
 * The entry runs through the executor as the one entry of a view of its own
 * book with its `effects` extraction left out, so the executor scans the page
 * as it does for an entry that has none. The declarations are not read: the
 * transform adds them after the scanned rows.
 */
import { executeEntry } from "./executor.mjs";
import { verifyDoc } from "./book-handle.mjs";
import { declaresOnly } from "./effects-origin.mjs";
import { ctx, data, cookbookEntry, bookOf } from "./importing/state.mjs";

/**
 * Press one ability off the seat's own book. `records` holds one record for each
 * field the read returned and always one for `name` and `description` (null
 * where the entry reads none), each carrying the entry's book and first page in
 * `in`. `reason` is null where the page was read, else why not: `book-closed`
 * when the entry's book is not open here or its file cannot be opened and
 * fingerprinted (`verifyDoc`), `needs-pdf` when its text is read from a picture
 * and no PDF is here, `no-match` when its page no longer matches the cookbook;
 * `records` is empty then.
 *
 * @param {string} id the ability's cookbook id
 * @param {object} [opts] `executeEntry`'s options
 * @returns {Promise<{records: {source: string, entry: string, field: string, value: *, in: {book: string|null, page: number|null}}[], reason: string|null}>}
 */
export async function pressAbility(id, opts = {}) {
  const found = cookbookEntry(id);
  const session = found ? ctx.sessionDocs.get(bookOf(found)) : null;
  if (!session || !(await verifyDoc(session.doc))) return { records: [], reason: "book-closed" };
  const fields = { ...found.entry.fields };
  delete fields.effects;
  const entry = declaresOnly(found.entry) ? { ...found.entry, fields } : found.entry;
  const view = { ...found.cb, entries: { [id]: entry } };
  const node = await executeEntry(session.doc, view, data.registers, id, opts);
  if (!node?.ok) return { records: [], reason: node?.reason === "needs-pdf" ? "needs-pdf" : "no-match" };
  const where = { book: node.book ?? null, page: node.page ?? null };
  const source = bookOf(found);
  return { records: Object.entries({ name: null, description: null, ...node.fields }).map(([field, value]) => ({ source, entry: id, field, value, in: where })), reason: null };
}
