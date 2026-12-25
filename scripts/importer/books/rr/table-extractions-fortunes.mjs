// @ts-check
/**
 * The Revised Rulebook's table extraction map for the `fortunes` document: what
 * a month brings an investment (RR p. 384) and the figures of what it brings
 * (RR pp. 384-386). Geometry and anchors only: every roll, name and figure is
 * read from the Judge's own copy at import (docs/importer/PIPELINE.md), and
 * `transforms/fortunes.mjs` lays them out.
 */

const PROSE = { shape: "proseValues", book: "rr" };

/** The words a passage changes a rate with. */
const TIMES = Object.freeze({ halved: 0.5, doubled: 2 });

const times = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, words: TIMES });
const share = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "int" });
const dice = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "printed" });

const MONTHS = "for the next (\\d*d\\d+) months";
const LOSS = "(?:his|its) investment is reduced by";

/** The Revised Rulebook's contribution for `fortunes`, `{docId: {pages, tables}}`. */
export const fortuneExtractions = {
  fortunes: {
    pages: "RR 384-386",
    tables: {
      fortuneGrid: {
        shape: "gridRows",
        book: "rr",
        printedPage: 384,
        locate: "Vagaries of Investment",
        locateBare: true,
        smallCaps: 2,
        labelGap: 1,
        joinGap: 1,
        column: { xMin: 50, xMax: 560, yMin: 525, yMax: 742 },
        labelMaxX: 95,
        rows: Array.from({ length: 19 }, (_, at) => ({ key: String(at + 1), labelRe: ".", labelPattern: "labelText" })),
        cellColumns: [
          { key: "cautious", x: 100, w: 44, row: true, pattern: "raw" },
          { key: "balanced", x: 148, w: 44, row: true, pattern: "raw" },
          { key: "risky", x: 195, w: 44, row: true, pattern: "raw" },
          { key: "perilous", x: 243, w: 44, row: true, pattern: "raw" },
          { key: "business", x: 289, w: 84, row: true, pattern: "raw" },
          { key: "expedition", x: 374, w: 84, row: true, pattern: "raw" },
          { key: "lending", x: 459, w: 95, row: true, pattern: "raw" },
        ],
      },
      earlyFortunes: {
        ...PROSE,
        printedPage: 384,
        locate: "Vagaries of Investment",
        locateBare: true,
        values: [
          times("acclamationTimes", "acclamation: .{0,120}?rate of return is ([a-z]+) this month"),
          dice("acclamationMonths", `acclamation: .{0,200}?${MONTHS}`),
          share("brigandageLess", "brigandage/piracy: .{0,200}?is reduced by (\\d+)\\s?%"),
          dice("brigandageMonths", `brigandage/piracy: .{0,240}?${MONTHS}`),
          dice("calamityDice", `calamity: .{0,200}?${LOSS} (\\d+d\\d+)`),
          share("calamityEach", `calamity: .{0,200}?${LOSS} \\d+d\\d+ × (\\d+)`),
        ],
      },
      middleFortunes: {
        ...PROSE,
        printedPage: 385,
        locate: "Decimation",
        locateBare: true,
        values: [
          dice("decimationDice", `decimation: .{0,200}?${LOSS} (\\d+d\\d+)`),
          dice("defermentMonths", `deferment: .{0,240}?${MONTHS}`),
          dice("delayMonths", `delay: .{0,400}?${MONTHS}`),
          times("disreputeTimes", "disrepute: .{0,240}?rate of return is ([a-z]+) this month"),
          dice("disreputeMonths", `disrepute: .{0,300}?${MONTHS}`),
          dice("feeDice", "fee: .{0,80}?equal to (\\d+d\\d+)"),
          times("monopolyTimes", "monopoly: .{0,240}?rate of return is ([a-z]+) this month"),
          dice("monopolyMonths", `monopoly: .{0,300}?${MONTHS}`),
          dice("patronMonths", `patron: .{0,300}?${MONTHS}`),
          share("patronMore", "patron: .{0,400}?is increased by (\\d+)\\s?%"),
          share("racketLess", "racket: .{0,240}?is reduced by (\\d+)\\s?%"),
        ],
      },
      lateFortunes: {
        ...PROSE,
        printedPage: 386,
        locate: "Rival",
        locateBare: true,
        values: [
          times("rivalTimes", "rival: .{0,240}?rate of return is ([a-z]+) this month"),
          dice("rivalMonths", `rival: .{0,300}?${MONTHS}`),
          dice("writedownDice", `writedown: .{0,300}?${LOSS} (\\d+d\\d+)`),
          share("writedownEach", `writedown: .{0,300}?${LOSS} \\d+d\\d+ × (\\d+)`),
        ],
      },
    },
  },
};
