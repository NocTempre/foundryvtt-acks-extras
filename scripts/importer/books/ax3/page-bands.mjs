// @ts-check
/**
 * AX3's page bands. The book mirrors two columns across the spread and ends a
 * broken line with a hyphen run of its own that starts past the default right
 * edge, which would cut the hyphen and leave the word in two. A full column runs
 * down to y769, past the default foot.
 */

/** Where the two columns start on an even and an odd page. */
const STARTS = Object.freeze({ even: 36, evenSecond: 306, odd: 54, oddSecond: 324 });

/** The page-band row the compiler reads (`tools/importer/compile-cookbook.mjs`, `AX_BOOK_BANDS`). */
export const axBands = Object.freeze({
  rightEdge: 30,
  footY: 772,
  columns: Object.freeze({ even: Object.freeze([STARTS.even, STARTS.evenSecond]), odd: Object.freeze([STARTS.odd, STARTS.oddSecond]) }),
});
