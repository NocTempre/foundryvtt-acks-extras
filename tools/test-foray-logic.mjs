// @ts-check
/**
 * A dungeon or a wilderness encounter settled by one roll
 * (`scripts/formation/foray-logic.mjs`, JJ 275-286). Every table, creature and
 * figure below is INVENTED; the real ones arrive through the importer.
 */
import assert from "node:assert/strict";
import { dangerOf, fallen, facedToday, homeWith, mostParts, outcomeAt, restocked, wonBy, workForay, woundsFor } from "../scripts/formation/foray-logic.mjs";
import { passed, test as t } from "./suite.mjs";

const FIGURES = {
  partyMin: 4, expeditionBy: 5, rearLevels: 1, offTable: 10, unknownMost: 0, scoutMost: 0, scoutShare: 0.5, againPenalty: 2, moreEvery: 3, moreStep: -1,
  quotientBy: 3, quotientTimes: 1, leaderLevel: 4, armyBy: 2, humanLevel: 1, armyMost: 3, wearyPenalty: 1, laterPenalty: 1, splitPenalty: 1, splitFrom: 4, splitLeast: 2,
  scalingBy: 5, unitRound: 0.25, someFrom: 9, someBonus: 1, manyFrom: 12, manyBonus: 2, lairTimes: 4, partialShare: 0.25, hirelingGp: 0.5, hirelingXp: 0.2,
};
const step = (/** @type {number} */ n) => ({ name: `Step ${n}`, modifier: 12 - n * 4 });
const TABLES = /** @type {never} */ ({
  figures: FIGURES,
  // From the hardest column to the easiest.
  steps: [6, 5, 4, 3, 2, 1, 0].map(step),
  strengths: [
    { level: 1, s1: "", s2: "1", s3: "2", s4: "3-4", s5: "5", s6: "6", s7: "7" },
    { level: 2, s1: "1", s2: "2", s3: "3", s4: "4-5", s5: "6", s6: "7", s7: "8-9" },
  ],
  attempts: [{ min: 1, max: 1, step: 1 }, { min: 2, max: 4, step: 0 }],
  levels: [{ level: 1, monsterMin: 0, divisor: 50, xp: 30, gp: 70, magicGp: 400, letter: "Q" }, { level: 2, monsterMin: 40, divisor: 200, xp: 90, gp: 200, magicGp: 800, letter: "R" }],
  quotients: [{ max: 1, step: 2 }, { max: 3, step: 0 }],
});
const base = { kind: "dungeon", level: 1, left: 8, total: 8, attempt: 3, bare: 0, cleared: 0, gp: 0, xp: 0, weary: 0, situational: 0, units: [], challenge: null, xpEach: null, xpTotal: null, unknown: false, edits: { strength: null, steps: null, modifier: null } };
const row = (/** @type {Record<string, unknown>} */ over = {}) => /** @type {never} */ ({ ...base, ...over });
const company = (/** @type {number[]} */ ...levels) => /** @type {never} */ (levels.map((level) => ({ level })));
const work = (/** @type {Record<string, unknown>} */ over, /** @type {number[]} */ levels, { today = { tried: 0, forays: 0 }, scouting = false } = {}) => workForay(TABLES, row(over), { members: company(...levels), today, scouting });

t("a party's strength is its mean level, never over fewer than the least party", () => {
  assert.deepEqual([work({}, [3, 3, 4, 4]).strength, work({}, [6, 6]).strength, work({}, [4, 4, 4, 4, 4, 1]).strength], [4, 3, 4]);
});

t("more encounters at once, and further forays in a day, make the roll harder", () => {
  const steps = (/** @type {number} */ attempt, today = { tried: 0, forays: 0 }) => work({ attempt }, [3, 3, 4, 4], { today }).shift;
  assert.deepEqual([steps(1), steps(3), steps(5), steps(8)], [1, 0, -1, -2]);
  assert.equal(steps(2, { tried: 3, forays: 1 }), -3, "the day's encounters add up, and each foray before costs its own");
});

t("a dungeon of unknown size gives no easier step, and scouting faces a share of the whole", () => {
  assert.deepEqual([work({ attempt: 1 }, [3, 3, 4, 4]).shift, work({ attempt: 1, unknown: true }, [3, 3, 4, 4]).shift], [1, 0]);
  const scout = work({ attempt: 1, left: 2 }, [3, 3, 4, 4], { scouting: true });
  assert.deepEqual([scout.count, scout.shift], [4, 0]);
});

t("a party too strong or too weak for a level's row moves by rows and columns", () => {
  assert.deepEqual([work({}, [4, 4, 4, 4]).column, work({}, [9, 9, 9, 9]).column, work({ level: 2, attempt: 3 }, [9, 9, 9, 9]).column], [3, 7, 6]);
  assert.equal(work({}, [9, 9, 9, 9]).difficulty?.name, "Step 0", "nothing is easier than the easiest");
  const hard = work({ edits: { strength: null, steps: -5, modifier: null } }, [4, 4, 4, 4]);
  assert.deepEqual([hard.difficulty?.off, hard.modifier], [2, -12 - 20], "each step past the hardest costs again");
});

t("a wilderness encounter's challenge follows its experience value", () => {
  const danger = (/** @type {number} */ xpEach, /** @type {number} */ xpTotal) => dangerOf(TABLES, row({ kind: "wilderness", level: null, xpEach, xpTotal }));
  assert.deepEqual([danger(10, 40), danger(10, 150), danger(10, 490), danger(60, 400)], [{ level: 1, challenge: 2 }, { level: 1, challenge: 0 }, { level: 1, challenge: -3 }, { level: 2, challenge: 0 }]);
});

t("an expedition's strength is its levels shared out, and its army eases the danger up to a limit", () => {
  const wild = { kind: "wilderness", xpEach: 10, xpTotal: 490, level: null };
  assert.equal(work(wild, [4, 4, 4, 1, 1]).strength, 2);
  const army = (/** @type {number} */ br, /** @type {number} */ xpEach) => work({ ...wild, xpEach, xpTotal: 490, units: [{ br, strength: 100 }] }, [4, 4, 4]).moved.find((part) => part.key === "army")?.value;
  assert.deepEqual([army(2, 10), army(20, 10), army(2, 60)], [2, 6, 1], "halved for each level the monsters stand above the troops");
  const led = work({ ...wild, units: [{ br: 1, strength: 100 }, { br: 5, strength: 50 }, { br: 2, strength: 100 }] }, [4, 4, 1]).units;
  assert.deepEqual(led.map((unit) => unit.br), [5, 2], "only as many units as there are leaders, the best first");
  const worth = (/** @type {number} */ br, /** @type {number} */ strength) => work({ ...wild, units: [{ br, strength }] }, [4, 4, 4]).units[0]?.worth;
  assert.deepEqual([worth(3, 30), worth(3, 10), worth(1.2, 100)], [1, 0.5, 1.2], "a unit under strength is worth its share, rounded up to the imported step");
});

t("a day's rest missed and an encounter faced piecemeal each cost steps", () => {
  const wild = work({ kind: "wilderness", level: 1, challenge: -6, weary: 2, split: 2 }, [4, 4, 4]);
  assert.deepEqual(Object.fromEntries(wild.moved.map((part) => [part.key, part.value])), { challenge: -3, weary: -2, split: -2 });
  assert.deepEqual([mostParts(-6, FIGURES), mostParts(-3, FIGURES)], [3, 1]);
});

t("wounds grow with an expedition and never pass the people in it", () => {
  assert.deepEqual([woundsFor("wilderness", 3, 12, FIGURES), woundsFor("dungeon", 3, 12, FIGURES), woundsFor("wilderness", 9, 6, FIGURES), woundsFor("dungeon", -1, 6, FIGURES)], [7, 3, 6, 0]);
});

t("nobody is wounded twice, and the rear is safe while troops stand before it", () => {
  const people = [{ id: "a", rear: true, unit: false }, { id: "b", rear: false, unit: true }];
  assert.deepEqual(fallen(/** @type {never} */ (people), 1, () => 0), [people[1]]);
  assert.equal(fallen(/** @type {never} */ (people), 5, () => 0).length, 2);
});

t("a foray wins the treasure its outcome allows, none if all is lost, and none for a lair without one", () => {
  const won = (/** @type {Record<string, unknown>} */ over, /** @type {{id: string, share: number}} */ outcome) => wonBy(TABLES, row(over), /** @type {never} */ ({ level: 1, count: 2, outcome }));
  assert.deepEqual(won({}, { id: "fair", share: 50 }), { cleared: 2, bare: 0, xp: 60, gp: 70 });
  assert.deepEqual(won({}, { id: "catastrophic", share: 0 }).cleared, 0);
  assert.deepEqual([won({ kind: "wilderness", xpTotal: 100, lair: true }, { id: "good", share: 100 }).gp, won({ kind: "wilderness", xpTotal: 100, lair: false }, { id: "good", share: 100 }).gp], [400, 0]);
  assert.equal(outcomeAt(/** @type {never} */ ([{ max: 4, id: "bad" }, { min: 5, id: "good" }]), 9)?.id, "good");
});

t("a cleared dungeon pays in full, a part of one its share, and hired hands keep theirs", () => {
  const home = (/** @type {Record<string, unknown>} */ over) => homeWith(TABLES, row({ gp: 1000, xp: 500, ...over }));
  assert.deepEqual([home({ left: 0, cleared: 8 }).gp, home({ left: 3, cleared: 5 }).gp], [1000, 250]);
  assert.deepEqual([home({ left: 0, cleared: 8 }).rolls, home({ left: 3, cleared: 5 }).rolls], [2, 0]);
  const hired = home({ left: 0, cleared: 8, hired: true });
  assert.deepEqual([hired.kept, hired.sent, hired.xp], [500, 500, 100]);
});

t("a dungeon left alone fills again, up to what it first held", () => {
  assert.deepEqual([restocked(row({ left: 2 }), [1, 2]), restocked(row({ left: 6 }), [4, 4])], [{ left: 5, bare: 3, came: 3 }, { left: 8, bare: 2, came: 2 }]);
  const rows = /** @type {never} */ ([{ partyId: "p", kind: "dungeon", lastAt: 5, todayTried: 3, todayForays: 1 }, { partyId: "q", kind: "dungeon", lastAt: 5, todayTried: 9, todayForays: 4 }]);
  assert.deepEqual(facedToday(rows, row({ partyId: "p" }), () => true), { tried: 3, forays: 1 });
});

console.log(`foray: ${passed} assertions passed`);
