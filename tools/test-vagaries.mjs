// @ts-check
/**
 * The vagaries (JJ 111-117): when each kind is thrown, what a result leaves in
 * force and for how long, and what a foray's do round by round
 * (`scripts/domains/vagary-logic.mjs`, `foray-logic.mjs`), and how the page's
 * rows become the table (`transforms/vagaries.mjs`). Every name and figure
 * below is INVENTED; the real ones arrive through the importer.
 */
import assert from "node:assert/strict";
import { actsIn, courseOf, holdsOf, setupOf, strikeAt, strikes } from "../scripts/domains/foray-logic.mjs";
import { awaitsRoll, bandAt, beyond, deadly, effectsIn, figureOf, joined, kept, lastingOf, nearest, nextThrow, over, spent, throwsBetween, tierOf, totalOf, unitSize } from "../scripts/domains/vagary-logic.mjs";
import { assembleVagaries } from "../scripts/importer/transforms/vagaries.mjs";
import { passed, test as t, testAsync } from "./suite.mjs";

/** Dice that always come to the number of their count. */
const flat = (/** @type {string} */ formula) => Promise.resolve(Number.parseInt(formula, 10));
const force = (/** @type {object} */ fields) => /** @type {import("../scripts/domains/vagary-logic.mjs").Force} */ ({ id: "f", kind: "war", does: "", name: "Rain of Frogs", from: 0, until: null, note: "", effects: {}, then: null, ...fields });
const WEEK = 7;
const GRACE = 40;

t("a roll past either end of the table takes the end it passed, and a siege keeps the worse of two", () => {
  const rows = [{ min: 1, max: 30, id: "low" }, { min: 31, max: 100, id: "high" }];
  assert.deepEqual([-8, 30, 31, 140].map((total) => bandAt(rows, total)?.id), ["low", "low", "high", "high"]);
  assert.deepEqual([beyond(rows, 101), beyond(rows, 100), beyond(rows, 0), beyond(rows, null), beyond([], 5)], ["best", null, "worst", null, null]);
  assert.equal(bandAt([], 5), null);
  assert.deepEqual([kept([70, 12], "worse"), kept([70, 12], "better"), kept([70], null)], [12, 70, 70]);
});

t("an army on campaign is thrown for a week after its grace, one in a siege a week after it began, one at home never", () => {
  const at = (/** @type {"garrison" | "campaign" | "besieged"} */ where, /** @type {number} */ now, /** @type {number | null} */ since = 0) => nextThrow({ where, since }, { now, week: WEEK, grace: GRACE });
  assert.deepEqual([at("campaign", 0), at("campaign", 47), at("besieged", 0), at("garrison", 0), at("campaign", 0, null)], [47, 54, 7, null, null]);
});

t("each week the clock passes owes one throw, however far it moves at once", () => {
  const owed = (/** @type {number} */ from, /** @type {number} */ to) => throwsBetween({ where: "campaign", since: 0 }, { from, to, week: WEEK, grace: GRACE }).length;
  assert.deepEqual([owed(0, 46), owed(0, 47), owed(46, 47), owed(47, 53), owed(47, 61), owed(0, 61)], [0, 1, 1, 0, 2, 3]);
  let single = 0;
  for (let day = 0; day < 61; day += 1) single += owed(day, day + 1);
  assert.equal(single, owed(0, 61), "a day at a time comes to the same");
});

await testAsync("a figure is read, thrown for or taken away, and blank where it is not imported", async () => {
  const figures = { step: 30, dice: "4d6", lost: 5 };
  assert.deepEqual([await figureOf("step", figures, flat), await figureOf("dice", figures, flat), await figureOf({ dice: "dice", times: "step" }, figures, flat), await figureOf({ minus: "lost" }, figures, flat), await figureOf("absent", figures, flat), await figureOf({ minus: "absent" }, figures, flat)], [30, 4, 120, -5, null, null]);
});

t("profiteers last by the kind of vagary, and a result that ends as it comes leaves nothing", () => {
  assert.notEqual(lastingOf("recruitment", "profiteers")?.span, null);
  assert.equal(lastingOf("war", "profiteers")?.span, null);
  assert.deepEqual([lastingOf("war", "quiet"), lastingOf("recruitment", "brigands")], [null, null]);
});

t("what is in force adds up, a factor multiplies, and what is over counts no more", () => {
  const rows = [force({ effects: { morale: 2, mercenaryCrop: 3 } }), force({ effects: { morale: -5, mercenaryCrop: 4 }, until: 20 }), force({ effects: { morale: null } })];
  assert.deepEqual([totalOf(effectsIn(rows, 10), "morale"), totalOf(effectsIn(rows, 10), "mercenaryCrop")], [-3, 12]);
  assert.deepEqual([totalOf(effectsIn(rows, 20), "morale"), totalOf([], "mercenaryCrop"), totalOf([], "morale")], [2, 1, 0]);
  assert.equal(over(rows, 20).length, 1);
});

t("a long move of the clock dates each throw to the week it fell due", () => {
  assert.deepEqual(throwsBetween({ where: "campaign", since: 0 }, { from: 0, to: 63, week: WEEK, grace: GRACE }), [47, 54, 61]);
});

t("a week already thrown for is not owed again when the clock is set back and moved on", () => {
  const owed = (/** @type {number | null} */ thrownTo, /** @type {number} */ to) => throwsBetween({ where: "besieged", since: 0, thrownTo }, { from: 0, to, week: WEEK, grace: GRACE });
  assert.deepEqual([owed(null, 7), owed(7, 7), owed(7, 21), owed(14, 14)], [[7], [], [14, 21], []]);
  assert.equal(nextThrow({ where: "besieged", since: 0, thrownTo: 14 }, { now: 3, week: WEEK, grace: GRACE }), 21);
});

t("an omen waits for the next roll after its week is up, and is spent by it", () => {
  const omen = force({ effects: { morale: 2, nextRoll: 30 }, until: 7 });
  assert.deepEqual([awaitsRoll(omen), awaitsRoll(spent(omen)), spent(omen).effects], [true, false, { morale: 2 }]);
});

t("bad weather that returns while it lasts runs on longer, and any other vagary stands beside the first", () => {
  const storm = (/** @type {number} */ from, /** @type {number} */ until) => force({ does: "badWeather", from, until });
  assert.deepEqual(joined([storm(0, 14)], [storm(7, 28)]).map(({ until }) => until), [35]);
  assert.deepEqual([joined([storm(0, 7)], [storm(7, 28)]).length, joined([force({ does: "goodOmen", until: 9 })], [force({ does: "goodOmen", from: 7, until: 14 })]).length], [2, 2]);
  assert.notDeepEqual(lastingOf("war", "badWeather")?.span, lastingOf("war", "goodWeather")?.span);
});

t("the realm sizes a unit, and the realm nearest in size comes first", () => {
  assert.deepEqual([tierOf("empire"), tierOf("principality"), tierOf("barony"), tierOf("")], ["Kingdom", "Duchy", "County", "County"]);
  assert.deepEqual([unitSize({ footDuchy: 77 }, "Duchy", false), unitSize({ footDuchy: 77 }, "Duchy", true)], [77, null]);
  assert.deepEqual(nearest([{ families: 900 }, { families: 90 }, { families: 140 }], 120).map(({ families }) => families), [140, 90, 900]);
});

t("a sickness kills on the lowest die or by missing the save far enough", () => {
  assert.deepEqual([deadly({ natural: 1, total: 9, target: 10 }, 5), deadly({ natural: 5, total: 5, target: 10 }, 5), deadly({ natural: 6, total: 6, target: 10 }, 5), deadly({ natural: 3, total: 3, target: 15 }, undefined)], [true, true, false, false]);
});

const FIGURES = { standardStake: 3, ambushDistance: 0.25, ambushSurprise: -7, stoneRound: "3d9", stoneTarget: 13, stoneDamage: "5d5", arrowTarget: 6, culminationRounds: 4, culminationHd: 11, monsterRound: "2d9", monsterHd: 8, pilesMorale: -6, heightAttack: 5, fireDamage: "9d2" };

t("the vagaries of a foray set it up once each, however often one comes", () => {
  assert.deepEqual(setupOf(["standards", "standards", "ambush"], FIGURES), { stake: 3, distance: 0.25, surprise: -7 });
  assert.deepEqual([setupOf(["mud"], FIGURES), setupOf(["standards"], {})], [{ stake: 1, distance: 1, surprise: 0 }, { stake: 1, distance: 1, surprise: 0 }]);
  assert.deepEqual([holdsOf("piles", FIGURES), holdsOf("height", FIGURES), holdsOf("mud", FIGURES)], [{ morale: -6, attack: 0 }, { morale: 0, attack: 5 }, { morale: 0, attack: 0 }]);
});

await testAsync("each acts in its own rounds, counted from the round the fight follows it", async () => {
  const rounds = async (/** @type {string} */ does, start = 1) => {
    const row = { id: "r", does, name: "", start, course: await courseOf(does, 2, FIGURES, flat), morale: 0, attack: 0, side: /** @type {const} */ ("") };
    return [1, 2, 3, 4, 5, 6, 7].filter((round) => actsIn(row, round));
  };
  assert.deepEqual([await rounds("bombardment"), await rounds("monsters"), await rounds("culmination"), await rounds("fire"), await rounds("mud")], [[4], [3], [1, 2, 3, 4], [1, 2, 3, 4, 5, 6, 7], []]);
  assert.deepEqual([await rounds("monsters", 4), await rounds("fire", 5), await rounds("arrows")], [[6], [5, 6, 7], []], "arrows have no round where the figure is not imported");
  assert.deepEqual([(await courseOf("monsters", 2.5, FIGURES, flat))?.hd, (await courseOf("deserters", 2, FIGURES, flat))?.hd], [20, null]);
});

t("a volley is thrown against armor, a stone is not, and fire throws nothing", () => {
  assert.deepEqual(strikeAt("arrow", { ...FIGURES, arrowDamage: "2d2" }, 4), { throws: true, target: 10, damage: "2d2" });
  assert.deepEqual(strikeAt("stone", FIGURES, 4), { throws: true, target: 13, damage: "5d5" });
  assert.deepEqual(strikeAt("fire", FIGURES, 4), { throws: false, target: null, damage: "9d2" });
  assert.deepEqual([strikes(1, -3), strikes(20, 34), strikes(12, 13), strikes(13, 13)], [false, true, false, true]);
});

t("the page's rows become entries that know what they do by their place", () => {
  const { battle, diseases, figures } = assembleVagaries({
    battleGrid: { entry1: { label: "1-9", words: "Frogs: They rain." }, entry2: { label: "10", words: "Toads: They do not." } },
    diseaseGrid: { entry1: { label: "1-40", name: "The Hums", bonus: "+3", lasts: "2d3 days", dies: "Fails by 4+" } },
    foraySaid: { a: "double", b: "one-half", c: "1d4", d: 6 },
  });
  const { rows } = /** @type {{rows: {name: string, min: number, max: number, text: string, does: string}[]}} */ (battle);
  assert.deepEqual(rows.map(({ name, min, max, does }) => [name, min, max, does]), [["Frogs", 1, 9, "ambush"], ["Toads", 10, 10, "standards"]]);
  assert.deepEqual(/** @type {{rows: object[]}} */ (diseases).rows, [{ id: "thehums", name: "The Hums", min: 1, max: 40, bonus: 3, lasts: "2d3", unit: "day", diesBy: 4 }]);
  assert.equal(/** @type {{c?: string}} */ (figures).c, "1d4");
});

console.log(`vagaries: ${passed} assertions passed`);
