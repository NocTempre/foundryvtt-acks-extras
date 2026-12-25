/**
 * Stage 2 transform: a person a book prints in full, whose quick-stat line states
 * its weapons by position, to the weapon names the sheet import writes into its
 * weapons table. It reads the executed statline and the entry's `weapons` only
 * (`text-spans.mjs`): it opens no book, matches no word and guesses no name.
 *
 * `weapons` is `{spans}`, one span per printed weapon in printed order over
 * the line's attack and damage texts, read by position. A list that does not
 * read, or an entry that states none, gives no weapons and a blank note
 * naming the entry (`noteBlank`); no other reader fills them. A weapon is a
 * name as printed with its printed bonus or quality: a blow of the body, a spell
 * and an attack whose damage is words are not weapons and no span names them.
 */
import { noteBlank } from "../blank-reads.mjs";
import { readWeapons } from "../text-spans.mjs";

/** The book every one of whose people states its weapons; another book's person is served where its entry does. */
export const BOOK = "ax3"; // The transform is one book's recipe; the book id guards it

/**
 * The weapons of one person from its line.
 * @param {object} c
 * @param {object} c.entry the person's cookbook entry (`weapons`), carrying its `book`
 * @param {object} c.sl the executed statline
 * @param {string} [c.id] the entry's cookbook id, for its blank note
 * @returns {string[]|null} the names in printed order, `[]` where the entry states none or its list does not
 *   read; null for another book's person whose entry states none, which another reader answers
 */
export function weaponsOf({ entry, sl, id = "" }) {
  if (entry.book !== BOOK && !entry.weapons) return null;
  const names = readWeapons(entry.weapons, sl);
  if (names) return names;
  noteBlank(id, "the weapons are not read at the stated positions, left blank");
  return [];
}
