/**
 * The Revised Rulebook's table extraction map for attribute generation, the starting
 * template roll and the hit points a level adds. Anchors only: every figure is
 * read from the Judge's own copy at import (docs/importer/PIPELINE.md); what
 * they mean lives in the classes feature's `chargen-values.mjs` and
 * `hitpoints.mjs`. A file here never imports another book's folder or
 * `table-extractions.mjs`.
 *
 * Every attribute figure is the capture of a pattern whose surrounding words
 * are the anchor, so a reading that does not land costs its own key and nothing
 * beside it; the consumers treat any gap as no rule. Each group of the standard
 * method is read by its pool, the number of attributes it claims (a number
 * word, or the position of the last attribute it names) and the floor under it.
 * The last group names no count: it is every attribute the others leave.
 */

/**
 * The standard method (RR 14): three groups, the first two with a floor.
 *
 * `lastSlotN` is the position of the last attribute group N claims, which the
 * consumer turns into a count by subtracting the attributes before it.
 */
const STANDARD_METHOD = Object.freeze({
  shape: "proseValues",
  printedPage: 14,
  locate: "determined by rolling randomly",
  values: [
    { key: "pool1", findRe: "roll (\\d+d\\d+);", group: 1, take: "dice" },
    { key: "count1", findRe: "pick (\\w+) attribute and roll", group: 1, take: "wordInt" },
    { key: "floor1", findRe: "less than (\\d+), increase", group: 1, take: "int" },
    { key: "pool2", findRe: "roll (\\d+d\\d+) for each;", group: 1, take: "dice" },
    { key: "lastSlot2", findRe: "pick [^;.]*\\b(first|second|third|fourth|fifth|sixth) attribute and roll", group: 1, take: "ordinalWord" },
    { key: "floor2", findRe: "less than (\\d+), increase", group: 1, take: "int", occurrence: 2 },
    { key: "pool3", findRe: "roll (\\d+d\\d+) for each of the", group: 1, take: "dice" },
  ],
});

/** The die a class's starting-template table is rolled with (RR 13). */
const TEMPLATE_DIE = Object.freeze({
  shape: "proseValues",
  printedPage: 13,
  locate: "to determine your character’s starting template",
  values: [{ key: "die", findRe: "and roll (\\d+d\\d+) on the table", group: 1, take: "dice" }],
});

/**
 * The Character Starting Age table (RR 19): three side-by-side bands of a
 * class label and the starting-age formula beside it. A row is claimed by its
 * place under the header, never by a label, so the extraction names no class:
 * each row stores `label1`/`formula1` to `label3`/`formula3`, every cell raw as
 * printed. The label zone is moved left of the page's text, so every row reads
 * as unlabelled; `smallCaps` and `joinGap` rejoin a label the print sets in
 * small capitals one run per word part. `transforms/starting-age.mjs` reads the
 * stored rows into formulas by class.
 */
const STARTING_AGE = Object.freeze({
  shape: "gridRows",
  printedPage: 19,
  locate: "Character Starting Age",
  column: { xMin: 60, xMax: 600, yMin: 449, yMax: 535 },
  labelMaxX: 70,
  joinGap: 1,
  smallCaps: 1,
  cellColumns: [
    { key: "label1", x: 72, w: 100, row: true, pattern: "raw" },
    { key: "formula1", x: 172, w: 64, row: true, pattern: "raw" },
    { key: "label2", x: 240, w: 96, row: true, pattern: "raw" },
    { key: "formula2", x: 338, w: 64, row: true, pattern: "raw" },
    { key: "label3", x: 404, w: 96, row: true, pattern: "raw" },
    { key: "formula3", x: 502, w: 70, row: true, pattern: "raw" },
  ],
  rows: Array.from({ length: 7 }, (_, i) => ({ key: `row${i + 1}`, unlabelled: true })),
});

/** The Revised Rulebook's contribution for `chargen` and `hitPoints`, `{docId: {pages?, tables}}`. */
export const generationExtractions = {
  chargen: {
    pages: "RR 13-14, 19",
    tables: { standard: STANDARD_METHOD, templateDie: TEMPLATE_DIE, startingAge: STARTING_AGE },
  },
  hitPoints: {
    tables: {
      // The points a level adds when its reroll does not pass the previous
      // maximum (RR 16). The anchor stops short of the clause that carries the
      // figure, and the short span ends before the next level number in the
      // sentence after, so a miss reads nothing.
      levelGain: {
        shape: "proseValues",
        printedPage: 16,
        locate: "no longer gain Hit Dice",
        values: [{ key: "minimum", find: "hit points at your prior level", take: "int", span: 50 }],
      },
      // What a character leaving 0th level keeps over the 0th-level maximum when
      // the new roll does not pass it (RR 16, Optional Rules for Hit Points; the
      // same figure for NPCs in JJ ch. 9, Advancement to 1st Level). The anchor
      // is the clause naming that carry. The ordinal's raised "th" is read out of
      // line, so the anchor starts after it and the figure is the signed number
      // straight after the clause's last words. The die is the 0th-level roll the
      // same option opens with.
      zeroLevel: {
        shape: "proseValues",
        printedPage: 16,
        locate: "From Ordinary to Extraordinary",
        values: [
          { key: "carry", findRe: "level hit points\\s?\\+\\s?(\\d+)", group: 1, take: "int" },
          { key: "die", findRe: "roll (\\d+d\\d+) hit points to determine", group: 1, take: "dice" },
        ],
      },
    },
  },
};
