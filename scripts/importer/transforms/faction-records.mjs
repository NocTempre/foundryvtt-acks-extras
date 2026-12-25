/**
 * Stage 2 transform: an organisation's or a strength grid's node, from the
 * staging records the entry press puts for its entry (`entry-press.mjs`
 * `pressEntry`). It reads records only: it opens no book and matches no word.
 * It carries the reads of `cookbookImportFactions`
 * (`importing/adventure-places.mjs`), which asks `listed` and `pressedNode`
 * (`importing/entry-import.mjs`) with it; the faction's name, notes and
 * strength are built off the node it returns.
 */
import { cookbookEntry, bookOf } from "../importing/state.mjs";
import { nodeOfPress } from "./records.mjs";

/**
 * The books whose organisation and strength-grid entries this transform stands
 * for, by book id. A plain object, so a suite can add its invented books for its
 * run.
 */
export const BOOKS = { ax1: true, ax3: true, ax5: true, oys: true };

/**
 * One entry's node; null where the press read nothing, and where the entry's
 * anchor no longer holds on the page (`fields.anchor.ok === false`), which the
 * step refuses as a page that did not match.
 */
export const nodeOf = (press, id) => {
  const node = nodeOfPress(press, id);
  return node && node.fields?.anchor?.ok !== false ? node : null;
};

/** Whether the entry `id` belongs to a book listed in `BOOKS`. */
export const serves = (id) => BOOKS[bookOf(cookbookEntry(id))] === true;
