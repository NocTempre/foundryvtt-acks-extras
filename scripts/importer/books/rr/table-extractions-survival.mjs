/**
 * The Revised Rulebook's table extraction for the `survival` document that the
 * shared extractions do not hold: what a day dedicated to rest recovers (RR p. 301).
 * Anchors only: the figure is read from the Judge's own copy at import
 * (docs/importer/PIPELINE.md), and `survival-binding.mjs` reads the die out of
 * the window. A file here never imports another book's folder or
 * `table-extractions.mjs`.
 */

/** The Revised Rulebook's contribution for `survival`, `{docId: {pages, tables}}`. */
export const survivalExtractions = {
  survival: {
    pages: "RR 301",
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
    },
  },
};
