// @ts-check
/**
 * What a domain's month comes to (`scripts/domains/month-logic.mjs`, RR
 * 338-352): the stronghold it needs, who settles, what a realm owes, and what
 * moves morale. Every figure below is INVENTED; the real ones arrive through
 * the importer.
 */
import assert from "node:assert/strict";
import { classByDistance, falseValue, improvementOf, priceOf, surveyTarget, wornBy } from "../scripts/domains/land-logic.mjs";
import { baseMoraleParts, challengerLevel, growthLimit, growthRolls, heldChange, moraleAfter, moraleEffects, moraleModifiers, moraleSteps, PEASANTS, withinMorale, sharedOut, strongholdMinimum, tributeOwed, tributeShare } from "../scripts/domains/month-logic.mjs";
import { passed, test as t } from "./suite.mjs";

const TABLES = {
  growth: {
    limits: { hexMiles: 5, outlands: 70, civilized: 300, perFamilies: 400, die: "1d8x" },
    investment: { die: "1d6", gpPerDie: 200, capFloorGp: 900 },
  },
  strongholdMinimum: { hexMiles: { hex1: 1, hex2: 5, hex3: 20 }, outlands: { hex1: 100, hex2: 2500, hex3: 9000 } },
  prestigeImmigration: { rows: [{ min: 1, max: 50, dice: "1d4" }, { min: 51, max: 200, dice: "2d4" }, { min: 201, dice: "3d4" }] },
  tribute: { coefficientGp: 10, exponent: 0.5, roundingGp: 25 },
  tributeInefficiency: { rows: [{ min: 6, max: 9, sharePct: 80 }, { min: 10, sharePct: 30 }] },
  expenses: { garrison: { min: 3 } },
  personalAuthority: { incomeLow: { byIncome: [100, 500, 900] }, level0: { byIncome: { 0: -1, 1: -3, 2: -5 } }, level4: { byIncome: { 0: 6, 1: 2, 2: -2 } } },
  baseMoraleModifiers: { leadership: [2], outlands: [-7], chaoticRulerLawfulDomain: [-9] },
  peace: { stronghold: { band1Fraction: 0.6, band2Fraction: 0.3, band1: -1, band2: -4, band3: -8, outlandsTroops1Gp: 2, outlandsTroops1: 3, outlandsTroops2Gp: 5, outlandsTroops2: 6 }, occupation: { perMonth: -2, max: -5, repressionCap: 1 } },
  moraleRoll: {
    monthly: { repress1Gp: 2, repress1: 3, repress2Gp: 4, repress2: 5, repressPerGp: 2, worshipIntroduced: -6, worshipMaintained: -3, administered: 2, pillaged: -7 },
    result: { bands: [{ max: 3 }, { min: 4, max: 6 }, { min: 7, max: 9 }, { min: 10, max: 12 }, { min: 13 }], shift1: 2, shift2: 1, shift3: 1, shift4: 1, shift5: 2, naturalLow: 2, naturalLowShift: 3, naturalHigh: 12, naturalHighShift: 3, floor: -5, ceiling: 5 },
  },
  moraleEffects: { lower: { familiesPerBanditRung2: 5, levyMoraleRung3: -7, recruitRung2: -6, challengerRung2: 13, challengerAuthority: 2 }, upper: { levyMoraleRung9: 5, spyRung9: -3 } },
  moraleLevels: { rows: [{ score: 2, level: "glad" }, { score: -2, level: "sour" }, { score: 0, level: "calm" }] },
  landRules: { price: { acreGp: 7, hexSqMiles: 2 }, nearness: { civilized: 11, borderlands: 33 }, improve: { costGp: 900, stepGp: 2, mostGp: 5, ceilingGp: 13 } },
  landSurvey: { hills: 17 },
};
const month = (/** @type {Record<string, unknown>} */ inputs) => Object.fromEntries(moraleModifiers(/** @type {never} */ ({ calamity: null, ...inputs }), /** @type {never} */ ({ garrison: null, liturgy: null, tax: null, tithe: null }), TABLES).map((part) => [part.key, part.value]));
const base = (/** @type {Record<string, unknown>} */ domain) => Object.fromEntries(baseMoraleParts(/** @type {never} */ ({ level: null, cha: 0, leadership: false, rulerAlignment: "", alignment: "", classification: "civilized", income: 0, garrisonPer: null, strongholdGp: 0, minimumGp: null, tables: TABLES, ...domain })).map((part) => [part.key, part.value]));
const rolls = (/** @type {Record<string, unknown>} */ inputs, families = 500, revenue = 1500) => Object.fromEntries(growthRolls(/** @type {never} */ ({ families, settlements: [], inputs, rung: 3, revenue, tables: TABLES })).map((roll) => [roll.key, roll.formula]));

t("a stronghold's minimum and the most families both follow the hexes and the classification", () => {
  assert.equal(strongholdMinimum({ classification: "outlands", hexes: 3, tables: TABLES }), 7500);
  assert.deepEqual([growthLimit({ classification: "outlands", hexes: 3, tables: TABLES }), growthLimit({ classification: "civilized", hexes: 3, tables: TABLES })], [210, 900]);
  assert.deepEqual([heldChange(40, 190, 210), heldChange(40, 230, 210), heldChange(-300, 190, 210), heldChange(40, 190, null)], [20, 0, -190, 40]);
});

t("each month brings and takes a die for each started block of families", () => {
  assert.deepEqual(rolls({}), { increase: "2d8x", decrease: "2d8x" });
});

t("investment brings a die for each full sum spent, up to the revenue or the floor", () => {
  assert.equal(rolls({ investGp: 799 })["investment"], "3d6");
  assert.deepEqual([rolls({ investGp: 5000 })["investment"], rolls({ investGp: 5000 }, 500, 100)["investment"]], ["7d6", "4d6"]);
});

t("a ruler who adventures draws settlers by the families there, some peoples as a larger domain", () => {
  assert.deepEqual([rolls({ adventured: true }, 40)["prestige"], rolls({ adventured: true, growthBands: 1 }, 40)["prestige"], rolls({ adventured: true, growthBands: 2 }, 150)["prestige"], rolls({}, 40)["prestige"]], ["1d4", "2d4", "3d4", undefined]);
  assert.equal(growthRolls(/** @type {never} */ ({ families: 40, settlements: [], inputs: {}, rung: 3, revenue: 0, tables: TABLES }))[0]?.pop, PEASANTS);
});

t("a change is shared by the families in each tract and loses nobody to rounding", () => {
  assert.deepEqual([sharedOut(10, [100, 200, 300]), sharedOut(-7, [50, 50]).reduce((a, b) => a + b, 0)], [[102, 203, 305], 93]);
});

t("tribute grows slower than the realm, and too many vassals waste a share of it", () => {
  assert.deepEqual([tributeOwed(400, TABLES), tributeOwed(1600, TABLES), tributeOwed(530, TABLES), tributeOwed(400, {})], [200, 400, 225, null]);
  assert.deepEqual([tributeShare(5, TABLES), tributeShare(7, TABLES), tributeShare(40, TABLES)], [100, 80, 30]);
});

t("personal authority reads the ruler's level against the income", () => {
  const authority = (/** @type {number} */ level, /** @type {number} */ income) => base({ level, income })["authority"];
  assert.deepEqual([authority(4, 100), authority(4, 600), authority(4, 5000), authority(0, 600), authority(9, 5000)], [6, 2, -2, -3, -2]);
});

t("base morale adds the ruler, the walls, the land, the troops and the faith", () => {
  assert.deepEqual(base({ cha: 1, leadership: true, classification: "outlands", garrisonPer: 5, rulerAlignment: "chaotic", alignment: "lawful" }), { charisma: 1, leadership: 2, outlands: -7, troops: 3, faith: -9 });
  assert.equal(base({ classification: "outlands", garrisonPer: 8 })["troops"], 6);
  assert.deepEqual([1000, 700, 400, 100].map((strongholdGp) => base({ strongholdGp, minimumGp: 1000 })["stronghold"]), [undefined, -1, -4, -8]);
});

t("land has a price and a class by its distance, and none of either without the page", () => {
  assert.deepEqual([priceOf(3, TABLES), priceOf(3, {})], [26_880, null]);
  assert.deepEqual([classByDistance(11, TABLES), classByDistance(12, TABLES), classByDistance(34, TABLES), classByDistance(null, TABLES)], ["civilized", "borderlands", "outlands", "outlands"]);
  assert.deepEqual([surveyTarget("hills", TABLES), surveyTarget("swamp", TABLES), surveyTarget(null, TABLES)], [17, null, null]);
});

t("a survey gone wrong never tells the truth, and no land is worth less than nothing by it", () => {
  assert.deepEqual([falseValue(4, 6), falseValue(6, 6), falseValue(1, 1)], [4, 5, 2]);
});

t("a tract is improved up to its own limit or the land's, whichever comes first", () => {
  const left = (/** @type {number | null} */ landValue, /** @type {number | null} */ improvement) => improvementOf({ landValue, improvement }, TABLES)?.left;
  assert.deepEqual([left(3, null), left(3, 4), left(11, null), left(11, 2), left(null, 9)], [5, 1, 2, 0, 0]);
});

t("unpaid upkeep wears the first structures first, and none below nothing", () => {
  const worn = (/** @type {number} */ unpaid) => wornBy([{ costGp: 100, wornGp: 40 }, { costGp: 50 }, { costGp: null }], unpaid).map((row) => row.wornGp ?? 0);
  assert.deepEqual([worn(0), worn(30), worn(80), worn(500)], [[40, 0, 0], [70, 0, 0], [100, 20, 0], [100, 50, 0]]);
});

t("bandits weigh as an army, and a challenger nobody meets pillages", () => {
  assert.deepEqual([month({ banditMonths: 1, occupiedMonths: 0 }), month({ banditMonths: 2, occupiedMonths: 0 }), month({ banditMonths: 9, occupiedMonths: 0, challenger: true })], [{}, { banditry: -2 }, { challenger: -7 }]);
});

t("a level of morale does what the page gives it, and nothing where it gives none", () => {
  const { recruit, challengerPct, mayLevy } = moraleEffects(2, TABLES);
  assert.deepEqual([recruit, challengerPct, mayLevy, moraleEffects(9, TABLES).levyMorale, moraleEffects(9, TABLES).spies, moraleEffects(5, TABLES).recruit], [-6, 13, false, 5, -3, 0]);
  assert.deepEqual(moraleSteps(TABLES).map(({ level }) => level), ["sour", "calm", "glad"]);
  assert.deepEqual([challengerLevel(300, TABLES), challengerLevel(5000, TABLES), moraleSteps({})], [4, null, []]);
  assert.deepEqual([withinMorale(9, TABLES), withinMorale(-9, TABLES), withinMorale(3, TABLES), withinMorale(9, {})], [5, -5, 3, 9]);
});

t("repression helps by the gold spent on each family", () => {
  assert.deepEqual([1, 2, 4, 6].map((repressGp) => month({ repressGp })["repressed"]), [undefined, 3, 5, 9]);
});

t("a new faith, a steward's work, a calamity and an army each weigh on the month", () => {
  assert.deepEqual([month({ religion: "introduced" }), month({ religion: "maintained" }), month({ administered: true }), month({ calamity: -3 })], [{ introduced: -6 }, { maintained: -3 }, { administered: 2 }, { calamity: -3 }]);
  assert.deepEqual([1, 2, 3, 9].map((occupiedMonths) => month({ occupiedMonths })["occupied"]), [undefined, -2, -4, -5]);
  assert.deepEqual(month({ pillaged: true, occupiedMonths: 4 }), { pillaged: -7 }, "pillage takes the place of occupation");
});

t("the morale throw moves the score, back to its base in the middle, and never past its bounds", () => {
  const after = (/** @type {number} */ natural, over = {}) => moraleAfter({ natural, modifier: 0, current: 1, base: 3, repressed: false, tables: TABLES, ...over });
  assert.deepEqual([after(3), after(5), after(8), after(11), after(11, { modifier: 4 })], [-1, 0, 2, 2, 3]);
  assert.deepEqual([after(2, { modifier: 20 }), after(12, { modifier: -20 })], [-2, 4], "the lowest and highest dice ignore the modifier");
  assert.deepEqual([after(12, { current: 4 }), after(2, { current: -4 }), after(12, { repressed: true })], [5, -5, 1]);
});

console.log(`domain month: ${passed} assertions passed`);
