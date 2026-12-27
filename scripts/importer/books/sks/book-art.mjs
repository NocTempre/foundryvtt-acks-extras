// @ts-check
/**
 * The skirmish article's art extraction: its two drawings of how platoons stand,
 * shown where a formation is chosen (`formation/fight-boards.mjs`). Shapes in
 * `book-art-binding.mjs`.
 */

/** A letter page, whose last strip a purchaser's stamp would stand on. */
const SHEET = Object.freeze({ pageW: 612, pageH: 792, stampLine: 760 });
const DRAWN_ON = 5;

/** @type {readonly object[]} */
export const BOOK_ART = Object.freeze([
  { n: 1001, page: DRAWN_ON, sheet: SHEET, crop: { x0: 34.9, y0: 35.6, x1: 576.5, y1: 324.4 }, uses: [{ side: "texture", kind: "formation-foot" }] },
  { n: 1002, page: DRAWN_ON, sheet: SHEET, crop: { x0: 212.4, y0: 335.8, x1: 575.8, y1: 560.1 }, uses: [{ side: "texture", kind: "formation-mounted" }] },
]);
