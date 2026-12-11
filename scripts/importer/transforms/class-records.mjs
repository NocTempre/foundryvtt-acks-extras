/**
 * Stage 2 transform: a class entry's node, from the staging records the entry
 * press puts for it (`entry-press.mjs` `pressEntry`). It reads records only: it
 * opens no book and matches no word. It carries the read of `importClasses`
 * (`importing/classes.mjs`, row M275), which takes it through `pressedNode`
 * (`importing/entry-import.mjs`); `bindClass` builds the item from the node.
 * `classBuilder`'s build step still reaches `readForImport` (row M274, listed)
 * for a class's stored progression tables (`entry.classTables`). The class
 * repair (`cookbookUpdateClasses`) takes its node through `pressedNode` as the
 * import does.
 */
import { cookbookEntry, bookOf } from "../importing/state.mjs";
import { nodeOfPress } from "./records.mjs";

/** The books whose class entries this transform stands for, by book id. */
export const BOOKS = Object.freeze({ rr: true, bta: true, ax2: true, pc: true, hfh: true, axc: true, dtc: true, cat: true });

/**
 * One class entry's node, as `bindClass` reads an executed one; null where the
 * press read nothing.
 * @param {{records: object[], reason: string|null, misses: number}} press `pressEntry`'s result
 * @param {string} id the entry's cookbook id
 */
export const nodeOf = (press, id) => nodeOfPress(press, id);

/** Whether the entry `id` belongs to a book listed in `BOOKS`. */
export const serves = (id) => BOOKS[bookOf(cookbookEntry(id))] === true;
