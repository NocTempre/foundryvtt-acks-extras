// @ts-check
/**
 * A fight in the wilds settled by one roll (`scripts/formation/fight-logic.mjs`,
 * JJ 281-286). Every table, creature and figure below is INVENTED; the real
 * ones arrive through the importer.
 */
import assert from "node:assert/strict";
import { chancesOf, fullShares, hurtFor, lossOf, mostParts, oddsOf, spoilsOf, trooperXp, workFight, worthOf } from "../scripts/formation/fight-logic.mjs";
import { passed, test as t } from "./suite.mjs";

const FIGURES = {
  expeditionBy: 5, rearLevels: 1, offTable: 10, quotientBy: 3, quotientTimes: 1, leaderLevel: 4, armyBy: 2, humanLevel: 1, armyMost: 3, wearyPenalty: 1, laterPenalty: 2, splitPenalty: 1, splitFrom: 4, splitLeast: 2,
  scalingBy: 5, unitRound: 0.25, lairTimes: 4, unitLoss: 40, attrition: 3, unitRecovers: 50, troopXp: 11, roleMissing: 2, rolesAll: 3, wellPrepared: 4, poorlyPrepared: 5,
};
const TABLES = /** @type {never} */ ({
  figures: FIGURES,
  // From the hardest column to the easiest.
  steps: [6, 5, 4, 3, 2, 1, 0].map((n) => ({ name: `Step ${n}`, modifier: 12 - n * 4 })),
  strengths: [
    { level: 1, s1: "", s2: "1", s3: "2", s4: "3-4", s5: "5", s6: "6", s7: "7" },
    { level: 2, s1: "1", s2: "2", s3: "3", s4: "4-5", s5: "6", s6: "7", s7: "8-9" },
  ],
  levels: [{ level: 1, monsterMin: 0, divisor: 50, magicGp: 400, letter: "Q" }, { level: 2, monsterMin: 40, divisor: 200, magicGp: 800, letter: "R" }],
  quotients: [{ max: 1, step: 2 }, { max: 3, step: 0 }],
});
const HAND = { strength: null, level: null, xpTotal: null, base: null, challenge: null, army: null, weary: null, later: null, split: null, roles: null, prepared: null, modifier: null };
const ALL = { rear: true, several: true, situation: true, split: true, parts: true };
const NONE = { rear: false, several: false, situation: false, split: false, parts: false };
/** @typedef {Record<string, unknown>} Over */
const heroes = (/** @type {(number | Over)[]} */ ...said) => /** @type {never} */ (said.map((one, i) => ({ uuid: `h${i}`, name: `h${i}`, rear: false, employer: null, ...(typeof one === "number" ? { level: one } : one) })));
const met = (/** @type {number} */ count, /** @type {number | null} */ xp) => ({ id: `${count}`, uuid: "", name: "Newt", count, xp, stackKey: "", shown: false });
const platoon = (/** @type {Over} */ over = {}) => ({ id: "u", name: "Reeds", br: 2, level: 1, men: 20, whole: 20, save: null, ...over });
const work = (/** @type {Over} */ over, /** @type {never} */ going, { earlier = 0, options = ALL } = {}) => workFight(TABLES, /** @type {never} */ ({ foes: [met(4, 10)], units: [], lair: false, weary: 0, parts: 1, missing: null, prepared: "", reasonSteps: 0, reasonAdd: 0, ...over, hand: { ...HAND, .../** @type {object | undefined} */ (over["hand"]) } }), { heroes: going, earlier, options });
const steps = (/** @type {{moved: {key: string, value: number}[]}} */ { moved }) => /** @type {Record<string, number>} */ (Object.fromEntries(moved.filter(({ value }) => value !== 0).map(({ key, value }) => [key, value])));

t("the danger follows what the creatures are worth, read on the row of the ordinary one", () => {
  const danger = (/** @type {object[]} */ ...foes) => {
    const { level, danger: challenge } = work({ foes }, heroes(4));
    return [level, challenge];
  };
  assert.deepEqual([danger(met(4, 10)), danger(met(15, 10)), danger(met(49, 10)), danger(met(8, 50))], [[1, 2], [1, 0], [1, -3], [2, 0]]);
  assert.deepEqual(danger(met(1, 60), met(9, 10)), [1, 0], "a lone champion raises the worth and not the level");
  assert.deepEqual([worthOf([met(3, 10), met(1, null)]), worthOf([])], [null, null], "one creature with no figure leaves the whole unknown");
});

t("an expedition's strength is its levels shared out, and its platoons ease the danger up to a limit", () => {
  const foes = [met(49, 10)];
  assert.equal(work({ foes }, heroes(4, 4, 4, 1, 1)).strength.value, 2);
  const army = (/** @type {number} */ br, /** @type {number} */ xp) => steps(work({ foes: [met(490 / xp, xp)], units: [platoon({ br })] }, heroes(4, 4, 4)))["army"];
  assert.deepEqual([army(2, 10), army(20, 10), army(2, 70)], [2, 6, 1], "halved for each level the creatures stand above the troops");
  const held = (/** @type {number} */ br) => work({ foes: [met(49, 10)], units: [platoon({ br })] }, heroes(4, 4, 4)).moved.find(({ key }) => key === "army")?.held;
  assert.deepEqual([held(2), held(20)], [false, true], "and what counts no further is marked");
  const led = work({ foes, units: [platoon({ br: 1 }), platoon({ br: 5, men: 10 }), platoon({ br: 2 })] }, heroes(4, 4, 1)).units;
  assert.deepEqual(led.map(({ br }) => br), [5, 2], "only as many as there are leaders, the best first");
  const worth = (/** @type {number} */ br, /** @type {number | null} */ men, whole = 100) => work({ foes, units: [platoon({ br, men, whole })] }, heroes(4)).units[0]?.worth;
  assert.deepEqual([worth(3, 30), worth(3, 10), worth(1.2, 100), worth(3, 0), worth(3, null)], [1, 0.5, 1.2, undefined, 3], "one under strength is worth its part, rounded up to the imported step");
});

t("rest missed, a second fight in a day and an encounter faced in parts each cost steps, the optional ones only when switched on", () => {
  const fight = { foes: [met(100, 10)], weary: 2, parts: 2, reasonSteps: 1, missing: 1, prepared: "poorly", reasonAdd: 1 };
  assert.deepEqual(steps(work(fight, heroes(4, 4, 4), { earlier: 2 })), { challenge: -3, weary: -2, later: -4, split: -2, reason: 1 });
  assert.deepEqual(steps(work(fight, heroes(4, 4, 4), { earlier: 2, options: NONE })), { challenge: -6, weary: -2 });
  const adds = (/** @type {Over} */ over, options = ALL) => work({ ...fight, ...over }, heroes(4), { options }).adds.map(({ value }) => value);
  assert.deepEqual([adds({}), adds({ missing: 0, prepared: "well" }), adds({ missing: null, prepared: "" }), adds({}, NONE)], [[-2, -5, 1], [3, 4, 1], [0, 0, 1], []]);
  assert.deepEqual([mostParts(-6, FIGURES), mostParts(-3, FIGURES), mostParts(null, FIGURES)], [3, 1, 1]);
});

t("one who leads from the rear counts for less, and only by that rule", () => {
  const rear = heroes({ level: 4, rear: true }, 4, { level: 2, rear: true });
  assert.deepEqual([work({}, rear).strength.value, work({}, rear, { options: NONE }).strength.value], [1, 2]);
});

t("a figure a hand typed stands over the worked one, which is still told", () => {
  const typed = work({ hand: { strength: 7, challenge: -1, modifier: 9 } }, heroes(4, 4));
  assert.deepEqual([typed.strength, typed.moved[0], typed.modifier], [{ key: "strength", worked: 1, value: 7, typed: true }, { key: "challenge", worked: 2, value: -1, typed: true }, 9]);
  assert.equal(typed.worked, 8, "one step from the easiest");
  assert.equal(work({ hand: { base: 0, challenge: 1 } }, heroes(4)).difficulty?.name, "Step 5");
});

t("nothing is rolled on until someone goes, and until what was met has a worth or a hand says the danger", () => {
  assert.equal(work({}, heroes()).modifier, null);
  const unknown = { foes: [met(3, null)] };
  assert.equal(work(unknown, heroes(4)).modifier, null);
  assert.equal(typeof work({ ...unknown, hand: { level: 1, challenge: 0 } }, heroes(4)).modifier, "number");
  assert.equal(work({ foes: [met(3, 10), met(1, null)] }, heroes(4)).modifier, null, "a leader with no figure is not passed over in silence");
});

t("every total of the dice is counted once, and what cannot be counted has no odds", () => {
  assert.deepEqual(chancesOf("1d2 + 1d3-1"), { ways: 6, totals: new Map([[1, 1], [2, 2], [3, 2], [4, 1]]) });
  assert.deepEqual([chancesOf("2d6kh1"), chancesOf(""), chancesOf("1d6*2")], [null, null, null]);
  const bands = /** @type {never} */ ([{ id: "low", min: null, max: 2 }, { id: "high", min: 3, max: null }]);
  assert.deepEqual(oddsOf(bands, "1d4", 1), { ways: 4, counts: new Map([["low", 1], ["high", 3]]) });
  assert.equal(oddsOf(bands, "1d4", null).ways, 0);
});

t("wounds grow with an expedition and never pass the people in it", () => {
  assert.deepEqual([hurtFor(3, 12, FIGURES), hurtFor(9, 6, FIGURES), hurtFor(-1, 6, FIGURES), hurtFor(2, 6, {})], [7, 6, 0, 2]);
});

t("a platoon's fallen are counted up and those who stand again down, and none do after a poor result", () => {
  const unit = /** @type {never} */ (platoon({ men: 21 }));
  assert.deepEqual([lossOf(unit, "fair", true, FIGURES), lossOf(unit, "fair", false, FIGURES), lossOf(unit, "dreadful", true, FIGURES), lossOf(unit, "catastrophic", false, FIGURES)], [{ fell: 9, back: 4 }, { fell: 1, back: 0 }, { fell: 9, back: 0 }, { fell: 21, back: 0 }]);
  assert.deepEqual(lossOf(/** @type {never} */ (platoon({ men: null })), "fair", true, FIGURES), { fell: null, back: null });
});

t("only a lair holds treasure, by the result's share, and everyone's death wins nothing", () => {
  const won = (/** @type {Over} */ over) => spoilsOf(TABLES, /** @type {never} */ ({ outcome: { id: "good", share: 150 }, worth: 100, level: 1, lair: true, ...over }));
  assert.deepEqual([won({}).gp, won({}).rolls, won({}).letter], [600, 1, "Q"]);
  assert.deepEqual([won({ lair: false }).gp, won({ outcome: { id: "catastrophic", share: null } }).xp, won({ outcome: { id: "catastrophic", share: null } }).gp], [0, 0, 0]);
  assert.deepEqual([won({ coin: 900 }).gp, won({ coin: 900 }).rolls], [900, 2], "a typed sum is what the magic is thrown for");
});

t("each trooper learns by the creatures' level against the expedition's", () => {
  assert.deepEqual([trooperXp(2, 3, FIGURES), trooperXp(null, 3, FIGURES), trooperXp(2, 0, FIGURES)], [7, null, null]);
});

t("hirelings sent alone each take a full share, and so does whoever sent them", () => {
  const sent = (/** @type {(string | null)[]} */ ...employers) => fullShares(heroes(...employers.map((employer) => ({ level: 2, employer }))));
  assert.deepEqual(sent("a", "a", "b"), { employers: ["a", "b"], shares: 5 });
  assert.deepEqual([sent("a", null), sent()], [null, null]);
});

console.log(`fight: ${passed} assertions passed`);
