/**
 * The Revised Rulebook's table extraction map for the `disguise` document: the
 * four figures the Disguise proficiency prints beside the making of a
 * disguise and the throw to see through one (RR p. 109).
 *
 * `disguiseProse` is one prose table of four values, each anchored on the words
 * that sit beside it: the bonus for a made-up persona, the penalty for each
 * way the wearer differs from the one imitated, the target of an observer's
 * throw to see through a disguise, and the penalty that throw takes for each
 * further rank. Anchors only: the figures are read from the Judge's own copy at
 * import (docs/importer/PIPELINE.md), and `scripts/lib/disguise-rule.mjs` reads
 * the stored cells. The Make throw's own target and per-rank step are not here:
 * they are the Disguise ability's roll (`register/rr/p107-p123.json`). A file
 * here never imports another book's folder or `table-extractions.mjs`.
 */

/**
 * The Revised Rulebook's contribution for `disguise`, `{docId: {pages, tables}}`:
 * `disguiseProse`, whose keys are `personaBonus` and `differencePenalty` (signed
 * figures the making of a disguise carries), `seeTarget` (the observer's target,
 * a whole number) and `seePerRank` (the signed step the observer's throw takes for
 * each further rank of the wearer).
 */
export const disguiseExtractions = {
  disguise: {
    pages: "RR 109",
    tables: {
      disguiseProse: {
        shape: "proseValues",
        printedPage: 109,
        locate: "Disguise (G)",
        values: [
          { key: "personaBonus", find: "if disguising the target as a fictional persona", before: true, take: "signed", span: 24 },
          { key: "differencePenalty", find: "penalty to his throw if imitating", before: true, take: "signed", span: 16 },
          { key: "seeTarget", find: "to identify the character", before: true, take: "int", span: 12 },
          { key: "seePerRank", find: "those attempting to see through his disguise suffer a", take: "signed", span: 10 },
        ],
      },
    },
  },
};
