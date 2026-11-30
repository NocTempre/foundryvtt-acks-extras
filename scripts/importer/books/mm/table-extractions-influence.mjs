/**
 * The Monstrous Manual's table extraction for the words each Irrefusable Offer
 * result is printed with (MM 351), read by the influence roller's chat card and
 * the henchmen throw card (`scripts/influence/printed.mjs`,
 * `scripts/henchmen/rules/tables.mjs`). Anchors and geometry only: the words
 * are read from the Judge's own copy at import. A file here never imports
 * another book's folder or `table-extractions.mjs`.
 */

/**
 * The Monstrous Manual's contribution for `influence`, `{docId: {tables}}`.
 * `irrefusableOfferText` stores `{betrayal, escape, hesitate, accept,
 * acceptElan}`, each result's paragraph under the table, the keys the
 * influence mode's `bandKeys` name. The results open their paragraphs on their
 * own terms and run one into the next, so each passage ends where the next
 * opens and the last ends after its sentence.
 */
export const influenceExtractions = {
  influence: {
    tables: {
      irrefusableOfferText: {
        shape: "proseValues",
        printedPage: 351,
        locate: "opposite alignments",
        column: { xMin: 300, xMax: 590 },
        values: [
          { key: "betrayal", find: "betray means", take: "passage", untilKey: "escape" },
          { key: "escape", find: "escape means", take: "passage", untilKey: "hesitate" },
          { key: "hesitate", find: "hesitate means", take: "passage", untilKey: "accept" },
          { key: "accept", find: "accept means", take: "passage", untilKey: "acceptElan" },
          { key: "acceptElan", find: "accept with élan means", take: "passage", sentences: 1 },
        ],
      },
    },
  },
};
