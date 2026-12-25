// @ts-check
/**
 * Stage 2 transform: a book's roll table, from the staging records the entry
 * press puts for its entry (`entry-press.mjs` `pressEntry`). It reads records
 * only: it opens no book and matches no word. It carries the read of
 * `cookbookImportRollTables` (`importing/adventure-maps.mjs`), which asks
 * `listed` and `pressedNode` (`importing/entry-import.mjs`) with it; the table's
 * rows, die and description are built off the node it returns.
 */
import { cookbookEntry, bookOf } from "../importing/state.mjs";
import { nodeOfPress } from "./records.mjs";

/**
 * The books whose roll tables this transform stands for, by book id: the
 * adventure books and the Judges Journal. A plain object, so a suite can add
 * its invented books for its run.
 */
export const BOOKS = /** @type {Record<string, boolean>} */ ({ ax1: true, ax2: true, ax3: true, ax4: true, ax5: true, ax6: true, jj: true, oys: true });

/** One roll table entry's node, as the table step reads an executed one; null where the press read nothing. */
export const nodeOf = nodeOfPress;

/**
 * Whether the entry `id` belongs to a book listed in `BOOKS`.
 * @param {string} id the entry's cookbook id
 * @returns {boolean}
 */
export const serves = (id) => BOOKS[String(bookOf(cookbookEntry(id)))] === true;
