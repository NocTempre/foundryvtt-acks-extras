// @ts-check
/**
 * The Monstrous Manual's table extraction for the `equipment` document: what
 * garlic does to a vampire's attack (MM p. 322), for `transforms/gear-aids.mjs`.
 * Anchors and geometry only. A file here never imports another book's folder or
 * `table-extractions.mjs`.
 */

/** The Monstrous Manual's contribution for `equipment`, `{docId: {pages, tables}}`. */
export const equipmentExtractions = {
  equipment: {
    pages: "MM 322",
    tables: {
      garlicFigure: {
        shape: "proseValues",
        book: "mm",
        printedPage: 322,
        locate: "character carrying garlic",
        locateBare: true,
        column: { xMin: 40, xMax: 295 },
        values: [{ key: "attack", findRe: "vampire\\s*can\\s*attack\\s*him\\s*,?\\s*but\\s*suffers\\s*an?", take: "signed", span: 8 }],
      },
    },
  },
};
