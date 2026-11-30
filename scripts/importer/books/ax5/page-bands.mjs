/**
 * AX5's AX page bands, read by the compiler through the seam (`bandsOf`).
 *
 * The book sets two columns that start at x50 and x320 on even pages and x40
 * and x300 on odd ones, and a page that sets art or a table into a column
 * would otherwise be read as one or three, so the grid is declared. A line's
 * break hyphen hangs in the gutter at the column's right edge, x305 and x287 on
 * the left column and x572 and x554 on the right; `rightEdge` lets the right
 * column's box reach it so the hyphen is claimed with its line. Nothing hangs
 * left of a column's start, so `hang` is short: at the default reach the right
 * column's box would begin left of the odd pages' x287 hyphen and a second
 * entry reading that column would claim it too.
 */
export const axBands = Object.freeze({
  rightEdge: 34,
  hang: 6,
  columns: Object.freeze({ even: Object.freeze([50, 320]), odd: Object.freeze([40, 300]) }),
});
