// @ts-check
/** A printed alignment cell as the one alignment a creature's sheet holds, and the words that say more than it. */
import { ALIGNMENT_WORDS } from "./text-spans.mjs";
import { printKey } from "./printed-name.mjs";

/**
 * The alignment of a cell that is one alignment's word, else blank with the
 * cell as printed as its `note`: which of several is the creature's is stated
 * by its entry (`statCells`).
 * @param {unknown} cell the words, or a staged cell of `{text}` or `{key}`
 * @returns {{alignment: string, note: string}}
 */
export function alignmentOf(cell) {
  const staged = typeof cell === "string" ? { text: cell } : /** @type {{text?: string, key?: string}} */ (cell);
  const text = (staged.text ?? staged.key ?? "").trim();
  const alignment = /** @type {Map<string, string>} */ (ALIGNMENT_WORDS).get(printKey(text)) ?? "";
  return { alignment, note: alignment ? "" : text };
}
