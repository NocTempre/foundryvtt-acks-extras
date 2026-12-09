/**
 * The Revised Rulebook's table extraction map for the `wounds` document: the
 * scarring passage under its SCARRING heading (RR p. 517). It is one
 * paragraph of prose that runs from the foot of the left column into the head
 * of the right, which the flattened reading order of a `proseValues` table
 * reads as one text. Anchors only: the two counts and the three figures are
 * read from the Judge's own copy at import (docs/importer/PIPELINE.md), and
 * `scripts/lib/wounds.mjs` reads the stored cells. A file here never imports
 * another book's folder or `table-extractions.mjs`.
 */

/**
 * The Revised Rulebook's contribution for `wounds`, `{docId: {pages, tables}}`:
 * `scarring`, one prose table of five figures, each anchored on the words that
 * lead into it. `minorsPerNotable` and `notablesPerGruesome` are the counts
 * (printed as number words) that raise a scarred character a standing;
 * `notableImpersonation`, `gruesomeIntimidation` and `gruesomeOtherReactions`
 * are the signed figures the two raised standings carry.
 */
export const woundsExtractions = {
  wounds: {
    pages: "RR 517",
    tables: {
      scarring: {
        shape: "proseValues",
        printedPage: 517,
        locate: "Minor scarring has no game effect",
        values: [
          { key: "minorsPerNotable", find: "suffers minor scarring", take: "wordInt", span: 14 },
          { key: "notableImpersonation", find: "scarred imposes a", take: "signed", span: 10 },
          { key: "notablesPerGruesome", find: "suffers notable scarring", take: "wordInt", span: 14 },
          { key: "gruesomeIntimidation", find: "scarring grants a", take: "signed", span: 10 },
          { key: "gruesomeOtherReactions", find: "impossible to impersonate another character and imposes a", take: "signed", span: 10 },
        ],
      },
    },
  },
};
