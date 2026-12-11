/**
 * Stage 2 transform: a merchandise table's node, from the staging records the
 * entry press puts for it (`entry-press.mjs` `pressEntry`). It reads records
 * only: it opens no book and matches no word. It carries the read of the grids
 * that `importMerchandise` and its demand append (`importing/variations.mjs`)
 * take through `pressedNode` (`importing/entry-import.mjs`); `planMerchandise`
 * and `planDemand` (`merchandise-binding.mjs`) read the node's grids.
 */
import { nodeOfPress } from "./records.mjs";

/** The cookbook ids this transform stands for: the two merchandise tables and the demand table. */
export const ENTRIES = new Set(["def.merchandise.table", "def.merchandise.masterworks", "def.demand.adjustments"]);

/**
 * One table entry's node, as the planners read an executed one; null where the
 * press read nothing.
 * @param {{records: object[], reason: string|null, misses: number}} press `pressEntry`'s result
 * @param {string} id the entry's cookbook id
 */
export const nodeOf = (press, id) => nodeOfPress(press, id);

/** Whether the entry `id` is listed in `ENTRIES`. */
export const serves = (id) => ENTRIES.has(id);
