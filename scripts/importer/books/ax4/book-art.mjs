// @ts-check
/**
 * AX4's art extraction: its cover, which the players' side of the Judge's
 * screen shows while the adventure is played (`judge-screen/art.mjs`). A crop
 * names the region in page points, never the image, and stays above the
 * purchaser stamp at the page foot. Shapes in `book-art-binding.mjs`.
 */
/** @type {readonly object[]} */
export const BOOK_ART = Object.freeze([
  { n: 1001, page: 1, sheet: { pageW: 612.24, pageH: 825.12, stampLine: 810 }, crop: { x0: 0, y0: 0, x1: 612, y1: 810 }, uses: [{ side: "texture", kind: "cover-ax4" }] },
]);
