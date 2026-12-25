// @ts-check
/**
 * AX6's art extraction: its cover, which the players' side of the Judge's
 * screen shows while the adventure is played (`judge-screen/art.mjs`), and the
 * pictures of no one place or person, which the Judge may choose there. A crop
 * names the region in page points, never the image, and stays above the
 * purchaser stamp at the page foot. Shapes in `book-art-binding.mjs`.
 */
const SHEET = Object.freeze({ pageW: 612, pageH: 792, stampLine: 780 });

/** The pictures of no one place or person, by page. */
const GENERAL = [
  { page: 3, crop: { x0: 0, y0: 49.3, x1: 611, y1: 501.3 } },
  { page: 13, crop: { x0: 34.1, y0: 65.6, x1: 287.3, y1: 355.6 } },
  { page: 22, crop: { x0: 317.4, y0: 49.2, x1: 611, y1: 698.1 } },
  { page: 32, crop: { x0: 318.3, y0: 82.4, x1: 611, y1: 691.5 } },
  { page: 45, crop: { x0: 0.3, y0: 49.5, x1: 611, y1: 360.8 } },
  { page: 46, crop: { x0: 316, y0: 66.7, x1: 611, y1: 719.6 } },
];

/** @type {readonly object[]} */
export const BOOK_ART = Object.freeze([
  { n: 1001, page: 1, sheet: { pageW: 604.27, pageH: 808.41, stampLine: 796 }, crop: { x0: 0, y0: 0, x1: 604, y1: 796 }, uses: [{ side: "texture", kind: "cover-ax6" }] },
  ...GENERAL.map((picture, i) => ({ n: i + 1, sheet: SHEET, ...picture, uses: [{ side: "texture", kind: `general-ax6-${i + 1}` }] })),
]);
