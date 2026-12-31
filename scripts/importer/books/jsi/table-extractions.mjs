// @ts-check
/**
 * The `judgeScreen` document's extractions: one table for each page of the
 * inserts, every cell read by its place (`page-cells.mjs`) from the page map the
 * drawer presses by, so a press and the words it reads can never part. A page is
 * found by the key of its printed heading.
 */
import { blocksOn, folioOf } from "../../../judge-screen/blocks.mjs";
import { PAGES } from "../../../lib/judge-pages.mjs";

/** The least type size of a page's own heading, in points. */
const HEAD_H = 10;

/** The `printKey` of each page's heading, by its place in the file. */
const HEADINGS = Object.freeze({
  2: "qjxb1a", 3: "1hu2ic8", 4: "18s6bz7", 5: "q3gfpa", 6: "17y7iwa", 7: "koqgr7", 8: "16dfdqm", 9: "19zl5n2",
  10: "14njobp", 11: "ean0is", 12: "ea5xbh", 13: "12wp1ak", 14: "16o26p4", 15: "656efn", 16: "1n8x1n2", 17: "6r5s30",
  18: "1pud8al", 19: "fnvzsn", 20: "d5laau", 21: "mbvxcv", 22: "jw9n6r", 23: "mytf9e", 24: "fx04xd",
});

export const tableExtractions = {
  // Optional: a supplement. A world without it keeps every other table.
  judgeScreen: {
    pages: `JSI ${folioOf(Number(PAGES[0]))}-${folioOf(Number(PAGES.at(-1)))}`,
    tables: Object.fromEntries(Object.entries(HEADINGS).map(([page, key]) => [`p${page}`, {
      shape: "pageCells", book: "jsi", optional: true, printedPage: folioOf(Number(page)), locateHeadingKey: key, headH: HEAD_H, spots: blocksOn(Number(page)),
    }])),
  },
};
