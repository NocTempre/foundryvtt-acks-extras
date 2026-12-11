/**
 * Stage 2 transform: an equipment entry's node, from the staging records the
 * entry press puts for it (`entry-press.mjs` `pressEntry`). It reads records
 * only: it opens no book and matches no word. It carries the read of
 * `importEquipment` (`importing/equipment.mjs`), which takes it through
 * `pressedNode` (`importing/entry-import.mjs`), and of `repairEquipment`, which
 * takes it through `repairFromPress`; `buildEquipmentItem` and `bindAnimal` bind
 * the item or the animal actor from the node.
 */
import { cookbookEntry, bookOf } from "../importing/state.mjs";
import { nodeOfPress } from "./records.mjs";

/** The books whose equipment entries this transform stands for, by book id. */
export const BOOKS = Object.freeze({ rr: true, bta: true, ax1: true, jj: true, cat: true });

/**
 * One equipment entry's node, as `buildEquipmentItem` reads an executed one;
 * null where the press read nothing.
 * @param {{records: object[], reason: string|null, misses: number}} press `pressEntry`'s result
 * @param {string} id the entry's cookbook id
 */
export const nodeOf = (press, id) => nodeOfPress(press, id);

/** Whether the entry `id` belongs to a book listed in `BOOKS`. */
export const serves = (id) => BOOKS[bookOf(cookbookEntry(id))] === true;
