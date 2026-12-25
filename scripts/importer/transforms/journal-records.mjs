/**
 * Stage 2 transform: a book journal's page, from the staging records the entry
 * press puts for its entry (`entry-press.mjs` `pressEntry`). It reads records
 * only: it opens no book and matches no word. It carries the read of
 * `cookbookImportJournals` (`importing/adventure-places.mjs`), which asks
 * `listed` and `pressedNode` (`importing/entry-import.mjs`) with it; the page's
 * text, table and creature line are built off the node it returns.
 */
import { cookbookEntry, bookOf } from "../importing/state.mjs";
import { nodeOfPress } from "./records.mjs";

/**
 * The books whose page-bound entries (a keyed room, a setting-detail table, a
 * passage read whole) this transform stands for, by book id. A plain object, so
 * a suite can add its invented books for its run.
 */
export const BOOKS = { ax1: true, ax2: true, ax3: true, ax4: true, ax5: true, ax6: true, cat: true, jj: true, le: true, oys: true, rr: true };

/** One page entry's node, as the journal step reads an executed one; null where the press read nothing. */
export const nodeOf = nodeOfPress;

/** Whether the entry `id` belongs to a book listed in `BOOKS`. */
export const serves = (id) => BOOKS[bookOf(cookbookEntry(id))] === true;
