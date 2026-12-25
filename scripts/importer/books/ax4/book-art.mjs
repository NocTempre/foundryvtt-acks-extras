// @ts-check
/**
 * AX4's art extraction: its cover, which the players' side of the Judge's
 * screen shows while the adventure is played (`judge-screen/art.mjs`), and its
 * pictures of nobody and no place in particular, which a Judge picks from
 * there. Two books that print one picture give it one kind. A crop
 * names the region in page points, never the image, and stays above the
 * purchaser stamp at the page foot. Shapes in `book-art-binding.mjs`.
 */
/** @type {readonly object[]} */
export const BOOK_ART = Object.freeze([
  { n: 1001, page: 1, sheet: { pageW: 612.24, pageH: 825.12, stampLine: 810 }, crop: { x0: 0, y0: 0, x1: 612, y1: 810 }, uses: [{ side: "texture", kind: "cover-ax4" }] },
  { n: 1, page: 3, box: { x: -1.1, y: -1.1, w: 614.1, h: 502.2 }, size: { w: 1229, h: 1005 }, uses: [{ side: "texture", kind: "players-dragon" }] },
  { n: 2, page: 7, box: { x: 345.6, y: 548.2, w: 171.4, h: 171.4 }, size: { w: 343, h: 343 }, uses: [{ side: "texture", kind: "players-winged-sword" }] },
  { n: 3, page: 8, box: { x: 53.1, y: 485.1, w: 252.9, h: 252.9 }, size: { w: 506, h: 506 }, uses: [{ side: "texture", kind: "players-warrior-and-dragon" }] },
  { n: 4, page: 10, box: { x: 257.8, y: 391.7, w: 328.3, h: 328.3 }, size: { w: 657, h: 657 }, uses: [{ side: "texture", kind: "players-lizardman" }] },
  { n: 5, page: 17, box: { x: 0, y: 506.5, w: 613.1, h: 286.5 }, size: { w: 1227, h: 573 }, uses: [{ side: "texture", kind: "players-forest-fight" }] },
  { n: 6, page: 21, box: { x: 36, y: 506.9, w: 267.8, h: 267.8 }, size: { w: 536, h: 536 }, uses: [{ side: "texture", kind: "players-archer" }] },
]);
