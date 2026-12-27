/**
 * Stage 2 transform: a spell's node, from the staging records the entry press
 * puts for it (`entry-press.mjs` `pressEntry`). It reads records only: it opens
 * no book and matches no word. It carries the read of `importSpellEntry`
 * (`importing/variations.mjs`), which hands this module to the shared loop
 * (`importing/entry-import.mjs`); `bindSpellNamed` builds the item from the
 * node and keeps the stat-block parse. `importSpells` and `repairCarriedSpells`
 * press the same entries through the same transform.
 */
import { cookbookEntry, bookOf } from "../importing/state.mjs";
import { withListedSpell } from "./listed-spells.mjs";
import { nodeOfPress } from "./records.mjs";

/** The books whose spell entries this transform stands for, by book id. */
export const BOOKS = Object.freeze({ rr: true, bta: true, ax2: true, ax5: true, ax6: true, oys: true, hfh: true });

/**
 * One spell entry's node, as `bindSpell` reads an executed one; null where the
 * press read nothing.
 * @param {{records: object[], reason: string|null, misses: number}} press `pressEntry`'s result
 * @param {string} id the entry's cookbook id
 */
export const nodeOf = (press, id) => withListedSpell(id, /** @type {{entry?: object}|null} */ (cookbookEntry(id))?.entry, nodeOfPress(press, id));

/** Whether the entry `id` belongs to a book listed in `BOOKS`. */
export const serves = (id) => BOOKS[bookOf(cookbookEntry(id))] === true;
