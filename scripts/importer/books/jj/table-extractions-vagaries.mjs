// @ts-check
/**
 * The Judges Journal's table extraction map for the `vagaries` document: what
 * befalls a ruler raising troops (JJ p. 111), an army on campaign (JJ p. 113)
 * and heroes in a foray (JJ p. 116), and the figures each result is carried out
 * by. Geometry and anchors only: every roll, name and sentence is read
 * from the Judge's own copy at import (docs/importer/PIPELINE.md), and
 * `transforms/vagaries.mjs` lays them out. A file here never imports another
 * book's folder or `table-extractions.mjs`.
 */

/** Where the columns of the two campaign tables start. */
const LEFT = Object.freeze({ column: 72, label: 112, words: 119 });

/**
 * A d100 table of one line to an entry: the page's own rows fix how many are read.
 * @param {{printedPage: number, locate: string, yMin: number, yMax: number, left?: {column: number, label: number, words: number}}} at `left` is where its columns start
 */
const vagaryGrid = ({ printedPage, locate, yMin, yMax, left = LEFT }) => ({
  shape: "gridRows",
  locateBare: true,
  smallCaps: 2,
  labelGap: 1,
  joinGap: 1,
  printedPage,
  locate,
  column: { xMin: left.column, xMax: 592, yMin, yMax },
  labelMaxX: left.label,
  rows: Array.from({ length: 32 }, (_, i) => ({ key: `entry${i + 1}`, labelRe: "^\\d", labelPattern: "labelText", optional: true })),
  cellColumns: [{ key: "words", x: left.words, w: 440, pattern: "raw", row: true }],
});

/** One of the two entries that move a market's class (JJ p. 112): how many classes, and for how many months. */
const shift = (/** @type {string} */ key, /** @type {string} */ way) => [
  { key: `${key}Steps`, findRe: `treated\\s+as\\s+([a-z]+)\\s+market\\s+class\\s+${way}`, group: 1, take: "wordInt" },
  { key: `${key}Months`, findRe: `market\\s+class\\s+${way}\\s+for\\s+the\\s+next\\s+(\\d*d\\d+)`, group: 1, take: "printed" },
];

/** @typedef {[key: string, findRe: string, take?: string, group?: number]} Said A figure: its name, the phrase around it with the figure captured, and how it is read (a whole number where none is said). */

/**
 * The figures one page states in its sentences.
 * @param {{page: number, locate: string, values: Said[]}} at
 */
const stated = ({ page, locate, values: said }) => ({
  shape: "proseValues",
  locateBare: true,
  printedPage: page,
  locate,
  values: said.map(([key, findRe, take = "int", group = 1]) => ({ key, findRe: findRe.replaceAll(" ", "\\s*"), group, take })),
});

const DICE = "(\\d*d\\d+)";
const LEVEL = "(\\d*d\\d+ \\+ \\d+)";
const TROOPS = "([\\d,]+) infantry or ([\\d,]+) cavalry";
const NTH = "(\\d+) (?:st|nd|rd|th)";

/** @type {Said[]} What a result of recruitment is worth (JJ p. 112). */
const RECRUITMENT_SAID = [
  ["allyGp", "sending troops worth (\\d+) gp per family"],
  ["biddingDice", `mercenaries is increased by ${DICE} ×`, "printed"],
  ["biddingStep", "mercenaries is increased by \\d*d\\d+ × (\\d+) %"],
  ["biddingMonths", `bidding war lasts for ${DICE} months`, "printed"],
  ["captainLoyalty", "loyalty score is ([+–−-] \\d+) instead", "signed"],
  ["crusaderChance", "(\\d+) % chance a crusader"],
  ["mageChance", "another (\\d+) % chance a mage"],
  ["casterCounty", `be of level ${LEVEL} in a barony`, "printed"],
  ["casterDuchy", `${LEVEL} in a duchy`, "printed"],
  ["casterKingdom", `${LEVEL} in a kingdom`, "printed"],
  ["foreignLoyalty", "impose a ([–−-] \\d+) penalty on the unit", "signed"],
  ["veteranChance", "(\\d+) % chance the mercenaries are veterans"],
  ["soldierBelow", "level is ([a-z]+) levels lower", "wordInt"],
  ["stoutTimes", "([a-z]+) as many conscripts", "printed"],
  ["cropTimes", "leader’s realm is ([a-z]+) for the next", "printed"],
  ["cropPeriods", "for the next ([a-z]+) time periods", "wordInt"],
  ["tributeGp", "or ([a-z]+) gp per family in his overall", "wordInt"],
  ["profitPct", "weapons is increased by (\\d+) %"],
  ["profitSeasons", `for ${DICE} seasons`, "printed"],
];

/** @type {Said[]} When an army on campaign is thrown for, the units it wins or loses, and its raiders (JJ p. 113). */
const WAR_SAID = [
  ["monthsOut", "garrison for more than ([a-z]+) month", "wordInt"],
  ["footDuchy", `sized units of ${TROOPS} \\. if`],
  ["horseDuchy", `sized units of ${TROOPS} \\. if`, "int", 2],
  ["footKingdom", `sized units of ${TROOPS} \\. in all`],
  ["horseKingdom", `sized units of ${TROOPS} \\. in all`, "int", 2],
  ["footCounty", `lose company ?-? ?sized units of ${TROOPS}`],
  ["horseCounty", `lose company ?-? ?sized units of ${TROOPS}`, "int", 2],
  ["magazineDice", `finds ${DICE} different artillery`, "printed"],
  ["magazineDays", `each has ${DICE} days`, "printed"],
  ["raidSupplyPct", "supply costs are increased by (\\d+) %"],
  ["raidRecon", "reconnaissance rolls are at ([–−-] \\d+)", "signed"],
  ["lieutenantCounty", `each led by a ${NTH} level`],
  ["captainCounty", `army leader will be a ${NTH} level`],
  ["lieutenantDuchy", `lieutenants will be ${NTH} level with the command characteristics of mercenary captain`],
  ["captainDuchy", `leader will be ${NTH} level with the command characteristics of (?=.{0,20} mercenary colonel)`],
  ["lieutenantKingdom", `lieutenants will be ${NTH} level with the command characteristics of mercenary colonels`],
  ["captainKingdom", `will be ${NTH} level with the command characteristics of a mercenary general`],
];

/** @type {Said[]} What followers, peasants and omens do for an army (JJ p. 114). */
const CAMP_SAID = [
  ["campSpeed", "speed is reduced by (\\d+/\\d+)", "printed"],
  ["campSpies", "gain a ([+] \\d+) bonus to conduct hijinks", "signed"],
  ["peasantRecon", "gains a ([+] \\d+) to all reconnaissance", "signed"],
  ["goodOmenMorale", "rolls gain a ([+] \\d+) bonus for the next week", "signed"],
  ["goodOmenRoll", "add (\\d+) to the army’s next roll"],
];

/** @type {Said[]} What weather, guides, ministers and spies do for an army (JJ p. 115). */
const MARCH_SAID = [
  ["stormWeeks", `lasting for ${DICE} weeks`, "printed"],
  ["illOmenMorale", "rolls suffer a ([–−-] \\d+) penalty for the next week", "signed"],
  ["illOmenRoll", "subtract (\\d+) from the army’s next roll"],
  ["legendMorale", "morale modifier is increased by (\\d+)"],
  ["guideSpeedPct", "army’s speed by (\\d+) %"],
  ["ministerDice", `${DICE} crusaders of level`, "printed"],
  ["ministerLevel", `crusaders of level ${DICE}`, "printed"],
  ["ministerMorale", "units in the army by ([+] \\d+)", "signed"],
  ["crewedLevel", "assigned to it, it saves as a (\\d+)"],
  ["spyFacts", `will know ${DICE} common`, "printed"],
  ["boonClass", "market class is raised by (\\d+)"],
  ["shortHp", "supply \\(([–−-] \\d+) hp per day", "signed"],
  ["shortAttack", "([–−-] \\d+) to attack throws and damage", "signed"],
  ["falseSpeedPct", "movement rate by (\\d+) %"],
  ["falseRecon", "a ([+] \\d+) bonus on reconnaissance", "signed"],
];

/** @type {Said[]} How many vagaries a foray meets, and what the first of them do (JJ p. 116). */
const FORAY_SAID = [
  ["forayDice", `roll ${DICE} to determine the number`, "printed"],
  ["ambushSurprise", "surprise with a ([–−-] \\d+) penalty", "signed"],
  ["ambushDistance", "group of foes is ([a-z]+)", "printed"],
  ["standardStake", "([a-z]+) the br staked", "printed"],
  ["standardMorale", "either side gain ([+] \\d+) to morale", "signed"],
  ["stoneRound", `${DICE} rounds after the foray begins, make an attack throw with a target value of \\d+ [+] \\(ignoring`, "printed"],
  ["stoneTarget", "target value of (\\d+) [+] \\(ignoring"],
  ["stoneDamage", `suffers ${DICE}`, "printed"],
  ["trapWalk", "combat speed has a (\\d+) in"],
  ["trapRun", "running speed has a (\\d+) in"],
  ["trapDie", "combat speed has a \\d+ in (\\d+) chance"],
  ["trapFall", `he falls \\d+ ’ \\(${DICE}`, "printed"],
  ["trapSpikes", `onto ${DICE} spikes`, "printed"],
  ["trapSpikeDamage", `each dealing ${DICE}`, "printed"],
  ["culminationRounds", "first (\\d+) rounds of the foray"],
  ["culminationHd", "an additional (\\d+) hd"],
  ["debrisDamage", `suffer ${DICE} bludgeoning`, "printed"],
  ["coverHide", "of their abilities \\(([+] \\d+) bonus", "signed"],
];

/** @type {Said[]} What the rest of them do (JJ p. 117). */
const MELEE_SAID = [
  ["deserterRound", `will arrive ${DICE} rounds after`, "printed"],
  ["deserterHd", "there will be (\\d+) hd of deserters"],
  ["fireDamage", `or suffer ${DICE} fire`, "printed"],
  ["fireSight", "distance is reduced to (\\d+) ’ due to smoke"],
  ["fogSight", "distance is reduced to (\\d+) ’ for the duration"],
  ["heightAttack", "gain a ([+] \\d+) bonus to attack throws", "signed"],
  ["marauderRound", `${DICE} rounds after the foray begins, \\d+ hd of brigands`, "printed"],
  ["marauderHd", "(\\d+) hd of brigands arrive"],
  ["monsterRound", `${DICE} rounds after the foray begins, \\d+ hd of monsters`, "printed"],
  ["monsterHd", "(\\d+) hd of monsters arrive"],
  ["pilesMorale", "suffer a ([–−-] \\d+) penalty to morale rolls due to the awful", "signed"],
  ["bodyDice", `${DICE} × \\d+ bodies`, "printed"],
  ["bodyStep", "\\d*d\\d+ × (\\d+) bodies"],
  ["bodyMorale", "suffer a ([–−-] \\d+) penalty to morale rolls due to sight", "signed"],
  ["reliefRound", `one of the sides ${DICE} rounds after`, "printed"],
  ["reliefHd", "(\\d+) hd of creatures will join"],
  ["arrowRound", `${DICE} rounds after the foray begins, make an attack throw with a target value of \\d+ [+] \\(modified`, "printed"],
  ["arrowTarget", "target value of (\\d+) [+] \\(modified"],
  ["arrowDamage", `a hit deals ${DICE}`, "printed"],
];

/** The Disease Type table (JJ p. 114). */
const diseaseGrid = {
  shape: "gridRows",
  locateBare: true,
  smallCaps: 2,
  labelGap: 1,
  joinGap: 1,
  printedPage: 114,
  locate: "Disease Type",
  column: { xMin: 44, xMax: 560, yMin: 668, yMax: 738 },
  labelMaxX: 130,
  rows: Array.from({ length: 6 }, (_, i) => ({ key: `entry${i + 1}`, labelRe: "^\\d", labelPattern: "labelText" })),
  cellColumns: Object.entries({ name: { x: 135, w: 100 }, bonus: { x: 236, w: 100 }, lasts: { x: 338, w: 100 }, dies: { x: 440, w: 120 } }).map(([key, { x, w }]) => ({ key, x, w, pattern: "raw", row: true })),
};

/** The Judges Journal's contribution for `vagaries`, `{docId: {pages, tables}}`. */
export const vagaryExtractions = {
  vagaries: {
    pages: "JJ 111-117",
    tables: {
      recruitmentGrid: vagaryGrid({ printedPage: 111, locate: "Vagary of Recruitment", yMin: 508, yMax: 740 }),
      commerceProse: { shape: "proseValues", locateBare: true, printedPage: 112, locate: "Vagaries of Recruitment Index", values: [...shift("smaller", "smaller"), ...shift("larger", "larger")] },
      warGrid: vagaryGrid({ printedPage: 113, locate: "Vagary of War", yMin: 436, yMax: 750 }),
      battleGrid: vagaryGrid({ printedPage: 116, locate: "Vagaries of Battle", yMin: 500, yMax: 740, left: { column: 52, label: 89, words: 91 } }),
      diseaseGrid,
      recruitmentSaid: stated({ page: 112, locate: "Vagaries of Recruitment Index", values: RECRUITMENT_SAID }),
      warSaid: stated({ page: 113, locate: "Vagary of War", values: WAR_SAID }),
      campSaid: stated({ page: 114, locate: "Disease Type", values: CAMP_SAID }),
      marchSaid: stated({ page: 115, locate: "Vagaries of War", values: MARCH_SAID }),
      foraySaid: stated({ page: 116, locate: "Vagaries of Battle", values: FORAY_SAID }),
      meleeSaid: stated({ page: 117, locate: "Volley of Arrows", values: MELEE_SAID }),
    },
  },
};
