// @ts-check
/**
 * AX3's table extractions for the `cityTravel` document: the tax on treasure
 * found under the city, with the fence who asks no questions, and what sewer
 * sludge does. Anchors and geometry only: every figure is read from the Judge's
 * own copy at import, and `transforms/city-perils.mjs` makes the tables.
 */

/** The spans of time a save is owed by. */
const SPANS = { turn: "turn", hour: "hour" };

/** AX3's contribution for `cityTravel`, `{docId: {pages, tables}}`. */
export const cityPerils = {
  cityTravel: {
    pages: "AX3 57, 64",
    tables: {
      // The tax on treasure found under the city, and the fence who asks no questions (AX3).
      treasureProse: {
        shape: "proseValues",
        optional: true,
        printedPage: 57,
        locate: "openly disposing of treasure",
        column: { xMin: 306, xMax: 592 },
        values: [
          { key: "chance", findRe: "chance\\s+of\\s+getting[^.]{0,30}?(\\d+)\\s*%", group: 1, take: "int" },
          { key: "step", findRe: "additional\\s+(\\d+)\\s*%", group: 1, take: "int" },
          { key: "stepGp", findRe: "chance\\s+per\\s+[\\d,]+\\s*gp", group: 0, take: "gp" },
          { key: "share", findRe: "(\\d+)\\s*%\\s+of\\s+the\\s+assessed", group: 1, take: "int" },
          { key: "fenceShare", findRe: "pays\\s+(\\d+)\\s*%", group: 1, take: "int" },
          { key: "friendShare", findRe: "up\\s+to\\s+(\\d+)\\s*%\\s+of", group: 1, take: "int" },
        ],
      },
      // What sewer sludge and its fumes do (AX3).
      sludgeProse: {
        shape: "proseValues",
        optional: true,
        printedPage: 64,
        locate: "sludge runs throughout",
        column: { xMin: 30, xMax: 306 },
        values: [
          { key: "saveSpan", findRe: "poison\\s+every\\s+(turn|hour)", group: 1, take: "phrase", words: SPANS },
          { key: "guardedSpan", findRe: "once\\s+per\\s+(turn|hour)", group: 1, take: "phrase", words: SPANS },
          { key: "guardBonus", find: "once per", take: "signed", span: 60 },
          { key: "weakened", findRe: "([-+]\\s?\\d+)\\s+penalty\\s+on\\s+attack", group: 1, take: "signed" },
          { key: "restTurns", find: "character rests for", take: "wordInt", span: 12 },
          { key: "fallBonus", findRe: "poison\\s+([-+]\\s?\\d+)", group: 1, take: "signed" },
          { key: "onset", find: "become evident after", take: "dice", span: 20 },
          { key: "reaction", findRe: "([-+]\\s?\\d+)\\s+penalty\\s+to\\s+reaction", group: 1, take: "signed" },
          { key: "alertness", findRe: "([-+]\\s?\\d+)\\s+penalty\\s+to\\s+surprise", group: 1, take: "signed" },
          { key: "throws", find: "characters in sludge", take: "signed", span: 30 },
          { key: "runShare", findRe: "run\\s+at\\s+(\\w+)\\s+rate", group: 1, take: "fractionWord" },
        ],
      },
    },
  },
};
