/**
 * Stage 2 transform: a class whose tables are text and whose sentences state
 * facts by position, to the facts the class binder takes (`bindClass`'s
 * `recipe`). It reads the executed class node and the entry's `reads` only
 * (`text-spans.mjs`): it opens no book, parses no prose and matches no word.
 *
 * The recipe holds the facts the spans state and nothing else: key attributes,
 * requirements, the cleave rule, the proficiency gains, the tongues and the count of open language picks. The
 * class's level table, saves, ladders and templates are read from its tables
 * by the binder as for any class with text tables, and the recipe leaves them
 * empty. A fact whose spans do not read is blank, never read from the
 * sentences.
 */
import { noteBlank } from "../blank-reads.mjs";
import { classTexts, classFacts } from "../text-spans.mjs";

/**
 * The facts of one class from its spans.
 * @param {object} c
 * @param {object} c.entry the class's cookbook entry (`reads`, `skills`; an entry with no `reads` states no fact)
 * @param {object} c.node the executed class entry
 * @param {string} [c.id] the class's cookbook id, for its blank note
 * @returns {object|null} a recipe for `bindClass` with `bonus` (the page's open language picks, 0 where it states none), `templateInt` (the Intellect bonus the templates assume, likewise) and
 *   `languages` (`{granted, count}`, the count the same picks) where the page states tongues; null where there is no entry
 */
export function textClassRecipe({ entry, node, id = "" }) {
  if (!entry) return null;
  // An entry that states no `reads` states nothing: every fact blank, none read from its sentences.
  const reads = entry.reads ?? {};
  const { keyAttributes, requirements, cleaves, gains, tongues, bonus, templateInt, blank } = classFacts(reads, classTexts(node?.fields));
  if (blank.length) noteBlank(id, `${blank.join(", ")} did not read at the stated positions, left blank`);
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
    // The open language picks the page states, whether or not it names a tongue (0 where it states none).
    bonus,
    templateInt,
    // The page's own tongues, and the open picks it states beside them (none where it states none): a class that states no tongue keeps the binder's default.
    ...(tongues.length ? { languages: { granted: tongues, count: bonus } } : {}),
  };
}
