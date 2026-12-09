/**
 * The Revised Rulebook's table extraction for the `throws` document: the general
 * rule for the natural die of a throw, on the folio of the Introduction's
 * "Throwing the Dice" (RR p. 10). The page names the natural result that fails
 * whatever the modifiers and the one that succeeds for a proficient thrower,
 * each in one sentence, and the size adjustment of a saving throw (RR p. 303,
 * "Size-Adjusted Saving Throws"). Anchors only: every figure is read
 * from the Judge's own copy at import (docs/importer/PIPELINE.md), and
 * `scripts/lib/throws.mjs` reads the stored cells. A file here never imports
 * another book's folder or `table-extractions.mjs`.
 */

/**
 * The Revised Rulebook's contribution for `throws`, `{docId: {pages, tables}}`:
 * `throwProse`, one prose table of two figures, each anchored on the words that
 * lead into it (the second sentence follows the first's parenthesis, so its
 * anchor spans the clause that closes the first), and `sizeStep`, the signed
 * figure a size-adjusted save takes for each size category the saver is smaller
 * and larger than the creature that triggered it.
 */
export const throwsExtractions = {
  throws: {
    pages: "RR 10, 303",
    tables: {
      sizeStep: {
        shape: "proseValues",
        printedPage: 303,
        locate: "Size-Adjusted Saving Throws",
        column: { xMin: 40, xMax: 592 },
        values: [
          { key: "smaller", find: "size-adjusted saving throw suffers", take: "signed", span: 10 },
          { key: "larger", find: "triggered the saving throw, but gains", take: "signed", span: 10 },
        ],
      },
      throwProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 10,
        locate: "Automatic Success and Failure",
        values: [
          { key: "autoFailMax", find: "unless otherwise noted, a roll of", take: "int", span: 8 },
          { key: "autoSucceedMin", findRe: "range\\s*of\\s*automatic\\s*failure\\.?\\)?\\s*a\\s*roll\\s*of", take: "int", span: 8 },
        ],
      },
    },
  },
};
