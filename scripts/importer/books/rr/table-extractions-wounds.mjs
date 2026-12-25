/**
 * The Revised Rulebook's table extraction map for the `wounds` document: the
 * scarring passage under its SCARRING heading (RR p. 517), and the eleven
 * tables of Mortal Wounds and Tampering with Mortality (RR pp. 518-528).
 *
 * `scarring` is one paragraph of prose that runs from the foot of the left
 * column into the head of the right, which the flattened reading order of a
 * `proseValues` table reads as one text. Anchors only: the two counts and the
 * three figures are read from the Judge's own copy at import
 * (docs/importer/PIPELINE.md), and `scripts/lib/wounds.mjs` reads the stored
 * cells.
 *
 * Each wound table is one page printed sideways, so every extraction states its
 * `turn`: an even PDF page reads clockwise, an odd one counter-clockwise. A page
 * is eight bands of the d20 roll by six faces of the d6, with a condition and
 * recovery column before the faces. The page prints the faces in descending
 * order, so each face column is keyed by the digit its header prints
 * (`head` stores those digits, and the import's check reads each back as its
 * key) and never by its place. Every cell is stored as printed, beside
 * `label` (the band as printed) and `spans`, the cell's mechanics stated by
 * position (`books/rr/table-extractions-wounds-cells.mjs`,
 * `transforms/wound-cells.mjs`). A file here never imports another book's
 * folder or `table-extractions.mjs`.
 */
import { WOUND_SPANS } from "./table-extractions-wounds-cells.mjs";

/** The face keys, in the order the page prints their columns (descending). */
const FACES = ["d6", "d5", "d4", "d3", "d2", "d1"];

/**
 * One wound table's extraction. `cond` and `heads` are the x of the condition
 * column's header and of the six face headers, as the turned page lays them out;
 * each column's window runs from just before its header to the next one's.
 */
function woundTable(id, { printedPage, locate, turn, cond, heads }) {
  const start = (x) => x - 4;
  const cols = [{ key: "cond", x: start(cond), w: start(heads[0]) - start(cond) }];
  FACES.forEach((key, i) => cols.push({ key, x: start(heads[i]), w: (heads[i + 1] ?? heads[i] + 90) - heads[i] }));
  return {
    shape: "gridRows",
    printedPage,
    locate,
    turn,
    // The running head of an even page sits clear of the label column, left of `xMin`.
    column: { xMin: 60 },
    labelMaxX: cond - 9,
    wrapRows: { centered: true, tol: 30 },
    cellColumns: cols,
    cellPattern: "raw",
    joinGap: 1,
    cellsKey: "cells",
    rows: [
      { key: "head", unlabelled: true },
      ...Array.from({ length: 8 }, (_, i) => ({ key: `band${i + 1}`, labelRe: "^[-\\u2212\\u2013]?\\d+(?![\\dd])", labelPattern: "labelText" })),
    ],
    emit: { path: [], merge: Object.fromEntries(Object.entries(WOUND_SPANS[id]).map(([band, spans]) => [band, { spans }])) },
  };
}

const EVEN = { turn: "cw", cond: 129, heads: [216, 304, 391, 479, 566, 654] };
const ODD = { turn: "ccw", cond: 111, heads: [198, 286, 373, 461, 548, 636] };

/**
 * How long each band of a Mortal Wounds table keeps the wounded in bed, read out
 * of the same condition cell: `count` and `unit`, or `night` and `nights` where a
 * count of nights does, with `altCount` and `altUnit` where the cell gives a longer rest instead.
 */
const REST_COLUMN = { x: 125, w: 87, row: true, split: {
  at: "you\\s+need\\s+(\\d+)\\s+(\\w+)\\s+of\\s+bed|(and|or)\\s+(\\w+)\\s+nights?\\s+of\\s+bed\\s+rest(?:,\\s+or\\s+(\\d+)\\s+(\\w+)\\s+of\\s+rest)?",
  parts: [{ key: "before", pattern: "dashNull" }, { key: "count", pattern: "int" }, { key: "unit", pattern: "wagePeriod" }, { key: "night" }, { key: "nights" }, { key: "altCount", pattern: "int" }, { key: "altUnit", pattern: "wagePeriod" }],
} };

/**
 * The Revised Rulebook's contribution for `wounds`, `{docId: {pages, tables}}`:
 * `scarring`, one prose table of five figures, each anchored on the words that
 * lead into it. `minorsPerNotable` and `notablesPerGruesome` are the counts
 * (printed as number words) that raise a scarred character a standing;
 * `notableImpersonation`, `gruesomeIntimidation` and `gruesomeOtherReactions`
 * are the signed figures the two raised standings carry. The eleven wound
 * tables are keyed by `lib/wounds.mjs`'s `WOUND_TABLES` values.
 */
export const woundsExtractions = {
  wounds: {
    pages: "RR 301, 517-528",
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
      bedRestProse: {
        shape: "proseValues",
        printedPage: 301,
        locate: "period of bed rest",
        column: { xMin: 320, xMax: 570 },
        values: [{ key: "healsTo", findRe: "healed\\s+above\\s+(\\d+)\\s+hit\\s+point", group: 1, take: "int" }],
      },
      bedRestRaw: { ...woundTable("mortalAcid", { ...EVEN, printedPage: 518, locate: "Mortal Wounds – Acid" }), cellColumns: [REST_COLUMN], cellsKey: undefined, emit: undefined },
      mortalAcid: woundTable("mortalAcid", { ...EVEN, printedPage: 518, locate: "Mortal Wounds – Acid" }),
      mortalArcane: woundTable("mortalArcane", { ...ODD, printedPage: 519, locate: "Mortal Wounds – Arcane" }),
      mortalCold: woundTable("mortalCold", { ...EVEN, printedPage: 520, locate: "Mortal Wounds – Cold" }),
      mortalNecrotic: woundTable("mortalNecrotic", { ...ODD, printedPage: 521, locate: "Mortal Wounds – Necrotic" }),
      mortalPiercing: woundTable("mortalPiercing", { ...EVEN, printedPage: 522, locate: "Mortal Wounds – Piercing" }),
      mortalPoisonous: woundTable("mortalPoisonous", { ...ODD, heads: [198, 286, 373, 461, 548, 635], printedPage: 523, locate: "Mortal Wounds – Poisonous" }),
      mortalSavage: woundTable("mortalSavage", { ...EVEN, printedPage: 524, locate: "Mortal Wounds – Savage" }),
      mortalSlashing: woundTable("mortalSlashing", { ...ODD, printedPage: 525, locate: "Mortal Wounds – Slashing" }),
      tamperingLawful: woundTable("tamperingLawful", { turn: "cw", cond: 122, heads: [193, 282, 370, 469, 557, 646], printedPage: 526, locate: "Tampering with Mortality - Lawful" }),
      tamperingNeutral: woundTable("tamperingNeutral", { turn: "ccw", cond: 111, heads: [190, 280, 370, 460, 550, 640], printedPage: 527, locate: "Tampering with Mortality - Neutral" }),
      tamperingChaotic: woundTable("tamperingChaotic", { turn: "cw", cond: 117, heads: [188, 285, 382, 479, 577, 674], printedPage: 528, locate: "Tampering with Mortality - Chaotic" }),
    },
  },
};
