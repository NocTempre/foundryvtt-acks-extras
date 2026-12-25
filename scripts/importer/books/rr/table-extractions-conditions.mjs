/**
 * The Revised Rulebook's table extraction map for the `conditions` document that the
 * shared extractions do not hold: the failure throw a spell cast under Disfavored
 * (RR p. 508) or Forgetful (RR p. 510) makes, and the missed days that bring either (RR p. 181). Each is one prose table of two
 * figures, the die the caster rolls and then the top of the band of low results
 * on which the spell fails, anchored on the words that lead into each. Anchors
 * only: both figures are read from the Judge's own copy at import
 * (docs/importer/PIPELINE.md), and `conditions-binding.mjs` assembles them into
 * the `failDie` and `failEdge` slots, `transforms/missed-days.mjs` the days. It also holds `escape`, the figures of
 * escaping a grabbed, restrained, webbed or wrestled condition (RR pp. 507, 514),
 * which `lib/escape.mjs` reads as stored. A file here never imports another
 * book's folder or `table-extractions.mjs`.
 */

/** The counts a page writes as words. */
const COUNTS = Object.freeze({ once: 1, one: 1, twice: 2, two: 2, thrice: 3, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 });

/** The Revised Rulebook's contribution for `conditions`, `{docId: {tables}}`. */
export const conditionsExtractions = {
  conditions: {
    tables: {
      disfavoredProse: {
        shape: "proseValues",
        printedPage: 508,
        locate: "Disfavored",
        column: { xMin: 300, xMax: 592 },
        values: [
          { key: "disfavoredFailDie", find: "must roll", take: "window", span: 8 },
          { key: "disfavoredFailEdge", find: "the spell fails", before: true, take: "window", span: 14 },
        ],
      },
      forgetfulProse: {
        shape: "proseValues",
        printedPage: 510,
        locate: "Forgetful",
        column: { xMin: 300, xMax: 592 },
        values: [
          { key: "forgetfulFailDie", find: "must roll", take: "window", span: 8 },
          { key: "forgetfulFailEdge", find: "the spell fails", before: true, take: "window", span: 14 },
        ],
      },
      // How many days of prayer or study may be missed, and in how many days.
      prayerMissedProse: {
        shape: "proseValues",
        printedPage: 181,
        locate: "Prayer Requirement",
        column: { xMin: 40, xMax: 320 },
        values: [
          { key: "disfavoredMissedDays", findRe: "appointed time more than ([a-z]+)", group: 1, words: COUNTS },
          { key: "disfavoredMissedWithin", findRe: "appointed time more than [a-z]+ in any ([a-z]+)", group: 1, words: COUNTS },
        ],
      },
      studyMissedProse: {
        shape: "proseValues",
        printedPage: 181,
        locate: "Study Requirement",
        column: { xMin: 300, xMax: 592 },
        values: [
          { key: "forgetfulMissedDays", findRe: "who misses more than ([a-z]+)", group: 1, words: COUNTS },
          { key: "forgetfulMissedWithin", findRe: "of study in any ([a-z]+)", group: 1, words: COUNTS },
        ],
      },
      // The escape bonus of a proficiency on its throw (RR p. 507) and the
      // web's own figures (RR p. 514), each block on its own page and stored
      // under its id. A web's per-cause attack penalty is `webbedPerCause`,
      // assembled from the shared extractions, and is not read twice here.
      escape: {
        shape: "proseValues",
        valueBlocks: [
          {
            id: "free",
            printedPage: 507,
            locate: "Contortionism proficiency, it gains",
            column: { xMin: 40, xMax: 592 },
            values: [
              { key: "contortionism", find: "contortionism proficiency, it gains a", take: "signed", span: 10 },
            ],
          },
          {
            id: "web",
            printedPage: 514,
            locate: "Slipping free requires",
            column: { xMin: 300, xMax: 592 },
            values: [
              { key: "breakPenalty", find: "dungeonbashing proficiency throw at", take: "signed", span: 10 },
              { key: "sizeBonusLarge", find: "large creatures gain a", take: "signed", span: 10 },
              { key: "sizeBonusHuge", find: "huge creatures gain a", take: "signed", span: 10 },
              { key: "sizeBonusGigantic", find: "gigantic creatures gain a", take: "signed", span: 10 },
              { key: "sizeBonusColossal", find: "colossal creatures gain a", take: "signed", span: 10 },
              { key: "grabbedAt", find: "if the penalty reaches", take: "signed", span: 10 },
              { key: "cutAc", find: "attack throw vs. ac", take: "int", span: 8 },
              { key: "burnAc", find: "attack throw against ac", take: "int", span: 8 },
              { key: "burnDamage", find: "creatures in the webbing immediately take", take: "dice", span: 14 },
              { key: "burnRounds", find: "burns away at the end of", take: "wordInt", span: 14 },
            ],
          },
        ],
      },
    },
  },
};
