// @ts-check
/**
 * The OSR Catgirl's table extractions for the `acks.classBuilder` document: the
 * racial ladder its classes are built on, which the page states in one paragraph
 * to a rung. Anchors only; every figure is read from the Judge's own copy at
 * import, and `importing/builder-values.mjs` makes the race of them.
 */

/** @type {(value: string) => {key: string, findRe: string, group: number, take: string}} A rung's cost, from its run-in to the first figure after the word. */
const costOf = (value) => ({ key: `cost${value}`, findRe: String.raw`catgirl ${value}:.*?cost: ([\d,]+) xp`, group: 1, take: "int" });

/** The left column of a page of the race's section. */
const LEFT = Object.freeze({ xMin: 20, xMax: 320 });

/** The book's contribution for `acks.classBuilder`, `{docId: {pages, tables}}`. */
export const classBuilderExtractions = {
  "acks.classBuilder": {
    pages: "CAT 4-5",
    tables: {
      // CAT 4: the first three rungs, then the fourth in the next column.
      catgirlRungs: { shape: "proseValues", optional: true, printedPage: 4, locate: "Catgirl 0:", column: LEFT, values: ["0", "1", "2"].map(costOf) },
      catgirlRungsMore: { shape: "proseValues", optional: true, printedPage: 4, locate: "Catgirl 3:", column: { xMin: 320, xMax: 600 }, values: [costOf("3")] },
      // CAT 5: the last rung, and the Hit Dice value it is worth beside the class's own.
      catgirlRungsLast: {
        shape: "proseValues",
        optional: true,
        printedPage: 5,
        locate: "Catgirl 4:",
        column: LEFT,
        values: [costOf("4"), { key: "die4", findRe: String.raw`grants her hd (\d+)`, group: 1, take: "int" }],
      },
    },
  },
};
