// @ts-check
/**
 * Hired troops by rule, over invented tables: training and inspecting them (RR
 * 114, 431), veterans and elite troops (RR 430, 434, 316), slaves (JJ 409-410)
 * and a month's living expenses (RR 173). Every figure is INVENTED; the real
 * ones arrive through the importer.
 */
import assert from "node:assert/strict";
import * as tables from "../scripts/lib/tables.mjs";
import { eliteAddition, kindOptions, lineLimit, serviceFigures, trainableTypes, veteranCeiling, veteranFits } from "../scripts/henchmen/rules/troops.mjs";
import { inspectionFigures, qualifying, trainingFigures, trainingProblems } from "../scripts/henchmen/rules/training.mjs";
import { everydayLiving, levelOfSpending, lineFigures, monthFigures } from "../scripts/henchmen/rules/living-expenses.mjs";
import { commonSlave, slaveLoyalty, slaveUpkeep } from "../scripts/henchmen/rules/slavery.mjs";
import { passed, test as t } from "./suite.mjs";

globalThis.acksExtras = { lib: { tables } };

const wages = {
  mercenaryWages: { rows: [{ type: "bowman", wages: { man: 20 }, morale: 1 }, { type: "slinger", wages: { man: 4 }, morale: 0 }] },
  humanTroopsVeteran: { rows: [{ key: "vb", type: "bowman", wage: 33, morale: 3 }] },
  veteranShare: { share: 40 },
  eliteTroops: { wageExtra: 2, wageEvery: 5, wageMin: 3 },
  eliteMarines: { share: 10, wageExtra: 7 },
  manualOfArms: { lightRanks: 3, heavyRanks: 5, capacity: 30, inspectTurns: 2, inspectPer: 25, inspectBonus: 4, inspectLasts: 3, inspectUnit: "day" },
  conscriptPool: { pool: 200 },
  conscriptShares: { rows: [{ type: "bowman", human: 50 }] },
  troopTraining: { rows: [{ type: "bowman", timeValue: 4, timeUnit: "month", training: 11, equipment: 6 }, { type: "slinger", timeValue: 1, timeUnit: "month", training: 5 }] },
};

t("with nothing imported every figure is unknown", () => {
  tables.resetTables();
  assert.deepEqual([trainableTypes({ ranks: 9 }), veteranCeiling(100), inspectionFigures(50), trainingFigures("bowman", 3), slaveUpkeep(), commonSlave("laborer")], [null, null, null, null, null, null]);
});

tables.registerTable({ id: "wages", tables: wages }, { priority: tables.PRIORITY.WORLD });
tables.registerTable({
  id: "slavery",
  tables: { commonSlaves: { laborerCost: 9, laborerUpkeep: 2, laborerLoyalty: -5 }, soldierRules: { upkeep: 4, ogreUpkeep: 13 }, slaveLoyalty: { enslavedAsAdult: -6, trainerBonus: 2 } },
}, { priority: tables.PRIORITY.WORLD });

t("ranks open the light and heavy troops, and riding and shooting the rest", () => {
  const types = (/** @type {number} */ ranks, riding = false, missile = false) => trainableTypes({ ranks, riding, missile });
  assert.deepEqual(types(2, true, true), []);
  assert.deepEqual(types(3), ["lightInfantry", "slinger"]);
  assert.deepEqual(types(3, true), ["lightInfantry", "slinger", "lightCavalry"]);
  assert.deepEqual(types(3, true, true), ["lightInfantry", "slinger", "bowman", "crossbowman", "longbowman", "lightCavalry", "horseArcher"]);
  assert.deepEqual(types(5), ["lightInfantry", "slinger", "heavyInfantry"], "no horse, no cavalry");
  assert.deepEqual(types(5, true), ["lightInfantry", "slinger", "lightCavalry", "heavyInfantry", "mediumCavalry", "heavyCavalry"]);
  assert.equal(types(5, true, true)?.includes("cataphractCavalry"), true);
});

t("a batch costs each body its training and gear, and holds to who qualifies and who trains", () => {
  assert.deepEqual(trainingFigures("bowman", 3), { time: { value: 4, unit: "month" }, training: 33, equipment: 18, total: 51, unread: [] });
  assert.deepEqual([trainingFigures("slinger", 3)?.total, trainingFigures("slinger", 3)?.unread], [null, ["equipment"]], "a blank cost is not free");
  assert.equal(qualifying("bowman", { current: 42 }), 10);
  assert.equal(qualifying("bowman", { current: 32, trained: { bowman: 7, slinger: 3 } }), 3, "the share is of the whole levy, less those already trained");
  const problems = (/** @type {object} */ batch) => trainingProblems({ count: 5, movable: 9, qualifying: 9, room: 9, figures: { unread: [] }, ...batch });
  assert.deepEqual([problems({}), problems({ count: 10 }), problems({ qualifying: null, room: null, figures: null })], [[], ["count", "shares", "capacity"], ["shares-unread", "capacity-unread", "figures-unread"]]);
});

t("an inspection takes its turns for each group, a part group whole", () => {
  assert.deepEqual([25, 26].map((bodies) => inspectionFigures(bodies)?.turns), [2, 4]);
  assert.deepEqual(inspectionFigures(1), { turns: 2, bonus: 4, lasts: { value: 3, unit: "day" } });
});

t("only a share of the hired humans may be veterans, and a Player's order stops there", () => {
  assert.deepEqual([veteranCeiling(10), veteranCeiling(12)], [4, 4]);
  assert.deepEqual([4, 5].map((addVeterans) => veteranFits({ humans: 0, veterans: 0, addHumans: 10, addVeterans })), [true, false]);
  const line = { cap: 30, rowOthers: 5, allOthers: 9, otherVeterans: 0, kind: "veteran", humans: 0, veterans: 0 };
  assert.deepEqual([lineLimit({ ...line, judge: false }), lineLimit({ ...line, judge: true })], [6, 25]);
  assert.deepEqual(kindOptions("bowman", { judge: false }).map(({ kind }) => kind), ["regular", "veteran"]);
});

t("a veteran is paid by his own row, an elite troop his type's wage and more", () => {
  const paid = (/** @type {Parameters<typeof serviceFigures>[0]} */ service) => {
    const said = serviceFigures(service);
    return [said?.each, said?.morale, said?.reason];
  };
  assert.deepEqual(paid({ type: "bowman" }), [20, 1, ""]);
  assert.deepEqual(paid({ type: "bowman", veteran: true }), [33, 3, ""]);
  assert.deepEqual(paid({ type: "bowman", special: "elite" }), [28, 1, ""]);
  assert.deepEqual(paid({ type: "bowman", special: "eliteMarine" }), [27, 1, ""]);
  assert.deepEqual(paid({ type: "slinger", veteran: true }), [null, null, "noRow"], "never the regular wage in its place");
  assert.equal(eliteAddition(4, wages.eliteTroops), 3, "the least addition holds");
});

t("a slave's cost, upkeep and loyalty are read by kind", () => {
  assert.deepEqual(commonSlave("laborer"), { type: "laborer", cost: 9, upkeep: 2, baseLoyalty: -5, constructionSpPerDay: undefined, perPeasantFamily: undefined });
  assert.equal(commonSlave("household"), null);
  assert.deepEqual([slaveUpkeep(), slaveUpkeep("ogre")], [4, 13]);
  assert.deepEqual([slaveLoyalty(), slaveLoyalty({ enslavedAsAdult: false, servingTrainer: true }), slaveLoyalty({ enslavedAsAdult: false })], [-6, 2, 0]);
});

/** @type {[number, number][]} */
const LADDER = [[1, 10], [2, 40], [3, 100]];
/** @type {(over: Partial<import("../scripts/henchmen/rules/living-expenses.mjs").ExpenseLine>) => import("../scripts/henchmen/rules/living-expenses.mjs").ExpenseLine} */
const line = (over) => ({ name: "", kind: "other", count: 1, each: 0, value: null, monthly: false, purse: "settle", ...over });

t("an expense counts what it cost, a home the rent it is worth, and horses only so many a level", () => {
  const printed = { share: 0.5, rentDivisor: 20, horses: 2, dogs: 3 };
  assert.deepEqual(lineFigures(line({ kind: "home", each: null, value: 600, purse: "none" }), 2, printed), { each: 30, counted: 1, amount: 30, coin: 0, standing: true });
  assert.deepEqual(lineFigures(line({ kind: "stable", count: 7, each: 5 }), 2, printed), { each: 5, counted: 4, amount: 20, coin: 35, standing: false }, "all are paid for");
});

t("a month under the wage of the level makes it seem lower, and no one expense counts past its share", () => {
  assert.deepEqual([9, 40, 99, 5000].map((spent) => levelOfSpending(spent, LADDER)), [1, 2, 2, 3]);
  assert.equal(everydayLiving([30], 100, 0.5), 70, "the rest is everyday living");
  const month = (/** @type {import("../scripts/henchmen/rules/living-expenses.mjs").LivingEdits} */ edits = {}) => monthFigures({ lines: [{ amount: 30, coin: 30, standing: false }], level: 3, ladder: LADDER, share: 0.5, edits });
  assert.deepEqual([month().expected, month().everyday, month().seen], [100, 70, 3]);
  assert.equal(month({ everyday: 20 }).seen, 2);
  const lopsided = monthFigures({ lines: [{ amount: 100, coin: 100, standing: false }], level: 3, ladder: LADDER, share: 0.5, edits: { everyday: 0 } });
  assert.deepEqual([lopsided.most, lopsided.counted, lopsided.seen], [50, 50, 2], "one great expense counts for half");
});

console.log(`\n${passed} passed`);
