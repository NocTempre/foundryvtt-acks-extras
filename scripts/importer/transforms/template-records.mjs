/**
 * Stage 2 transform: a monster template's node, from the staging records the
 * entry press puts for it (`entry-press.mjs` `pressEntry`). It reads records
 * only: it opens no book and matches no word. It carries the read of
 * `importTemplate` (`importing/monster.mjs`), which hands this module to the
 * shared helpers (`importing/entry-import.mjs`); the grids, the description and
 * the stat cells are read off the node it returns.
 */
import { cookbookEntry, bookOf } from "../importing/state.mjs";
import { nodeOfPress } from "./records.mjs";

/** The books whose template entries this transform stands for, by book id. */
export const BOOKS = Object.freeze({ mm: true });

/**
 * One template entry's node, as `importTemplate` reads an executed one; null
 * where the press read nothing. The node carries the entry's `id`, which the
 * stat-cell read (`cellsOf`) looks the cookbook entry up by.
 * @param {{records: object[], reason: string|null, misses: number}} press `pressEntry`'s result
 * @param {string} id the entry's cookbook id
 */
export const nodeOf = (press, id) => {
  const node = nodeOfPress(press, id);
  return node && { ...node, id };
};

/** Whether the entry `id` belongs to a book listed in `BOOKS`. */
export const serves = (id) => BOOKS[bookOf(cookbookEntry(id))] === true;
