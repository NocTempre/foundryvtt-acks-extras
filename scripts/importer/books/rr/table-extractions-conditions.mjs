/**
 * The Revised Rulebook's table extraction map for the `conditions` document that the
 * shared extractions do not hold: the failure throw a spell cast under Disfavored
 * (RR p. 508) or Forgetful (RR p. 510) makes. Each is one prose table of two
 * figures, the die the caster rolls and then the top of the band of low results
 * on which the spell fails, anchored on the words that lead into each. Anchors
 * only: both figures are read from the Judge's own copy at import
 * (docs/importer/PIPELINE.md), and `conditions-binding.mjs` assembles them into
 * the `failDie` and `failEdge` slots. A file here never imports another book's
 * folder or `table-extractions.mjs`.
 */

/** The Revised Rulebook's contribution for `conditions`, `{docId: {tables}}`. */
export const conditionsExtractions = {
  conditions: {
    tables: {
      disfavoredProse: {
        shape: "proseValues",
        printedPage: 508,
        locate: "Disfavored",
        column: { xMin: 300, xMax: 592 },
        values: [
          { key: "disfavoredFailDie", find: "must roll", take: "window", span: 8 },
          { key: "disfavoredFailEdge", find: "the spell fails", before: true, take: "window", span: 14 },
        ],
      },
      forgetfulProse: {
        shape: "proseValues",
        printedPage: 510,
        locate: "Forgetful",
        column: { xMin: 300, xMax: 592 },
        values: [
          { key: "forgetfulFailDie", find: "must roll", take: "window", span: 8 },
          { key: "forgetfulFailEdge", find: "the spell fails", before: true, take: "window", span: 14 },
        ],
      },
    },
  },
};
