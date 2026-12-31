// @ts-check
/**
 * Where the Journal prints its own list of monster venoms (JJ p. 93). It is the
 * Rulebook's list in other columns, so its cells are read by that list's
 * readers (`books/rr/poison-grid.mjs`), which the equipment import adds.
 */
export const VENOM_GRID = Object.freeze({
  book: "jj",
  grid: "venoms",
  page: 95, // the PDF page, where `grid-press.mjs` centres its search
  rowTol: 3,
  bands: Object.freeze({
    name: { from: 90, to: 188 }, onset: { from: 188, to: 270 },
    save: { from: 280, to: 315 }, effect: { from: 315, to: 500 }, cost: { from: 530, to: 570 },
  }),
  fit: Object.freeze({ label: "letters", onset: "span", save: "digit", effect: "letters", cost: "price" }),
});
