/**
 * The monster load rule and default attribute score: the rule as the tables
 * hold it and as a monster actor stores it, the score read from the registered
 * `monsters` document, null where nothing was imported, a Judge's override
 * winning, and the standing a load takes against them. Every figure is
 * invented fixture data.
 *
 * Run: npm test
 */
import assert from "node:assert/strict";
import { LOAD_DOC, MONSTER_LOAD_FLAG, loadFigureFromTables, loadRule, defaultScore, loadRuleCite, loadStanding } from "../scripts/lib/load-rule.mjs";
import { PRIORITY, registerTable, resetTables } from "../scripts/lib/tables.mjs";

const register = (tables, priority = PRIORITY.WORLD) => registerTable({ id: LOAD_DOC, source: { pages: "XX 1" }, tables }, { priority });

// Nothing imported: no table to read, and a monster that stores no rule reads as none.
resetTables();
const bare = { flags: {} };
assert.deepEqual(loadRule(bare), { maxMultiple: null, speedShare: null }, "an actor storing none has no load rule");
assert.equal(defaultScore(), null, "no document, no default score");
assert.equal(loadRuleCite(bare), null, "and no page");

// The tables: the rule as the figure stores it, and the page.
register({ loadRule: { maxMultiple: 3, speedShare: 0.25 }, defaultScore: { score: 7 } });
const stored = loadFigureFromTables();
assert.deepEqual(stored, { maxMultiple: 3, speedShare: 0.25, cite: "XX 1" });
assert.equal(defaultScore(), 7, "the default score is read from the table");

// A monster reads the rule it stores, and never the table.
const monster = { flags: { "acks-extras": { [MONSTER_LOAD_FLAG]: stored } } };
resetTables();
assert.deepEqual(loadRule(monster), { maxMultiple: 3, speedShare: 0.25 }, "the stored rule answers with no table in hand");
assert.equal(loadRuleCite(monster), "XX 1");
assert.equal(defaultScore(), null, "the default score is a window read: no table, no score");

// A figure no load or score can follow reads as not imported.
resetTables();
register({ loadRule: { maxMultiple: 1, speedShare: 1 }, defaultScore: { score: 7.5 } });
assert.deepEqual(loadFigureFromTables(), { maxMultiple: null, speedShare: null, cite: "XX 1" }, "a multiple at one and a share of all are no figures");
assert.equal(defaultScore(), null, "a fractional score is no score");
resetTables();
register({ loadRule: { maxMultiple: "x" }, defaultScore: { score: 0 } });
assert.deepEqual(loadFigureFromTables(), { maxMultiple: null, speedShare: null, cite: "XX 1" });
assert.equal(defaultScore(), null);
resetTables();
register({ loadRule: { __missing: true }, defaultScore: { __missing: true } });
assert.deepEqual(loadFigureFromTables(), { maxMultiple: null, speedShare: null, cite: "XX 1" }, "a missing-row placeholder answers nothing");
assert.equal(defaultScore(), null);

// A Judge's override layer wins outright.
resetTables();
register({ loadRule: { maxMultiple: 3, speedShare: 0.25 }, defaultScore: { score: 7 } });
register({ loadRule: { maxMultiple: 5, speedShare: 0.75 }, defaultScore: { score: 11 } }, PRIORITY.OVERRIDE);
assert.deepEqual(loadFigureFromTables(), { maxMultiple: 5, speedShare: 0.75, cite: null }, "an override has no page to point at");
assert.equal(defaultScore(), 11);
resetTables();

// The standing of a load.
assert.equal(loadStanding({ stone: 5, normal: 10, max: 30 }).state, "unencumbered");
assert.equal(loadStanding({ stone: 10, normal: 10, max: 30 }).state, "unencumbered", "the normal load itself is not past it");
assert.equal(loadStanding({ stone: 20, normal: 10, max: 30 }).state, "encumbered");
assert.equal(loadStanding({ stone: 31, normal: 10, max: 30 }).state, "overloaded");
assert.equal(loadStanding({ stone: 31, normal: 10, maxMultiple: 3 }).state, "overloaded", "the imported multiple stands in for a maximum");
assert.equal(loadStanding({ stone: 25, normal: 10, maxMultiple: 3 }).ceiling, 30);
assert.equal(loadStanding({ stone: 25, normal: 10, max: 12, maxMultiple: 3 }).ceiling, 12, "the creature's own maximum wins");
const unceilinged = loadStanding({ stone: 500, normal: 10 });
assert.equal(unceilinged.state, "encumbered", "with no ceiling a heavy load is encumbered, never overloaded");
assert.equal(unceilinged.ceiling, null);
assert.equal(unceilinged.denom, 500, "the bar scales to the larger of the two loads");
assert.equal(loadStanding({ stone: 0, normal: 0 }).denom, 1, "a zero bar still divides");

resetTables();
console.log("test-monster-load-rule: OK");
