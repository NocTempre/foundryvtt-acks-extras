// @ts-check
/**
 * The Judges Screen Inserts' art extraction: the diagrams of the pages, which the
 * drawer shows in their tables' place, and the cover, which the players see when
 * no adventure's own is there (`judge-screen/art.mjs`). Shapes in
 * `book-art-binding.mjs`.
 */
import { BLOCKS, PAGE_SIZE, pageOf } from "../../../judge-screen/blocks.mjs";

/** The last point of a page a crop reaches: above the trim's last strip, where a purchaser stamp would stand. */
const FOOT = 604;
const SHEET = Object.freeze({ pageW: PAGE_SIZE.width, pageH: PAGE_SIZE.height, stampLine: FOOT });

/** The first ordinal of a crop. */
const FIRST = 1001;

/** @type {readonly object[]} */
export const BOOK_ART = Object.freeze([
  { n: FIRST, page: 1, sheet: SHEET, crop: { x0: 0, y0: 0, x1: PAGE_SIZE.width, y1: FOOT }, uses: [{ side: "texture", kind: "cover-jsi" }] },
  ...BLOCKS.filter(({ art }) => art === true).map((block, i) => {
    const [x0 = 0, y0 = 0, width = 0, height = 0] = block.box;
    return { n: FIRST + 1 + i, page: pageOf(block), sheet: SHEET, crop: { x0, y0, x1: x0 + width, y1: y0 + height }, uses: [{ side: "texture", kind: `diagram-${block.id}` }] };
  }),
]);
