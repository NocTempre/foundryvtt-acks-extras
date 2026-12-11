/**
 * Stage 2 transform: a settlement's point of interest, from the staging records
 * the entry press puts for its entry (`entry-press.mjs` `pressEntry`). It reads
 * records only: it opens no book and matches no word. It carries the read of
 * `cookbookImportPoiPlaces` (`importing/adventure-places.mjs`), which asks
 * `listed` and `pressedNode` (`importing/entry-import.mjs`) with it; the place's
 * name and notes, and a quarter's overview, are built off the node it returns.
 */
import { cookbookEntry, bookOf } from "../importing/state.mjs";
import { nodeOfPress } from "./records.mjs";

/**
 * The books whose points of interest this transform stands for, by book id. A
 * plain object, so a suite can add its invented books for its run.
 */
export const BOOKS = { ax3: true };

/** One point of interest's node, as the places step reads an executed one; null where the press read nothing. */
export const nodeOf = nodeOfPress;

/** Whether the entry `id` belongs to a book listed in `BOOKS`. */
export const serves = (id) => BOOKS[bookOf(cookbookEntry(id))] === true;
