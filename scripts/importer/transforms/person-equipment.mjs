/**
 * Stage 2 transform: a person a book prints in full, whose equipment list a row
 * states by position, to the pieces the sheet import writes into its gear list.
 * It reads the executed statline and the entry's `equipment` only
 * (`text-spans.mjs`): it opens no book and matches no word.
 *
 * `equipment` is `{spans}`, one span per printed piece in printed order over
 * the line's whole printed text, read by position. A span leaves out the clause that sets a
 * condition before a list and the word that joins its last piece, so neither is
 * kept as an item, and a list the line's reader cut at a semicolon is read whole.
 * A row that states none gives null and the line's own reading stands; a list
 * that does not read gives null and a blank note naming the entry (`noteBlank`).
 *
 * `equipment.keys` are the places in `spans` of the pieces that are keys a lock of the book names.
 */
import { noteBlank } from "../blank-reads.mjs";
import { COUNT_WORDS, readEquipment } from "../text-spans.mjs";
import { printKey } from "../printed-name.mjs";

/**
 * A piece whose count the page prints as a word, with the figure in its place, as the sheet lists a count.
 * @param {string} name
 */
function counted(name) {
  const [first = "", ...rest] = name.split(" ");
  const count = rest.length ? /** @type {number|undefined} */ (COUNT_WORDS.get(printKey(first))) : undefined;
  return count === undefined ? name : [count, ...rest].join(" ");
}

/**
 * The equipment pieces of one person from its line.
 * @param {object} c
 * @param {object} c.entry the person's cookbook entry (`equipment`)
 * @param {object} c.sl the executed statline
 * @param {string} [c.id] the entry's cookbook id, for its blank note
 * @returns {{place: string, name: string}[]|null} the pieces, each with the list of the sheet it goes in, in printed order; null where the entry states none or its list does not
 *   read, which the line's own reading answers
 */
export function equipmentOf({ entry, sl, id = "" }) {
  if (!entry?.equipment) return null;
  const pieces = readEquipment(entry.equipment, sl);
  if (pieces) return /** @type {{place: string, name: string}[]} */ (pieces).map((piece) => ({ ...piece, name: counted(piece.name) }));
  noteBlank(id, "the equipment is not read at the stated positions, read from the line's words");
  return null;
}

/**
 * The keys among one person's equipment, as the sheet lists them; empty where the entry states none or the list does not read.
 * @param {{equipment?: {spans: object[], keys?: number[]}}} entry the person's cookbook entry
 * @param {{name: string}[]|null} pieces `equipmentOf`'s answer
 * @returns {string[]}
 */
export const keysOf = ({ equipment }, pieces) => (pieces ? (equipment?.keys ?? []).flatMap((i) => pieces[i]?.name ?? []) : []);
