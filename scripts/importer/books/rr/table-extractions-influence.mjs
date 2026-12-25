/**
 * The Revised Rulebook's table extraction map for the `influence` and `morale`
 * documents that the shared extractions do not hold: the attempt ladder's time
 * column (RR p. 286), the Cost of Bribes grid (RR p. 287), the aging passage's
 * adjustments and figures (RR p. 19) and the words the
 * Hiring Offer, Hireling Loyalty and Hireling Obedience results are printed
 * with (RR p. 162, 166, 167). Anchors and columns only: an extraction holds the
 * grid's heading, its column positions and a label pattern per row, never a
 * figure. `scripts/influence/` (`constants.mjs`, `printed.mjs`) and the
 * henchmen throw card (`scripts/henchmen/rules/tables.mjs`) read the stored
 * rows. A file here never imports another book's folder or
 * `table-extractions.mjs`.
 */

/** The two printed fractions of each of the morale page's loss ladders (RR p. 307), a top and a bottom figure apiece. */
const LOSS_RUNGS = [["hpLost", "reature\\s*has\\s*lost"], ["groupLost", "roup\\s*has\\s*lost"]].flatMap(([ladder, words]) =>
  [1, 2].flatMap((occurrence) => [
    { key: `${ladder}${occurrence}Top`, findRe: words, occurrence, take: "int", span: 6 },
    { key: `${ladder}${occurrence}Of`, findRe: `${words}\\s*\\d+\\s*/`, occurrence, take: "int", span: 4 },
  ]),
);

/**
 * The Revised Rulebook's contribution for `influence` and `morale`, `{docId: {pages?, tables}}`.
 * `hiringOfferText`, `hirelingLoyaltyText` and `hirelingObedienceText` store
 * `{<result key>: text}`, each result's paragraph under its table, the keys
 * the influence modes' `bandKeys` name. The results open their paragraphs on
 * their own terms and run one into the next, so a passage ends where the next
 * opens and the last ends after its sentences; the loyalty page sets its table
 * between the two halves of a paragraph, which `exclude` keeps out of the flow,
 * and the hiring page sets its table above its paragraphs, in the column they
 * read from, where no anchor reaches it.
 * `moraleChecks` stores the shares the morale page counts by: when a group's and
 * a lone creature's roll is due, and the fraction of each loss rung.
 * `attemptTime` stores `{rows: [{count, unit, time}]}`, one row per printed
 * attempt in the book's order; `time` is the cell's bracketed second reading. `bribeCost` stores one
 * `{<tier>: period}` map per side, `proficient` and `nonProficient`, each tier
 * the pay period the page names under that bonus column, the same shape as
 * `wages.signingBonus`.
 */
export const influenceExtractions = {
  influence: {
    pages: "RR 286",
    tables: {
      attemptTime: {
        shape: "gridRows",
        printedPage: 286,
        locate: "Attempt to Influence",
        column: { xMin: 330, xMax: 575, yMin: 462, yMax: 525 },
        labelMaxX: 425,
        cellColumns: [
          {
            key: "time", x: 429, w: 150, row: true,
            split: { at: String.raw`(?<=^\d+)(?!\d)\s*|\s*\(|\)`, parts: [{ key: "count", pattern: "int" }, { key: "unit" }, { key: "time" }] },
          },
        ],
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
      // Attribute Adjustments by Age (RR 19), beside the shared `characterAging`
      // grid: a row per age category, each the progressive column's cell stored
      // raw as `{progressive: "<cell as printed>"}`. The Stage 2 transform
      // `transforms/age-adjustments.mjs` reads it into score deltas. The
      // cumulative column is the running sum of these rows and is derived in
      // `lib/aging.mjs`, never read.
      ageAdjustments: {
        shape: "gridRows",
        printedPage: 19,
        locate: "Attribute Adjustments by Age",
        column: { xMin: 60, xMax: 360, yMin: 650, yMax: 760 },
        labelMaxX: 150,
        minCells: 2,
        cellColumns: [{ key: "progressive", x: 160, w: 200, pattern: "raw", row: true }],
        rows: [
          { key: "youth", labelRe: "^youth$" },
          { key: "adult", labelRe: "^adult$" },
          { key: "middleAged", labelRe: "^middle\\s*aged$" },
          { key: "old", labelRe: "^old$" },
          { key: "ancient", labelRe: "^ancient$" },
        ],
      },
      // The aging passage's two figures (RR 19), stated in prose: `floor`, the
      // score no aging adjustment takes an attribute below whatever the class
      // asks, and `window`, the dice of the months an old-age Death save falls
      // due within.
      agingRule: {
        shape: "proseValues",
        printedPage: 19,
        locate: "Death From Old Age",
        column: { xMin: 320, xMax: 600 },
        values: [
          { key: "floor", findRe: "in\\s*no\\s*case\\s*lower\\s*than", take: "int", span: 8 },
          { key: "window", findRe: "months\\s*of\\s*reaching", before: true, take: "dice", span: 14 },
        ],
      },
      hiringOfferText: {
        shape: "proseValues",
        printedPage: 162,
        locate: "Reaction to Hiring Offer",
        column: { xMin: 300, xMax: 590 },
        values: [
          { key: "refuseSlander", find: "refuse and slander means", take: "passage", untilKey: "refuse" },
          { key: "refuse", find: "refuse simply means", take: "passage", untilKey: "tryAgain" },
          { key: "tryAgain", find: "if a try again result", take: "passage", untilKey: "accept" },
          { key: "accept", find: "accept means", take: "passage", untilKey: "acceptElan" },
          { key: "acceptElan", find: "accept with élan means", take: "passage", sentences: 1 },
        ],
      },
      hirelingLoyaltyText: {
        shape: "proseValues",
        printedPage: 166,
        locate: "Hireling Loyalty",
        column: { xMin: 20, xMax: 590 },
        yMax: 740,
        exclude: [{ xMin: 300, xMax: 600, yMin: 80, yMax: 175 }],
        values: [
          { key: "hostility", find: "hostility means", take: "passage", untilKey: "resignation" },
          { key: "resignation", find: "a result of resignation means", take: "passage", untilKey: "grudging" },
          { key: "grudging", find: "grudging loyalty means", take: "passage", untilKey: "loyal" },
          // The plain result's term is the end of its two neighbours' terms.
          { key: "loyal", findRe: "(?<!grudging )(?<!fanatic )loyalty means", take: "passage", untilKey: "fanatic" },
          { key: "fanatic", find: "fanatic loyalty means", take: "passage", sentences: 2 },
        ],
      },
    },
  },
  morale: {
    tables: {
      moraleChecks: {
        shape: "proseValues",
        printedPage: 307,
        locate: "Monster Morale Table",
        column: { xMin: 20, xMax: 590 },
        values: [
          { key: "groupDue", findRe: "end\\s*of\\s*each\\s*round\\s*for\\s*a\\s*group\\s*when", take: "fractionWord", span: 14 },
          { key: "creatureDue", findRe: "solitary\\s*creature\\s*when\\s*it\\s*loses", take: "fractionWord", span: 14 },
          ...LOSS_RUNGS,
          { key: "outnumber2", findRe: "outnumbers\\s*opponents\\s*by", take: "int", span: 8 },
        ],
      },
      hirelingObedienceText: {
        shape: "proseValues",
        printedPage: 167,
        locate: "Hireling o bedience",
        column: { xMin: 20, xMax: 590 },
        yMax: 740,
        values: [
          { key: "refuses", find: "refuses means", take: "passage", untilKey: "begrudging" },
          { key: "begrudging", find: "begrudging means", take: "passage", untilKey: "compliant" },
          { key: "compliant", find: "compliant means", take: "passage", sentences: 2 },
        ],
      },
    },
  },
};
