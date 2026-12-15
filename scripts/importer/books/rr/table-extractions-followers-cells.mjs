/**
 * What each cell of the followers pages holds, stated by position: for every
 * class row of the Followers by Class grid (RR p. 334) its label, its stronghold,
 * Followers Gained and special rules cells, for every row of the two troop type
 * pages (RR pp. 336-337) the heading or the band it is, and for the companion
 * level sentence (RR p. 335) its bands. A span is `[from, to)` over the tokens
 * of the stored cell (`hoardTokenRuns`), so the entries ship no figure and no
 * word the book prints, only where each stands: the dice, multiplier, level and
 * noun of each clause, the stronghold's name and value, the span that holds the
 * loyalty clause, the edges of each band, and `cover` for the tokens a page
 * prints and nothing reads. `sameAs: "label"` says a clause's noun names the
 * row's own class, and a heading name's `row` is the ordinal of the class row it
 * names (References, never the words). `transforms/follower-cells.mjs` proves
 * and reads them; `books/rr/table-extractions-followers.mjs` copies each row's
 * entry into the stored row beside the cells it states, and the window's entry
 * into the stored window.
 */

/** One entry per class row of the grid, in page order: `{row, of, label, stronghold, gained, special}`. */
export const CLASS_SPANS = [
  { row: 1, of: 21, label: 1, stronghold: { name: [0, 1], value: [1, 2], cover: [[2, 3]] }, gained: { read: [{ dice: [1, 2], level: [2, 3], noun: [4, 5], sameAs: "label" }], cover: [[0, 1], [3, 4]] }, special: { cover: [[0, 14]] } },
  { row: 2, of: 21, label: 1, stronghold: { name: [0, 2], value: [2, 3], cover: [[3, 4]] }, gained: { read: [{ dice: [0, 1], times: [1, 2], level: [2, 3], noun: [5, 6] }, { dice: [8, 9], level: [9, 11], noun: [12, 13], sameAs: "label" }], cover: [[3, 5], [6, 8], [11, 12]] }, special: { cover: [[0, 4]] } },
  { row: 3, of: 21, label: 1, stronghold: { name: [0, 2], value: [2, 3], cover: [[3, 4]] }, gained: { read: [{ dice: [0, 1], times: [1, 2], level: [2, 3], noun: [5, 6] }, { dice: [8, 9], level: [9, 11], noun: [12, 13], sameAs: "label" }], cover: [[3, 5], [6, 8], [11, 12]] }, special: { cover: [[0, 1]] } },
  { row: 4, of: 21, label: 1, stronghold: { name: [0, 1], value: [1, 2], cover: [[2, 3]] }, gained: { read: [{ dice: [1, 2], times: [2, 3], level: [3, 4], noun: [5, 6] }, { dice: [8, 9], level: [9, 11], noun: [12, 13], sameAs: "label" }], cover: [[0, 1], [4, 5], [6, 8], [11, 12]] }, special: { loyalty: [7, 12], cover: [[0, 7], [12, 19]] } },
  { row: 5, of: 21, label: 1, stronghold: { name: [0, 2], value: [2, 3], cover: [[3, 4]] }, gained: { read: [{ dice: [1, 2], times: [2, 3], level: [3, 4], noun: [5, 6] }, { dice: [8, 9], level: [9, 11], noun: [12, 13], sameAs: "label" }], cover: [[0, 1], [4, 5], [6, 8], [11, 12]] }, special: { loyalty: [7, 12], cover: [[0, 7], [12, 19]] } },
  { row: 6, of: 21, label: 2, stronghold: { name: [0, 1], value: [1, 2], cover: [[2, 3]] }, gained: { read: [{ dice: [1, 2], times: [2, 3], level: [3, 4], noun: [6, 7] }, { dice: [9, 10], level: [10, 12], noun: [13, 14], sameAs: "label" }], cover: [[0, 1], [4, 6], [7, 9], [12, 13]] }, special: { cover: [[0, 21]] } },
  { row: 7, of: 21, label: 2, stronghold: { name: [0, 1], value: [1, 2], cover: [[2, 3]] }, gained: { read: [{ dice: [1, 2], times: [2, 3], level: [3, 4], noun: [6, 7] }], cover: [[0, 1], [4, 6]] }, special: { cover: [[0, 14]] } },
  { row: 8, of: 21, label: 2, stronghold: { name: [0, 1], value: [1, 2], cover: [[2, 3]] }, gained: { read: [{ dice: [1, 2], level: [2, 3], noun: [4, 5], sameAs: "label" }], cover: [[0, 1], [3, 4]] }, special: { cover: [[0, 7]] } },
  { row: 9, of: 21, label: 2, stronghold: { name: [0, 1], value: [1, 2], cover: [[2, 3]] }, gained: { read: [{ dice: [1, 2], times: [2, 3], level: [3, 4], noun: [6, 7] }], cover: [[0, 1], [4, 6]] }, special: { cover: [[0, 22]] } },
  { row: 10, of: 21, label: 1, stronghold: { name: [0, 2], value: [2, 3], cover: [[3, 4]] }, gained: { read: [{ dice: [0, 1], times: [1, 2], level: [2, 3], noun: [5, 6] }, { dice: [8, 9], level: [9, 11], noun: [12, 13], sameAs: "label" }], cover: [[3, 5], [6, 8], [11, 12]] }, special: { cover: [[0, 32]] } },
  { row: 11, of: 21, label: 1, stronghold: { name: [0, 1], value: [1, 2], cover: [[2, 3]] }, gained: { read: [{ dice: [0, 1], times: [1, 2], level: [2, 3], noun: [5, 6] }, { dice: [8, 9], level: [9, 11], noun: [12, 13], sameAs: "label" }], cover: [[3, 5], [6, 8], [11, 12]] }, special: { cover: [[0, 1]] } },
  { row: 12, of: 21, label: 1, stronghold: { name: [0, 1], value: [1, 2], cover: [[2, 3]] }, gained: { read: [{ dice: [0, 1], level: [1, 2], noun: [4, 5] }, { dice: [7, 8], level: [8, 10], noun: [11, 12], sameAs: "label" }], cover: [[2, 4], [5, 7], [10, 11]] }, special: { cover: [[0, 7]] } },
  { row: 13, of: 21, label: 2, stronghold: { name: [0, 1], value: [1, 2], cover: [[2, 3]] }, gained: { read: [{ dice: [0, 1], level: [1, 2], noun: [4, 5] }, { dice: [7, 8], level: [8, 10], noun: [11, 12], sameAs: "label" }], cover: [[2, 4], [5, 7], [10, 11]] }, special: { cover: [[0, 14]] } },
  { row: 14, of: 21, label: 1, stronghold: { name: [0, 1], value: [1, 2], cover: [[2, 3]] }, gained: { read: [{ dice: [0, 1], times: [1, 2], level: [2, 3], noun: [5, 6] }, { dice: [8, 9], level: [9, 11], noun: [12, 13], sameAs: "label" }], cover: [[3, 5], [6, 8], [11, 12]] }, special: { cover: [[0, 1]] } },
  { row: 15, of: 21, label: 1, stronghold: { name: [0, 1], value: [1, 2], cover: [[2, 3]] }, gained: { read: [{ dice: [1, 2], times: [2, 3], level: [3, 4], noun: [5, 6] }, { dice: [7, 8], times: [8, 9], level: [9, 10], noun: [11, 12], sameAs: "label" }], cover: [[0, 1], [4, 5], [6, 7], [10, 11]] }, special: { cover: [[0, 23]] } },
  { row: 16, of: 21, label: 1, stronghold: { name: [0, 2], value: [2, 3], cover: [[3, 4]] }, gained: { read: [{ dice: [1, 2], times: [2, 3], level: [3, 4], noun: [5, 6] }, { dice: [8, 9], level: [9, 11], noun: [12, 13], sameAs: "label" }], cover: [[0, 1], [4, 5], [6, 8], [11, 12]] }, special: { loyalty: [7, 12], cover: [[0, 7], [12, 19]] } },
  { row: 17, of: 21, label: 1, stronghold: { name: [0, 1], value: [1, 2], cover: [[2, 3]] }, gained: { read: [{ dice: [1, 2], level: [2, 3], noun: [4, 5], sameAs: "label" }], cover: [[0, 1], [3, 4]] }, special: { cover: [[0, 14]] } },
  { row: 18, of: 21, label: 1, stronghold: { name: [0, 1], value: [1, 2], cover: [[2, 3]] }, gained: { read: [{ dice: [1, 2], level: [2, 3], noun: [4, 5], sameAs: "label" }], cover: [[0, 1], [3, 4]] }, special: { cover: [[0, 26]] } },
  { row: 19, of: 21, label: 1, stronghold: { name: [0, 1], value: [1, 2], cover: [[2, 3]] }, gained: { read: [{ dice: [0, 1], level: [1, 2], noun: [4, 5] }, { dice: [7, 8], level: [8, 10], noun: [11, 12], sameAs: "label" }], cover: [[2, 4], [5, 7], [10, 11]] }, special: { cover: [[0, 7]] } },
  { row: 20, of: 21, label: 1, stronghold: { name: [0, 1], value: [1, 2], cover: [[2, 3]] }, gained: { read: [{ dice: [0, 1], level: [1, 2], noun: [4, 5] }, { dice: [7, 8], level: [8, 10], noun: [11, 12], sameAs: "label" }], cover: [[2, 4], [5, 7], [10, 11]] }, special: { cover: [[0, 7]] } },
  { row: 21, of: 21, label: 2, stronghold: { name: [0, 2], value: [2, 3], cover: [[3, 4]] }, gained: { read: [{ dice: [0, 1], times: [1, 2], level: [2, 3], noun: [5, 6] }, { dice: [8, 9], level: [9, 11], noun: [12, 13], sameAs: "label" }], cover: [[3, 5], [6, 8], [11, 12]] }, special: { cover: [[0, 8]] } },
];

/** One entry per row of each troop page, in page order: `{row, of, heading}` or `{row, of, band}`. */
export const TROOP_SPANS = {
  troopTypesA: [
    { row: 1, of: 50, heading: { group: 1, names: [{ at: [0, 1], row: 2 }], cover: [[1, 2]] } },
    { row: 2, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 3, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 4, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 5, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 6, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 7, of: 50, heading: { group: 2, names: [{ at: [0, 1], row: 2 }], cover: [[1, 3]] } },
    { row: 8, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 9, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 10, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 11, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 12, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 13, of: 50, heading: { group: 3, names: [{ at: [0, 1], row: 2 }], cover: [[1, 2]] } },
    { row: 14, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 15, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 16, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 17, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 18, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 19, of: 50, heading: { group: 4, names: [{ at: [0, 1], row: 3 }, { at: [1, 2], row: 4 }], cover: [] } },
    { row: 20, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 21, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 22, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 23, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 24, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 25, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 26, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 27, of: 50, heading: { group: 5, names: [{ at: [0, 1], row: 5 }, { at: [1, 2], row: 11 }, { at: [2, 3], row: 14 }], cover: [] } },
    { row: 28, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 29, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 30, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 31, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 32, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 33, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 34, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 35, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 36, of: 50, heading: { group: 6, names: [{ at: [0, 2], row: 6 }, { at: [2, 4], row: 7 }], cover: [] } },
    { row: 37, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 38, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 39, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 40, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 41, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 42, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 43, of: 50, heading: { group: 7, names: [{ at: [0, 2], row: 9 }], cover: [] } },
    { row: 44, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 45, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 46, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 47, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 48, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 49, of: 50, band: { min: [0, 1], max: [1, 2] } },
    { row: 50, of: 50, band: { min: [0, 1], max: [1, 2] } },
  ],
  troopTypesB: [
    { row: 1, of: 18, heading: { group: 8, names: [{ at: [0, 1], row: 10 }, { at: [1, 2], row: 16 }], cover: [] } },
    { row: 2, of: 18, band: { min: [0, 1], max: [1, 2] } },
    { row: 3, of: 18, band: { min: [0, 1], max: [1, 2] } },
    { row: 4, of: 18, band: { min: [0, 1], max: [1, 2] } },
    { row: 5, of: 18, band: { min: [0, 1], max: [1, 2] } },
    { row: 6, of: 18, band: { min: [0, 1], max: [1, 2] } },
    { row: 7, of: 18, band: { min: [0, 1], max: [1, 2] } },
    { row: 8, of: 18, band: { min: [0, 1], max: [1, 2] } },
    { row: 9, of: 18, band: { min: [0, 1], max: [1, 2] } },
    { row: 10, of: 18, heading: { group: 9, names: [{ at: [0, 2], row: 21 }], cover: [] } },
    { row: 11, of: 18, band: { min: [0, 1], max: [1, 2] } },
    { row: 12, of: 18, band: { min: [0, 1], max: [1, 2] } },
    { row: 13, of: 18, band: { min: [0, 1], max: [1, 2] } },
    { row: 14, of: 18, band: { min: [0, 1], max: [1, 2] } },
    { row: 15, of: 18, band: { min: [0, 1], max: [1, 2] } },
    { row: 16, of: 18, band: { min: [0, 1], max: [1, 2] } },
    { row: 17, of: 18, band: { min: [0, 1], max: [1, 2] } },
    { row: 18, of: 18, band: { min: [0, 1], max: [1, 2] } },
  ],
};

/** The companion level sentence's bands and the tokens beside them: `{bands, cover}`. */
export const COMPANION_SPANS = { bands: [{ min: [6, 7], max: [7, 8], level: [8, 9] }, { min: [11, 12], max: [12, 13], level: [13, 14] }, { min: [16, 17], level: [17, 18] }], cover: [[0, 6], [9, 11], [14, 16], [18, 27]] };
