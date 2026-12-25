// @ts-check
/**
 * AX3's art extraction: its cover, which the players' side of the Judge's
 * screen shows while the adventure is played (`judge-screen/art.mjs`), and its
 * pictures of nobody and no place in particular, which a Judge picks from
 * there, and a set of gear, the picture of a kit (`importing/kit-bundles.mjs`). Two books that print one picture give it one kind. A crop
 * names the region in page points, never the image, and stays above the
 * purchaser stamp at the page foot. Shapes in `book-art-binding.mjs`.
 */
/** @type {readonly object[]} */
export const BOOK_ART = Object.freeze([
  { n: 1001, page: 1, sheet: { pageW: 612.24, pageH: 825.12, stampLine: 810 }, crop: { x0: 0, y0: 0, x1: 612, y1: 810 }, uses: [{ side: "texture", kind: "cover-ax3" }] },
  { n: 1, page: 13, box: { x: -1, y: -1.1, w: 313.5, h: 794.1 }, size: { w: 627, h: 1589 }, uses: [{ side: "texture", kind: "players-hooded-figure" }] },
  { n: 2, page: 45, box: { x: 51.8, y: 192.6, w: 522, h: 540.8 }, size: { w: 1044, h: 1082 }, uses: [{ side: "texture", kind: "players-sewer-creatures" }] },
  { n: 3, page: 105, box: { x: 324, y: 70.9, w: 253.1, h: 160.6 }, size: { w: 507, h: 322 }, uses: [{ side: "texture", kind: "players-ribboned-orb" }] },
  { n: 4, page: 161, box: { x: -1.1, y: -1.1, w: 312.7, h: 794.2 }, size: { w: 626, h: 1589 }, uses: [{ side: "texture", kind: "players-lantern-bearer" }] },
  { n: 5, page: 194, box: { x: 54, y: 292.7, w: 522, h: 446.3 }, size: { w: 1044, h: 893 }, uses: [{ side: "texture", kind: "players-red-banner" }] },
  { n: 6, page: 203, box: { x: 15.8, y: 396.4, w: 300.6, h: 324 }, size: { w: 602, h: 649 }, uses: [{ side: "texture", kind: "players-winged-sword" }] },
  { n: 7, page: 70, box: { x: -1, y: -1.1, w: 613, h: 624.7 }, size: { w: 1227, h: 1250 }, uses: [{ side: "texture", kind: "players-dark-street" }] },
  { n: 8, page: 162, box: { x: -1.1, y: -1.1, w: 614.2, h: 624.6 }, size: { w: 1229, h: 1250 }, uses: [{ side: "texture", kind: "players-seated-woman" }] },
  { n: 9, page: 179, box: { x: -1, y: -1.1, w: 614.1, h: 624.6 }, size: { w: 1229, h: 1250 }, uses: [{ side: "texture", kind: "players-banquet" }] },
  { n: 10, page: 96, box: { x: 300.4, y: 77, w: 294.8, h: 636.9 }, size: { w: 590, h: 1274 }, uses: [{ side: "texture", kind: "players-faceless-creature" }] },
  { n: 11, page: 28, box: { x: 38.9, y: 388.4, w: 523.1, h: 350.7 }, size: { w: 1047, h: 702 }, uses: [{ side: "texture", kind: "players-forest-fight" }] },
  { n: 12, page: 115, box: { x: 54, y: 447.8, w: 304.2, h: 304.2 }, size: { w: 609, h: 609 }, uses: [{ side: "texture", kind: "players-archer" }] },
  { n: 13, page: 98, box: { x: 36.2, y: 368.6, w: 254.4, h: 369.4 }, size: { w: 509, h: 739 }, uses: [{ side: "texture", kind: "players-candle-bearer" }] },
  { n: 14, page: 9, box: { x: 306, y: 502.2, w: 252, h: 236.9 }, size: { w: 504, h: 474 }, uses: [{ side: "texture", kind: "gear-kit" }] },
]);
