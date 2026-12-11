/**
 * Stage 2 transform: the class-meta entries' nodes, from the staging records the
 * entry press puts for them (`entry-press.mjs` `pressEntry`). It reads records
 * only: it opens no book and matches no word. It carries the reads of the
 * proficiency-gains grid, the spell-repertoire pages, the invocation pages and
 * the Languages section's sentence, which `importing/classes.mjs` `classBuilder`
 * presses once per run and hands to `classGainsFor`, `classRepertoireFor` and
 * `classInvocationsFor`; the Languages section's node it reads itself
 * (`commonTongue`, by the span the entry states). A class's stored tables still
 * reach `readForImport` from `classBuilder`.
 */
import { nodeOfPress } from "./records.mjs";
import { classTexts, spanReader } from "../text-spans.mjs";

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

/**
 * What the common tongue is called in this setting: the proper name the Languages
 * section's row states by one span over its body (`reads.common`). Null for a null
 * node (no book, or the page did not read), for a row that states no span, and
 * where the span no longer holds a whole proper name as printed.
 * See docs/importer/DECISIONS.md, "2026-08-16 — who speaks which: read off the spread, defaulted off the chapter".
 * @param {{fields?: object}|null} node the executed `def.classmeta.startingTongues`
 * @param {{reads?: {common?: Array}}|null} entry the cookbook entry of that id
 * @returns {string|null}
 */
export function commonTongue(node, entry) {
  const span = entry?.reads?.common;
  return node && span ? spanReader(classTexts(node.fields)).name(span) : null;
}
