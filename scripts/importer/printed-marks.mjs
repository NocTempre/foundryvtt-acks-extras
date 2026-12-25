// @ts-check
/** The character codes a book's symbol font prints its list marks under, read as the bullet they draw. */

const LIST_MARK = /[\u{80}-\u{9F}\u{F074}]/gu;
/** Tab, line feed and carriage return are text; every other control draws as an empty box. */
const CONTROL = /(?![\t\n\r])\p{Cc}/gu; // ratchet-ok: a class of character codes, no words

/**
 * Text with each list mark a bullet and each other control character a space, one for one, so a span over it still holds.
 * @param {string} text
 * @returns {string}
 */
export const plainMarks = (text) => text.replaceAll(LIST_MARK, "\u{2022}").replaceAll(CONTROL, " ");

/**
 * Whether any string inside a value holds a character `plainMarks` replaces.
 * @param {unknown} value
 * @returns {boolean}
 */
export function holdsMarks(value) {
  if (typeof value === "string") return plainMarks(value) !== value;
  return value !== null && typeof value === "object" && Object.values(value).some(holdsMarks);
}
