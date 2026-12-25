/**
 * The entry press: the source adapter that reads one cookbook entry off the
 * seat's open book through the executor and returns staging records in memory,
 * `{source, entry, field, value, in}`, one for each field the read returned and
 * always one for `name` and `description` (null where the entry reads none).
 * The transforms under `transforms/` read the records and nothing else does;
 * `transforms/records.mjs` `nodeOfRecords` folds them back into the node shape
 * the binders take. `pressEntryPicture` presses an entry's picture the same way,
 * as one record whose value is the stored file's path.
 *
 * The entry runs as the one entry of a view of its own book, so the executor
 * scans exactly that page. A caller that wants the entry read differently passes
 * its own `entry` for the view (`ability-press.mjs` leaves an effects extraction
 * out of it).
 */
import { noteLost } from "./blank-reads.mjs";
import { MODULE_ID } from "./constants.mjs";
import { executeEntry } from "./executor.mjs";
import { withStated } from "./stated-entry.mjs";
import { verifyDoc } from "./book-handle.mjs";
import { ctx, data, cookbookEntry, bookOf } from "./importing/state.mjs";

/** The open press hold (`holdingPresses`): executed nodes by open book, then entry id, and the counts it logs. */
let held = null;

/**
 * Run `run` with one execution per entry pressed: inside it, a repeated
 * `pressEntry` of an entry read as the cookbook has it, with no option but
 * `pageCache`, is answered from a copy of the node the first press produced.
 * A node is kept under the open book it was read from, so a book closed and
 * reopened inside the hold reads again, and a read that throws is not kept. A
 * hold already standing is joined; the outermost one clears it and logs how
 * many entries it read and how many presses it answered again.
 * `importing/read.mjs` `holdingReads` opens one inside its own.
 */
export async function holdingPresses(run) {
  if (held) return run();
  held = { nodes: new WeakMap(), entries: 0, hits: 0 };
  try {
    return await run();
  } finally {
    const { entries, hits } = held;
    held = null;
    console.debug(`${MODULE_ID} | press hold ended: ${entries} entries read, ${hits} presses answered again`);
  }
}

/**
 * Execute one entry's view, through the open hold when `own` (the view holds
 * the cookbook's own entry) and `opts` carries nothing but `pageCache`; any
 * other option or view changes what the node holds. Every caller gets its own
 * copy of a kept node, and a node that cannot be copied is not kept.
 */
async function pressHeld(doc, view, id, opts, own) {
  const run = async () => withStated(await executeEntry(doc, view, data.registers, id, opts), view);
  const hold = held;
  if (!hold || !own || Object.keys(opts).some((key) => key !== "pageCache")) return run();
  if (!hold.nodes.has(doc)) hold.nodes.set(doc, new Map());
  const kept = hold.nodes.get(doc);
  let read = kept.get(id);
  if (read) hold.hits++;
  else {
    read = run();
    kept.set(id, read);
    hold.entries++;
    read.catch(() => {
      if (kept.get(id) === read) kept.delete(id);
    });
  }
  const node = await read;
  try {
    return structuredClone(node);
  } catch {
    if (kept.get(id) === read) kept.delete(id);
    return node;
  }
}

/**
 * Press one picture of an entry off the seat's own book: upload the page region
 * through the seat's art uploader and return the record `{source, entry, field,
 * value, in}` whose `value` is the stored file's path, or null where the book is
 * not open here, no uploader is wired, or the page holds no picture. A pixel miss
 * throws (`isPixelMiss`), for the caller to owe. No fingerprint check is made,
 * as with the uploader's other callers.
 *
 * @param {string} id the entry's cookbook id
 * @param {object} options
 * @param {string} [options.field] the record's field, `art` for the entry's own picture
 * @param {string} [options.file] the id the stored file is named by
 * @param {number} options.page the page the picture is on
 * @param {string|null} [options.name] the picture's XObject name
 * @param {number[]|null} [options.box] the region to cut, where the page holds several
 * @returns {Promise<{source: string, entry: string, field: string, value: string, in: {book: string, page: number, box: number[]|null}}|null>}
 */
export async function pressEntryPicture(id, { field = "art", file = id, page, name = null, box = null }) {
  const source = bookOf(cookbookEntry(id));
  const session = source ? ctx.sessionDocs.get(source) : null;
  if (!session || !ctx.uploadPageArt) return null;
  const up = await ctx.uploadPageArt(session.doc, { id: file, page, name, box });
  return up?.path ? { source, entry: id, field, value: up.path, in: { book: source, page, box } } : null;
}

/**
 * Press one entry off the seat's own book. `records` carries the entry's book and
 * first page in each record's `in`. `reason` is null where the page was read,
 * else why not: `book-closed` when the entry's book is not open here or its file
 * cannot be opened and fingerprinted (`verifyDoc`), `needs-pdf` when its text is
 * read from a picture and no PDF is here, `no-match` when its page no longer
 * matches the cookbook; `records` is empty then. Inside `holdingPresses`, a
 * repeated press of an entry read as the cookbook has it is answered from the
 * first. A throw from the read is the caller's to catch, as `executeEntry`'s is. With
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
  if (!session || !(await verifyDoc(session.doc))) return { records: [], reason: "book-closed", misses: 0, refusal: session?.doc?.refusal?.message ?? null };
  const view = { ...found.cb, entries: { [id]: entry ?? found.entry } };
  const node = await pressHeld(session.doc, view, id, opts, !entry).catch((/** @type {unknown} */ error) => {
    noteLost(id);
    throw error;
  });
  const where = { book: node?.book ?? null, page: node?.page ?? null };
  const source = bookOf(found);
  const recordsOf = (fields) => Object.entries({ name: null, description: null, ...fields }).map(([field, value]) => ({ source, entry: id, field, value, in: where }));
  if (node?.ok) return { records: recordsOf(node.fields), reason: null, misses: 0 };
  if (partial && Object.keys(node?.fields ?? {}).length) return { records: recordsOf(node.fields), reason: "partial", misses: node.misses?.length ?? 0 };
  if (node?.reason === "needs-pdf") return { records: [], reason: "needs-pdf", misses: 0 };
  // A caller's own view of the entry may ask for a part this page does not print.
  if (!entry) noteLost(id);
  return { records: [], reason: "no-match", misses: 0 };
}
