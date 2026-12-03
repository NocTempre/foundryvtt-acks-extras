/**
 * Stage 2 transform: a person a book prints in full, whose equipment list a row
 * states by position, to the pieces the sheet import writes into its gear list.
 * It reads the executed statline and the entry's `equipment` only
 * (`text-spans.mjs`): it opens no book and matches no word.
 *
 * `equipment` is `{hash, spans}`, one span per printed piece in printed order
 * over the line's whole printed text. A span leaves out the clause that sets a
 * condition before a list and the word that joins its last piece, so neither is
 * kept as an item, and a list the line's reader cut at a semicolon is read whole.
 * A row that states none gives null and the line's own reading stands; a row
 * whose line is not the compiled printing gives null and a console warning
 * naming the entry.
 */
import { MODULE_ID } from "../constants.mjs";
import { readEquipment } from "../text-spans.mjs";

/**
 * The equipment pieces of one person from its line.
 * @param {object} c
 * @param {object} c.entry the person's cookbook entry (`equipment`)
 * @param {object} c.sl the executed statline
 * @param {string} [c.id] the entry's cookbook id, for a warning
 * @returns {string[]|null} the pieces in printed order; null where the entry states none or the line is not the
 *   printing it was compiled against, which the line's own reading answers
 */
export function equipmentOf({ entry, sl, id = "" }) {
  if (!entry?.equipment) return null;
  const pieces = readEquipment(entry.equipment, sl);
  if (pieces) return pieces;
  console.warn(`${MODULE_ID} | ${id}: the equipment is not stated for this printing of the line, read from its words`);
  return null;
}
