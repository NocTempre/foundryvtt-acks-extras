// @ts-check
/**
 * AX1's art extraction: its cover, which the players' side of the Judge's
 * screen shows while the adventure is played (`judge-screen/art.mjs`). A crop
 * names the region in page points, never the image, and stays above the
 * purchaser stamp at the page foot. Shapes in `book-art-binding.mjs`.
 */
/** @type {readonly object[]} */
export const BOOK_ART = Object.freeze([
  { n: 1001, page: 1, sheet: { pageW: 607.7, pageH: 801.9, stampLine: 790 }, crop: { x0: 0, y0: 0, x1: 607, y1: 790 }, uses: [{ side: "texture", kind: "cover-ax1" }] },
]);
