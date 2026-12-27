// @ts-check
/**
 * The skirmish scale article's contribution to the importer: what the seam
 * (`books/index.mjs`) collects, for the `skirmish` document. Geometry and
 * anchors only: every figure is read from the Judge's own copy at import, and
 * `transforms/skirmish.mjs` lays them out. A file here never imports another
 * book's folder or `table-extractions.mjs`.
 */

/** The art extraction (`book-art.mjs`): the drawings of its formations. */
export { BOOK_ART as bookArt } from "./book-art.mjs";

/** The article is one column wide, and its first line stands higher than a book's. */
const PROSE = Object.freeze({ shape: "proseValues", locateBare: true, optional: true, colSplit: 612, yMin: 30 });

/** What stands between a figure in feet and its next word: the mark, however it is set. */
const FEET = "\\W{1,3}";

/** The counts the article says by an article or a word. */
const ONE = Object.freeze({ an: 1, one: 1 });

/** A sentence's figure, by the shape it is printed in. */
const int = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "int" });
const num = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "num" });
const word = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "wordInt" });
const one = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, words: ONE });
const part = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "fractionWord" });

/**
 * The figures of one formation's paragraph, which runs from its heading to the next colon.
 * @param {string} id the key its figures open with
 * @param {string} heading
 * @param {{abreastPer: string, ranks: object[], size: object[]}} said where the paragraphs differ
 */
const formation = (id, heading, { abreastPer, ranks, size }) => {
  const at = `${heading}: [^:]*?`;
  const own = (/** @type {object[]} */ values) => values.map((value) => {
    const { key, findRe, ...rest } = /** @type {{key: string, findRe: string}} */ (value);
    return { ...rest, key: `${id}${key}`, findRe: `${at}${findRe}` };
  });
  return own([
    num("Side", `up to ([\\d.]+)${FEET}\\([\\d.]+ squares?\\) to either`),
    num("Behind", `face, and (?:up to )?([\\d.]+)${FEET}\\(`),
    word("Abreast", "no more than (\\w+) (?:man|mount)"),
    num("AbreastPer", abreastPer),
    ...ranks,
    ...size,
  ]);
};

/** A formation that says how many stand abreast and how many deep, and its frontage and depth. */
const CLOSE = Object.freeze({
  abreastPer: `can occupy each (\\d+)${FEET}frontage`,
  size: [num("Front", "a frontage of (\\d+)"), num("Depth", "and depth of (\\d+)")],
});

/** What the `skirmish` document takes from the article. */
export const tableExtractions = {
  skirmish: {
    pages: "SKS 2-8",
    tables: {
      whenProse: { ...PROSE, printedPage: 2, locate: "Introduction to Skirmish Scale", values: [
        int("combatants", "at least (\\d+) man-sized combatants participating"),
        word("largeCounts", "large monsters organized into units as (\\w+) combatants"),
        word("hugeCounts", "huge monsters organized into units as (\\w+) combatants"),
      ] },
      heroProse: { ...PROSE, printedPage: 3, locate: "Heroes in Skirmish Scale", values: [
        word("heroLevel", "with at least (\\w+) levels of experience"),
        word("heroDice", "with at least (\\w+) hit dice"),
        int("heroicBonus", "bonus of \\+(\\d+) per"),
        int("heroicPer", "bonus of \\+\\d+ per (\\d+) hd"),
      ] },
      unitProse: { ...PROSE, printedPage: 4, locate: "Units in Skirmish Scale", values: [
        int("manMost", "of up to (\\d+) man-sized"),
        int("largeMost", "(\\d+) large-size constituent"),
        int("hugeMost", "or (\\d+) huge constituent"),
      ] },
      footProse: { ...PROSE, printedPage: 4, locate: "Unit Formations", yMin: 490, values: [
        ...formation("looseFoot", "loose foot", { ...CLOSE, abreastPer: `can occupy each (\\d+)${FEET}square`, ranks: [] }),
        ...formation("formedFoot", "formed foot and irregular foot", { ...CLOSE, ranks: [int("Ranks", "no more than (\\d+) can occupy"), num("RanksPer", `can occupy each (\\d+)${FEET}depth`)] }),
        ...formation("phalanxFoot", "phalanx foot", { ...CLOSE, ranks: [int("Ranks", "no more than (\\d+) can occupy"), num("RanksPer", `can occupy each (\\d+)${FEET}depth`)] }),
      ] },
      mountedProse: { ...PROSE, printedPage: 5, locate: "Loose Mounted and Irregular", values: [
        ...formation("looseMounted", "loose mounted and irregular mounted", {
          abreastPer: CLOSE.abreastPer,
          ranks: [num("RanksPer", `frontage and (\\d+)${FEET}depth`)],
          size: [num("Front", "frontage and depth of (\\d+)"), num("Depth", "frontage and depth of (\\d+)")],
        }),
        ...formation("formedMounted", "formed mounted", { ...CLOSE, ranks: [word("Ranks", "no more than (\\w+) can occupy"), num("RanksPer", `can occupy each (\\d+)${FEET}depth`)] }),
      ] },
      ordersProse: { ...PROSE, printedPage: 6, locate: "Unit Officers", values: [
        int("orderCost", "it costs (\\d+) ap to activate"),
        int("reachPer", "leadership ability x (\\d+)"),
        one("extraCost", "cost (\\w+) additional ap \\("),
        one("lieutenantLess", "a lieutenant cost (\\w+) less ap"),
        int("leastCost", "to a minimum of (\\d+) ap"),
        num("driftFeet", "a variance of (\\d+)"),
        num("driftPer", `a variance of \\d+${FEET}per (\\d+)`),
      ] },
      actsProse: { ...PROSE, printedPage: 7, locate: "Unit Delay and Ready", values: [
        word("readyRanks", "only the front (\\w+) ranks"),
        int("cleaveOver", "with more than (\\d+) hd are eligible"),
        one("cleaveLess", "are eligible for (\\w+) less cleave"),
        one("cleaveGain", "eligible to take (\\w+) cleave per round"),
      ] },
      meleeProse: { ...PROSE, printedPage: 8, locate: "Melee Attacks by Units", values: [
        num("advanceFeet", "enemy combatant, it can advance (\\d+)"),
        part("dressShare", "if more than ([\\w-]+) of the combatants who attacked"),
        num("dressFeet", "who attacked have advanced (\\d+)"),
        { key: "proneDice", findRe: "knocked prone and take (\\d+d\\d+)", group: 1, take: "printed" },
        int("manFelled", "felled at least (\\d+) man-sized"),
        int("largeFelled", "man-sized combatants, (\\d+) large-sized combatants, or"),
        int("hugeFelled", "large-sized combatants, or (\\d+) huge"),
        one("moraleFelled", "has felled at least (\\w+) combatant in"),
        part("moraleShare", "has had at least ([\\w-]+) its starting"),
      ] },
    },
  },
};
