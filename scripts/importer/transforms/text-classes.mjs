/**
 * Stage 2 transform: a class whose tables are text and whose sentences state
 * facts by position, to the facts the class binder takes (`bindClass`'s
 * `recipe`). It reads the executed class node and the entry's `reads` only
 * (`text-spans.mjs`): it opens no book, parses no prose and matches no word.
 *
 * The recipe holds the facts the spans state and nothing else: key attributes,
 * requirements, the cleave rule, the proficiency gains and the tongues. The
 * class's level table, saves, ladders and templates are read from its tables
 * by the binder as for any class with text tables, and the recipe leaves them
 * empty. A text that is not the printing the `reads` were compiled against
 * blanks the facts that point into it, never reads them from the sentences.
 */
import { MODULE_ID } from "../constants.mjs";
import { SPAN_TEXTS, spanReader, classTexts, classFacts } from "../text-spans.mjs";

/**
 * The facts of one class from its spans.
 * @param {object} c
 * @param {object} c.entry the class's cookbook entry (`reads`, `skills`)
 * @param {object} c.node the executed class entry
 * @param {string} [c.id] the class's cookbook id, for a warning
 * @returns {object|null} a recipe for `bindClass` with `languages` (`{granted, count}`) where the page states tongues;
 *   null where the entry carries no `reads`
 */
export function textClassRecipe({ entry, node, id = "" }) {
  const reads = entry?.reads;
  if (!reads?.hashes) return null;
  const texts = classTexts(node?.fields);
  const reader = spanReader(texts, reads.hashes);
  const unheld = SPAN_TEXTS.filter((name) => !reader.holds(name));
  if (unheld.length) console.warn(`${MODULE_ID} | ${id}: the ${unheld.join(", ")} text is not the printing this entry was compiled against, the facts that point into it are left blank`);
  const { keyAttributes, requirements, cleaves, gains, tongues } = classFacts(reads, texts);
  return {
    levels: [],
    ladders: [],
    slotRows: [],
    priced: null,
    requirements,
    keyAttributes,
    cleaves,
    gains,
    skills: (entry.skills ?? []).map((s) => ({ ref: s.ref, ladderKey: s.ladderKey ?? "" })),
    awards: [],
    // The page's own tongues, with no open pick: a class that states none keeps the binder's default.
    ...(tongues.length ? { languages: { granted: tongues, count: 0 } } : {}),
  };
}
