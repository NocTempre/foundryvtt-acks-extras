/**
 * Stage 2 transform: the class-meta entries' nodes, from the staging records the
 * entry press puts for them (`entry-press.mjs` `pressEntry`). It reads records
 * only: it opens no book and matches no word. It carries the reads of the
 * proficiency-gains grid, the spell-repertoire pages, the invocation pages and
 * the Languages section's sentence, which `importing/classes.mjs` `classBuilder`
 * presses once per run and hands to `classGainsFor`, `classRepertoireFor`,
 * `classInvocationsFor` and `executeCommonTongue` (the word parse over the
 * node's fields stays there). A class's stored tables still reach
 * `readForImport` from `classBuilder`.
 */
import { nodeOfPress } from "./records.mjs";

/** The cookbook ids this transform stands for: the four class-meta reads. */
export const ENTRIES = new Set([
  "def.classmeta.profGains",
  "def.classmeta.spellRepertoires",
  "def.classmeta.invocationLists",
  "def.classmeta.startingTongues",
]);

/**
 * One class-meta entry's node, as the class builder reads an executed one; null
 * where the press read nothing (or only a part, unless `partial`).
 * @param {{records: object[], reason: string|null, misses: number}} press `pressEntry`'s result
 * @param {string} id the entry's cookbook id
 * @param {{partial?: boolean}} [options] `partial` takes a partial read's node
 */
export const nodeOf = (press, id, { partial = false } = {}) => nodeOfPress(press, id, { partial });

/** Whether the entry `id` is one this transform lists. */
export const serves = (id) => ENTRIES.has(id);
