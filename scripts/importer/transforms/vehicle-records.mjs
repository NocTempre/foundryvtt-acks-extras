/**
 * Stage 2 transform: a vehicle table's node, from the staging records the entry
 * press puts for it (`entry-press.mjs` `pressEntry`). It reads records only: it
 * opens no book and matches no word. It carries the read of `importVehicles`
 * (`importing/equipment.mjs`), which takes it through `pressedNode`
 * (`importing/entry-import.mjs`); `bindVehicleRow` builds the actor from each
 * row of the node's grids.
 */
import { nodeOfPress } from "./records.mjs";

/** The cookbook ids this transform stands for: the land and the sea vehicle tables. */
export const ENTRIES = new Set(["def.vehicle.landTable", "def.vehicle.seaTable"]);

/**
 * One table entry's node, as `importVehicles` reads an executed one; null where
 * the press read nothing.
 * @param {{records: object[], reason: string|null, misses: number}} press `pressEntry`'s result
 * @param {string} id the entry's cookbook id
 */
export const nodeOf = (press, id) => nodeOfPress(press, id);

/** Whether the entry `id` is listed in `ENTRIES`. */
export const serves = (id) => ENTRIES.has(id);
