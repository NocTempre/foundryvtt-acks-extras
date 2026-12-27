/**
 * Importing runtime: reading one entry off the seat's own book for an import or a repair, the passed-over tally, the per-run page cache.
 * The facade ../importing.mjs re-exports what the rest of the module imports by name.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { repairWrite } from "../refresh.mjs";
import { executeEntry } from "../executor.mjs";
import { holdingLive, verifyDoc } from "../book-handle.mjs";
import { holdingPresses } from "../entry-press.mjs";
import { data, ctx, cookbookEntry, bookOf, bookLabel } from "./state.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";
import * as services from "../../lib/services.mjs";
import { lostEntries, startBlanks, takeBlanks, unfoundIn, warnUnfound } from "../blank-reads.mjs";
import { runLost, runNotes } from "../progress.mjs";
import { said } from "../notice.mjs";

/** The open read hold (`holdingReads`): executed nodes by session doc, then entry id, and the counts it logs. */
let heldReads = null;

/** What the open run owes for want of the PDF, by book id: `{pictures, entries}` counts. */
const owed = new Map();

/** The labels of the books a rules-table read wanted and did not have open. */
const owedTables = /** @type {Set<string>} */ (new Set());

/** How many `noticingOwed` scopes stand; the outermost one's end says what is owed. */
let owedScopes = 0;

/** How many lost entries the notice names; the console names every one. */
const LOST_NAMED = 12;

/**
 * The line that counts and names the entries a run could not write.
 * @param {string[]} ids
 * @returns {string}
 */
function lostLine(ids) {
  const names = ids.slice(0, LOST_NAMED).map((id) => /** @type {{entry?: {name?: string}}|null} */ (cookbookEntry(id))?.entry?.name ?? id).join(", ");
  const more = ids.length - LOST_NAMED;
  return game.i18n.format(`${LANG_PREFIX}.ui.${more > 0 ? "lostEntriesMore" : "lostEntries"}`, { n: ids.length, names, more });
}

/**
 * Say once what the run owes, then forget it: the pictures it could not read, the picture-read
 * entries it could not make, the books its rules tables wanted, and the entries holding a part that did not read where its book
 * prints it (`blank-reads.mjs`, whose tally this closes), and the people short of a proficiency. The entries it could not write are said first, as a fault.
 */
function sayOwed() {
  const tell = (/** @type {string} */ line) => {
    runNotes.push(line);
    notifyGuidance("warn", `${MODULE_ID} | ${line}`);
  };
  const say = (key, field) => {
    const books = [...owed].filter(([, n]) => n[field]);
    if (!books.length) return;
    const n = books.reduce((sum, [, count]) => sum + count[field], 0);
    tell(game.i18n.format(`${LANG_PREFIX}.ui.${key}`, { n, books: books.map(([id]) => bookLabel(id)).join(", ") }));
  };
  const lost = lostEntries();
  const unfound = unfoundIn();
  const blanks = takeBlanks();
  try {
    if (lost.length) {
      const line = lostLine(lost);
      for (const id of lost) runLost.add(id);
      runNotes.push(line);
      notifyFault("warn", `${MODULE_ID} | ${line}`);
      console.warn(`${MODULE_ID} | not written: ${lost.join(", ")}`);
    }
    say("owedPictures", "pictures");
    say("owedEntries", "entries");
    if (owedTables.size) tell(game.i18n.format(`${LANG_PREFIX}.tables.missingBooks`, { books: [...owedTables].join(", ") }));
    if (unfound.length) {
      tell(game.i18n.format(`${LANG_PREFIX}.ui.unfoundProficiencies`, { n: unfound.length }));
      warnUnfound(unfound);
    }
    if (blanks) tell(game.i18n.format(`${LANG_PREFIX}.ui.blankReads`, { n: blanks }));
  } finally {
    owed.clear();
    owedTables.clear();
    owedIds.clear();
  }
}

/** Add `n` to what the run owes of `field` for `bookId`; outside every scope it is said at once. */
function owe(bookId, field, n) {
  const count = owed.get(bookId) ?? { pictures: 0, entries: 0 };
  count[field] += n;
  owed.set(bookId, count);
  if (!owedScopes) sayOwed();
}

/** Count `n` pictures of `bookId` that could not be read for want of the PDF. */
export const owePictures = (bookId, n = 1) => owe(bookId, "pictures", n);

/**
 * Count the books, by label, that a rules-table read wanted and this seat has not connected.
 * @param {string[]} [labels]
 * @returns {void}
 */
export function oweTables(labels = []) {
  for (const label of labels) owedTables.add(label);
  if (!owedScopes) sayOwed();
}

/** The entries already counted by id, so one read again in the same run is owed once. */
const owedIds = /** @type {Set<string>} */ (new Set());

/**
 * Count one entry of `bookId` that could not be made because its text is read from a picture and the PDF is not here.
 * @param {unknown} bookId
 * @param {unknown} id the entry's id: a run may meet it twice
 * @returns {void}
 */
export function oweEntry(bookId, id) {
  if (owedIds.has(String(id))) return;
  owedIds.add(String(id));
  owe(bookId, "entries", 1);
}

/**
 * `oweEntry` where a press came back empty for want of the PDF; nothing for any other reason.
 * @param {unknown} reason the press's
 * @param {unknown} bookId
 * @param {unknown} id
 * @returns {void}
 */
export function oweUnread(reason, bookId, id) {
  if (reason === "needs-pdf") oweEntry(bookId, id);
}

/**
 * Puts to the Judge the changes to the rules tables a run left standing, and brings what is built from a
 * table they reset up to it. Never awaited: an import left running alone ends with the question open.
 * @returns {Promise<void>}
 */
async function askHeldTables() {
  try {
    const provider = /** @type {{askHeld?: () => Promise<string[]>} | null | undefined} */ (services.get("ruledata-import"));
    const imported = ((await provider?.askHeld?.()) ?? []).map((docId) => ({ docId, tables: [] }));
    const { importer } = /** @type {{importer: {cookbookImportTables: (only: null, options: object) => Promise<unknown>}}} */ (/** @type {unknown} */ (globalThis.acksExtras));
    if (imported.length) await importer.cookbookImportTables(null, { phase: "apply", read: { imported } });
  } catch (error) {
    console.error(`${MODULE_ID} | asking about the edited rules tables failed`, error);
    notifyFault("error", `${MODULE_ID} | ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Run `run` with what it owes for want of the PDF (`owePictures`, `oweEntry`) counted into one
 * notice, said when the outermost scope ends, so a chain of steps speaks once. A count made
 * outside every scope is said at once. Nothing is said for a run that owed nothing. The
 * entries noted blank (`noteBlank`) inside the scope are counted into one notice of their own.
 * The changes to the rules tables the run left standing are asked about at the same end.
 */
export async function noticingOwed(run) {
  if (!owedScopes) startBlanks();
  owedScopes++;
  try {
    return await run();
  } finally {
    if (!--owedScopes) {
      sayOwed();
      void askHeldTables();
    }
  }
}

/**
 * Whether the picture `field` of a read (`art`, or the family's `plate`) was left unread and no
 * file stands for entry `id` in the art directory, so nothing can be written for it: the picture
 * is owed, and counted against `bookId` when the PDF is what is missing. A file on disk answers
 * for an unread page (`uploadPageArt` reuses it), and so is not owed.
 *
 * @param {string} bookId
 * @param {object} node an executed entry
 * @param {string} id the id the picture's file is named by
 * @param {string} [field]
 */
export async function pictureOwed(bookId, node, id, field = "art") {
  const read = node?.fields?.[field];
  if (!read?.unread) return false;
  if (await ctx.cachedArt?.(id).catch(() => null)) return false;
  if (read.owed) owePictures(bookId);
  return true;
}

/**
 * Run `run` with one execution per entry: inside it, `readForImport` and
 * `repairFromEntry` answer a repeated read of an entry from the node the first
 * read produced, copied, so a repair's second pass does not re-extract what its
 * first pass read. Nodes only, never pages. A node is kept under the open book
 * it was read from, so a book closed and reopened inside the hold reads again.
 * A hold already standing is joined; the outermost one clears it and logs how
 * many entries it read and how many reads it answered again. It also keeps
 * every book's live document open for the run (`holdingLive`), opens the entry
 * press's own hold (`holdingPresses`), which answers a repeated press the same
 * way from its own nodes, and counts what the run owes for want of the PDF into
 * one notice (`noticingOwed`).
 */
export async function holdingReads(run) {
  if (heldReads) return run();
  heldReads = { nodes: new WeakMap(), entries: 0, hits: 0 };
  try {
    return await noticingOwed(() => holdingLive(() => holdingPresses(run)));
  } finally {
    const { entries, hits } = heldReads;
    heldReads = null;
    console.debug(`${MODULE_ID} | read hold ended: ${entries} entries read, ${hits} reads answered again`);
  }
}

/**
 * Execute one entry of `session`'s book, through the read hold when one stands
 * and `opts` carries nothing but `pageCache` (any other option changes what the
 * node holds). The hold keeps the promise and forgets it when it rejects; every
 * caller gets its own copy, and a node that cannot be copied is not kept.
 */
async function executeHeld(session, found, id, opts) {
  const run = () => executeEntry(session.doc, found.cb, data.registers, id, opts);
  const hold = heldReads;
  if (!hold || Object.keys(opts).some((key) => key !== "pageCache")) return run();
  if (!hold.nodes.has(session.doc)) hold.nodes.set(session.doc, new Map());
  const kept = hold.nodes.get(session.doc);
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
 * Write a fresh read of `id` over one imported document: execute the entry on
 * this seat, bind it with `build(node)`, and write the build under `policy`
 * (`repairWrite`). Resolves to the written plan, or to why nothing was
 * written — `book-closed` when the entry's book is not open here or its file
 * cannot be opened and fingerprinted (`verifyDoc`), `needs-pdf` when the
 * entry's text is read from a picture and no PDF is here, `no-match`
 * when its page no longer matches, `error` when the binding threw. The
 * tally's `decision`, or its force, says what becomes of a hand-written
 * description.
 */
export async function repairFromEntry(doc, id, build, policy, tally = null) {
  const found = cookbookEntry(id);
  const session = found ? ctx.sessionDocs.get(bookOf(found)) : null;
  if (!session || !(await verifyDoc(session.doc))) return "book-closed";
  const node = await executeHeld(session, found, id, {}).catch(() => null);
  if (!node?.ok) return node?.reason === "needs-pdf" ? "needs-pdf" : "no-match";
  let built;
  try {
    built = await build(node);
  } catch (err) {
    console.error(`${MODULE_ID} | repair ${id}: the binding failed`, err);
    return "error";
  }
  return repairWrite(doc, built, policy, tally);
}

/**
 * Read one entry off the seat's own book for an import: `{node}` when the
 * page yielded one, else `{node: null, reason}` — `book-closed` when the
 * entry's book is not open here or its file cannot be opened and fingerprinted
 * (`verifyDoc`), `needs-pdf` when the entry's text is read from a picture and no
 * PDF is here, `no-match` when its page no longer matches
 * the cookbook. Inside `holdingReads`, a repeated read of one entry is served
 * from the first. An import creates nothing from a null node. `opts` is
 * `executeEntry`'s.
 * See docs/importer/DECISIONS.md, "Nothing is imported without the book — SUPERSEDED IN PART 2026-11-13 (the three equipment sweeps: `docs/DECISIONS.md` §29)".
 */
export async function readForImport(id, opts = {}) {
  const found = cookbookEntry(id);
  const session = found ? ctx.sessionDocs.get(bookOf(found)) : null;
  if (!session || !(await verifyDoc(session.doc))) return { node: null, reason: "book-closed" };
  const node = await executeHeld(session, found, id, opts);
  return node?.ok ? { node, reason: null } : { node: null, reason: node?.reason === "needs-pdf" ? "needs-pdf" : "no-match" };
}

/**
 * What an import run passed over with nothing read, counted by
 * `readForImport`'s reason. `count` records one and returns null, so a build
 * returns it, and `lines` says each count in a notice's words.
 */
export function passedOver() {
  const counts = { "book-closed": 0, "no-match": 0, "needs-pdf": 0 };
  return {
    count(reason) {
      if (reason in counts) counts[reason]++;
      return null;
    },
    get closed() {
      return counts["book-closed"];
    },
    get unmatched() {
      return counts["no-match"];
    },
    get needsPdf() {
      return counts["needs-pdf"];
    },
    get lines() {
      const out = [];
      if (counts["book-closed"]) out.push(said("passedClosed", { n: counts["book-closed"] }));
      if (counts["no-match"]) out.push(said("passedMismatch", { n: counts["no-match"] }));
      if (counts["needs-pdf"]) out.push(game.i18n.format(`${LANG_PREFIX}.ui.passedNeedsPdf`, { n: counts["needs-pdf"] }).replace(/\.$/, ""));
      return out;
    },
  };
}

/**
 * One page cache per book, living exactly as long as one bulk run, so a page
 * printed with many entries is extracted once per run rather than once per
 * entry. Nothing here outlives the run.
 * See docs/importer/DECISIONS.md, "Writes are batched, because a write costs what the shelf already holds (2026-08-24)".
 *
 * @returns a `(bookId) => Map` to pass as `executeEntry`'s `opts.pageCache`
 */
export function runPageCache() {
  const perBook = new Map();
  return (bookId) => {
    if (!perBook.has(bookId)) perBook.set(bookId, new Map());
    return perBook.get(bookId);
  };
}
