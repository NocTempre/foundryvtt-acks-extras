/**
 * The Revised Rulebook's table recipes for the `influence` document that the
 * shared recipes do not hold: the attempt ladder's time column (RR p. 286) and
 * the Cost of Bribes grid (RR p. 287). Anchors and columns only: a recipe holds
 * the grid's heading, its column positions and a label pattern per row, never a
 * figure. `scripts/influence/constants.mjs` and `scripts/influence/printed.mjs`
 * read the stored rows. A file here never imports another book's folder or
 * `table-recipes.mjs`.
 */

/**
 * The Revised Rulebook's contribution for `influence`, `{docId: {pages, tables}}`.
 * `attemptTime` stores `{rows: [{time}]}`, one row per printed attempt in the
 * book's order; the time is the cell's own words. `bribeCost` stores one
 * `{<tier>: period}` map per side, `proficient` and `nonProficient`, each tier
 * the pay period the page names under that bonus column, the same shape as
 * `wages.signingBonus`.
 */
export const influenceRecipes = {
  influence: {
    pages: "RR 286",
    tables: {
      attemptTime: {
        shape: "gridRows",
        printedPage: 286,
        locate: "Attempt to Influence",
        column: { xMin: 330, xMax: 575, yMin: 462, yMax: 525 },
        labelMaxX: 425,
        cellColumns: [{ key: "time", x: 429, w: 150, row: true, pattern: "raw" }],
        rows: [
          { key: "attempt1", labelRe: "^1" },
          { key: "attempt2", labelRe: "^2" },
          { key: "attempt3", labelRe: "^3" },
          { key: "attempt4", labelRe: "^4" },
          { key: "attempt5", labelRe: "^5" },
        ],
        emit: { container: "rows" },
      },
      // Offering Bribes (RR 287): the pay period each bonus column names, one
      // row for a briber with the proficiency and one without.
      bribeCost: {
        shape: "gridRows",
        printedPage: 287,
        locate: "Cost of Bribes",
        column: { xMin: 70, xMax: 330, yMin: 425, yMax: 450 },
        labelMaxX: 130,
        cellColumns: [
          { key: "1", x: 140, w: 55, row: true, pattern: "wagePeriod" },
          { key: "2", x: 198, w: 55, row: true, pattern: "wagePeriod" },
          { key: "3", x: 256, w: 55, row: true, pattern: "wagePeriod" },
        ],
        rows: [
          { key: "proficient", labelRe: "^proficient" },
          { key: "nonProficient", labelRe: "^non" },
        ],
      },
    },
  },
};
