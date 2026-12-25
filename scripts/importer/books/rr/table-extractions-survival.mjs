/**
 * The Revised Rulebook's table extraction for the `survival` document that the
 * shared extractions do not hold: what a day dedicated to rest recovers (RR p. 301)
 * and what a day's ration weighs (RR p. 276).
 * Anchors only: the figure is read from the Judge's own copy at import
 * (docs/importer/PIPELINE.md), and `survival-binding.mjs` reads the die out of
 * the window. A file here never imports another book's folder or
 * `table-extractions.mjs`.
 */

/** The Revised Rulebook's contribution for `survival`, `{docId: {pages, tables}}`. */
export const survivalExtractions = {
  survival: {
    pages: "RR 276, 301",
    tables: {
      // A day's natural healing (RR ch. 6, Healing): the sentence that states
      // what a day dedicated to rest recovers, taken whole for survival-binding
      // to read the die out of.
      healingProse: {
        shape: "proseValues",
        printedPage: 301,
        locate: "reasonably sanitary",
        locateBare: true,
        values: [
          { key: "restDay", find: "full day dedicated to rest", take: "window", span: 120 },
        ],
      },
      // The weight of a day's food and water, each a share of a stone, and the gallons of it, for `transforms/ration.mjs`.
      rationProse: {
        shape: "proseValues",
        printedPage: 276,
        locate: "consume a daily ration",
        locateBare: true,
        column: { xMin: 40, xMax: 325 },
        values: [
          { key: "foodTop", findRe: "of\\s*food\\s*\\(", take: "int", span: 4 },
          { key: "foodUnder", findRe: "of\\s*food\\s*\\(\\s*\\d+\\s*/", take: "int", span: 4 },
          { key: "waterGallons", findRe: "(\\d+)\\s*gallons?\\s*\\(", group: 1, take: "int" },
          { key: "waterTop", findRe: "gallons?\\s*\\(", take: "int", span: 4 },
          { key: "waterUnder", findRe: "gallons?\\s*\\(\\s*\\d+\\s*/", take: "int", span: 4 },
        ],
      },
    },
  },
};
