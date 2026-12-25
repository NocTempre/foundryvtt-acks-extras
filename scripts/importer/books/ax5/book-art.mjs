// @ts-check
/**
 * AX5's art extraction: its cover, which the players' side of the Judge's
 * screen shows while the adventure is played (`judge-screen/art.mjs`), and its
 * pictures of nobody and no place in particular, which a Judge picks from
 * there. Two books that print one picture give it one kind. A crop
 * names the region in page points, never the image, and stays above the
 * purchaser stamp at the page foot. Shapes in `book-art-binding.mjs`.
 */
/** @type {readonly object[]} */
export const BOOK_ART = Object.freeze([
  { n: 1001, page: 1, sheet: { pageW: 612.24, pageH: 825.12, stampLine: 810 }, crop: { x0: 0, y0: 0, x1: 612, y1: 810 }, uses: [{ side: "texture", kind: "cover-ax5" }] },
  { n: 1, page: 3, box: { x: -1.1, y: -1.1, w: 614.2, h: 794.2 }, size: { w: 1229, h: 1589 }, uses: [{ side: "texture", kind: "players-cliff-climbers" }] },
  { n: 1003, page: 17, crop: { x0: 75, y0: 510, x1: 302, y1: 776 }, uses: [{ side: "texture", kind: "players-red-reptile" }] },
  { n: 3, page: 20, box: { x: 51.8, y: 432, w: 249.1, h: 329 }, size: { w: 499, h: 658 }, uses: [{ side: "texture", kind: "players-skeleton" }] },
  { n: 1005, page: 22, crop: { x0: 274, y0: 404, x1: 612, y1: 686 }, uses: [{ side: "texture", kind: "players-spider" }] },
  { n: 5, page: 27, box: { x: -1.1, y: -1, w: 614.2, h: 406 }, size: { w: 1229, h: 813 }, uses: [{ side: "texture", kind: "players-brute" }] },
  { n: 6, page: 28, box: { x: 282.9, y: 37.9, w: 330.1, h: 716.8 }, size: { w: 661, h: 1434 }, uses: [{ side: "texture", kind: "players-faceless-creature" }] },
  { n: 7, page: 29, box: { x: 54.8, y: 415.4, w: 213, h: 331.3 }, size: { w: 426, h: 663 }, uses: [{ side: "texture", kind: "players-chain-warrior" }] },
]);
