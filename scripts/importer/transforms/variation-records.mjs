/**
 * Stage 2 transform: a variation's node, from the staging records the entry
 * press puts for it (`entry-press.mjs` `pressEntry`). It reads records only: it
 * opens no book and matches no word. It carries the read of `importVariations`
 * (`importing/variations.mjs`), which hands this module to the shared loop
 * (`importing/entry-import.mjs`); `bindVariation` builds the item from the node.
 */
import { cookbookEntry, bookOf } from "../importing/state.mjs";
import { nodeOfPress } from "./records.mjs";

/** The books whose variation entries this transform stands for, by book id. */
export const BOOKS = Object.freeze({ rr: true, jj: true });

/**
 * One variation entry's node, as `bindVariation` reads an executed one; null
 * where the press read nothing.
 * @param {{records: object[], reason: string|null, misses: number}} press `pressEntry`'s result
 * @param {string} id the entry's cookbook id
 */
export const nodeOf = (press, id) => nodeOfPress(press, id);

/** Whether the entry `id` belongs to a book listed in `BOOKS`. */
export const serves = (id) => BOOKS[bookOf(cookbookEntry(id))] === true;
