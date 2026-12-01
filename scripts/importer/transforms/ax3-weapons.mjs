/**
 * Stage 2 transform: a person a book prints in full, whose quick-stat line states
 * its weapons by position, to the weapon names the sheet import writes into its
 * weapons table. It reads the executed statline and the entry's `weapons` only
 * (`text-spans.mjs`): it opens no book, matches no word and guesses no name.
 *
 * `weapons` is `{hash, spans}`, one span per printed weapon in printed order over
 * the line's attack and damage texts. A line that is not the compiled printing
 * (its hash differs, or the entry states no weapons) gives no weapons and a
 * console warning naming the entry; no other reader fills them. A weapon is a
 * name as printed with its printed bonus or quality: a blow of the body, a spell
 * and an attack whose damage is words are not weapons and no span names them.
 */
import { MODULE_ID } from "../constants.mjs";
import { readWeapons } from "../text-spans.mjs";

/** The book whose people this transform serves: its spans are that book's. */
export const BOOK = "ax3"; // silo-ok: the transform is one book's recipe; the book id guards it

/**
 * The weapons of one person from its line.
 * @param {object} c
 * @param {object} c.entry the person's cookbook entry (`weapons`), carrying its `book`
 * @param {object} c.sl the executed statline
 * @param {string} [c.id] the entry's cookbook id, for a warning
 * @returns {string[]|null} the names in printed order, `[]` where the entry states none or the line is not the
 *   printing it was compiled against; null for a book this transform does not serve, which another reader answers
 */
export function weaponsOf({ entry, sl, id = "" }) {
  if (entry?.book !== BOOK) return null;
  const names = readWeapons(entry.weapons, sl);
  if (names) return names;
  console.warn(`${MODULE_ID} | ${id}: the weapons are not stated for this printing of the line, left blank`);
  return [];
}
