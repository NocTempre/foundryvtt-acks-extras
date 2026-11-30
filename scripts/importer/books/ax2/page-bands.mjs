/**
 * The AX2 module's AX page bands, read by the compiler through the seam
 * (`bandsOf`). Page geometry measured on the keyed-area chapters' printing, in
 * points, never a value off a page.
 *
 * Only the foot, the right edge and the paragraph gap differ from the defaults. The book sets
 * body type down to the page's last line and its folio is already dropped by the
 * page reader's footer profile, so `footY` sits below the last body line and
 * no body line is read as a folio. Its right-hand column runs a few points past
 * the default right edge, where a line's hyphen or last punctuation mark
 * stands, so `rightEdge` is the margin that keeps them.
 *
 * Body lines stand 12, 13.5 or 14 points apart and a paragraph opens at 1.5
 * times that pitch (18, and 20 to 21), where the default of 1.6 times the
 * flow's median gap reads 19 or 22 and opens none at 18. Over pp. 7-153 no
 * line stands more than 14 from the one above but a few stray runs (14.5 to
 * 16.6), and no paragraph opens under 18, so `paraGap` is 17.
 *
 * The bands apply to every page of the book the compiler reads.
 */
export const axBands = Object.freeze({ footY: 780, rightEdge: 22, paraGap: 17 });
