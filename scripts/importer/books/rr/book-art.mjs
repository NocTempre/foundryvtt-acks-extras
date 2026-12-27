// @ts-check
/**
 * The Revised Rulebook's art extraction: a camp, a market and a fire, the scenes
 * of the windows about resting, trading and a house that burns, and one picture of each people the class
 * builder reads, for its Race sheet (`lib/scene-art.mjs`). A people whose name
 * the module does not ship goes by its neutral key. Shapes in
 * `book-art-binding.mjs`; `n` is the picture's place in this file's order.
 */
/** @type {readonly object[]} */
export const BOOK_ART = Object.freeze([
  { n: 1, page: 82, box: { x: 301, y: 70.9, w: 238.9, h: 411 }, size: { w: 500, h: 853 }, uses: [{ side: "texture", kind: "race-dwarf" }] },
  { n: 2, page: 88, box: { x: 300.7, y: 71.3, w: 239.3, h: 424.7 }, size: { w: 495, h: 886 }, uses: [{ side: "texture", kind: "race-elf" }] },
  { n: 3, page: 94, box: { x: 300.9, y: 70.9, w: 239.7, h: 464.7 }, size: { w: 501, h: 965 }, uses: [{ side: "texture", kind: "race-people1" }] },
  { n: 4, page: 98, box: { x: 300.2, y: 71, w: 240.2, h: 415.5 }, size: { w: 502, h: 863 }, uses: [{ side: "texture", kind: "race-people2" }] },
  { n: 5, page: 127, box: { x: 71, y: 70.1, w: 496.5, h: 668.1 }, size: { w: 1034, h: 1390 }, uses: [{ side: "texture", kind: "scene-market" }] },
  { n: 6, page: 281, box: { x: 71, y: 71.1, w: 496.8, h: 252.3 }, size: { w: 1034, h: 523 }, uses: [{ side: "texture", kind: "scene-camp" }] },
  { n: 7, page: 351, crop: { x0: 327.8, y0: 465.3, x1: 567.4, y1: 634.3 }, uses: [{ side: "texture", kind: "scene-fire" }] },
]);
