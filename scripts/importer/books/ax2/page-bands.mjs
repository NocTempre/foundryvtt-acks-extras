/**
 * The AX2 module's AX page bands, read by the compiler through the seam
 * (`bandsOf`). Page geometry measured on the keyed-area chapters' printing, in
 * points, never a value off a page.
 *
 * Only the foot and the right edge differ from the defaults. The book sets
 * body type down to the page's last line and its folio is already dropped by the
 * page reader's footer profile, so `footY` sits below the last body line and
 * no body line is read as a folio. Its right-hand column runs a few points past
 * the default right edge, where a line's hyphen or last punctuation mark
 * stands, so `rightEdge` is the margin that keeps them.
 *
 * The bands apply to every page of the book the compiler reads.
 */
export const axBands = Object.freeze({ footY: 780, rightEdge: 22 });
