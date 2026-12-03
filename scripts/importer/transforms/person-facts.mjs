/**
 * Stage 2 transform: a person a book prints in full, whose class, level, save and
 * proficiencies a row here states by position, to the facts the sheet import
 * binds (`character-binding.mjs:sheetValuesFromStatline`). It reads the executed
 * statline and `ROWS` only (`text-spans.mjs`): it opens no book, matches no word
 * and guesses no name.
 *
 * `ROWS` holds, for each person's cookbook id, positions and no words: `hash`,
 * the `lineHash` of the executed line the row was written for; `class`, `level`
 * and `save`, the character spans `[from, to)` of the line that hold them;
 * `list`, the span of the proficiency list, and `profs`, one entry for each
 * printed proficiency in line order (`name`, and `selection` or `rank` where the
 * line prints one), as a template cell's entries are
 * (`text-spans.mjs:profCellProblems`). The compiler proves every row against
 * the line it executes (`personFactsRowProblems`), so a row that no longer holds
 * drops its entry at compile. A person with no row here is not this transform's:
 * it gives null and the line's own reading answers.
 */
import { MODULE_ID } from "../constants.mjs";
import { readPersonFacts, personFactsProblems } from "../text-spans.mjs";

/** The stated facts of each person, by cookbook id. */
const ROWS = {
  "ax3.npc78": { hash: "btxuk6", class: [0, 7], level: [8, 9], save: [192, 194], list: [234, 303], profs: [{ name: [234, 249] }, { name: [251, 265], selection: [267, 286] }, { name: [289, 303] }] },
  "ax3.npc79": { hash: "iqlqzh", class: [0, 7], level: [8, 9], save: [150, 152], list: [193, 240], profs: [{ name: [193, 208] }, { name: [210, 224] }, { name: [226, 240] }] },
};

/**
 * What is wrong with one person's row against its executed line (`personFactsProblems`).
 * @param {string} id the person's cookbook id
 * @param {object} sl the executed statline
 * @returns {string[]|null} the problems, empty for a sound row; null for an id with no row
 */
export function personFactsRowProblems(id, sl) {
  return Object.hasOwn(ROWS, id) ? personFactsProblems(ROWS[id], sl) : null;
}

/**
 * The facts of one person from its line.
 * @param {object} c
 * @param {string} c.id the person's cookbook id
 * @param {object} c.sl the executed statline
 * @param {{resolve: Function, nameOf: Function}} c.lookup the library's answer for a printed proficiency, as `readProfCell` takes it
 * @returns {{class: {name: string, level: number}|null, save: string, proficiencies: object[]}|null} null for a
 *   person this transform holds no row for, which the line's own reading answers; no class, no save and no
 *   proficiencies, with one console warning, where the line is not the printing the row was written for
 */
export function personFactsOf({ id, sl, lookup }) {
  if (!Object.hasOwn(ROWS, id)) return null;
  const facts = readPersonFacts(ROWS[id], sl, lookup);
  if (facts) return facts;
  console.warn(`${MODULE_ID} | ${id}: the class, level and proficiencies are not stated for this printing of the line, left blank`);
  return { class: null, save: "", proficiencies: [] };
}
