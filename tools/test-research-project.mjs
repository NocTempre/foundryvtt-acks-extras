// @ts-check
/**
 * A magic research project worked through its days and its throw
 * (`scripts/magic/research-project.mjs`, RR 388-393). Every table, figure and
 * name below is INVENTED; the real ones arrive through the importer.
 */
import assert from "node:assert/strict";
import { PRIORITY, registerTable } from "../scripts/lib/tables.mjs";
import { chargeRefusal, creditDue, facilityGate, facilityVerdicts, progressOf, readRecord, throwPlan, throwResult } from "../scripts/magic/research-project.mjs";
import { readResearchTables, RESEARCH_DOC_ID } from "../scripts/magic/research-tables.mjs";
import { passed, test as t } from "./suite.mjs";

registerTable({
  id: RESEARCH_DOC_ID,
  source: { pages: "Invented 1" },
  tables: {
    researchLadder: { r0: { label: 3, rate: "40gp", throw: "17+", marked: false }, r1: { label: 6, rate: "100gp", throw: "9+", marked: false } },
    researchProse: { ancillaryFraction: "1/4 of it", autoFailBand: [1, 2], penalty: -2, penaltyMinimum: -1 },
    assistantProse: { managerLevel: 5, managerBase: 1, aidLevel: 3 },
    workshopProse: { minimum: 1000, step: 500, bonusStep: 2000, bonusSize: 1, bonusCap: 3 },
  },
}, { priority: PRIORITY.WORLD, source: "test" });

/** @typedef {{id: string, researcher: string, assistants: string[], posted: {day: number, pace: string}[], credited: {day: number, amount: number, by: string}[]}} Work */

const tables = readResearchTables();
const LEVELS = new Map([["Actor.mage", 6], ["Actor.pupil", 3], ["Actor.friend", 3], ["Actor.child", 1]]);
const levelOf = (/** @type {string} */ uuid) => LEVELS.get(uuid) ?? null;
const at = (/** @type {number} */ today, int = 0) => ({ today, tables, levelOf, intBonusOf: () => int });
const project = (/** @type {Record<string, unknown>} */ over = {}) => {
  const record = /** @type {{projects: Work[]}} */ (readRecord({ projects: [{ id: "p1", kind: "item", researcher: "Actor.mage", subject: { name: "Humming spoon" }, level: 2, costs: { material: 500, component: 500, research: 500 }, ...over }] }));
  const [read] = record.projects;
  assert.ok(read);
  return read;
};
const credit = (/** @type {Work} */ held, /** @type {number} */ today) => /** @type {{project: Work, credited: number}} */ (creditDue(/** @type {never} */ (held), at(today)));
const days = (/** @type {string} */ pace, /** @type {number[]} */ ...list) => list.map((day) => ({ day, pace }));
const part = (/** @type {string} */ fit, /** @type {number} */ gp) => /** @type {never} */ ({ uuid: `Item.${fit}`, qty: 1, fit, value: { gp } });
const planOf = (/** @type {Record<string, unknown>} */ over = {}, /** @type {Record<string, unknown>} */ ctx = {}) => throwPlan(/** @type {never} */ (project(over)), /** @type {never} */ ({ ...at(0, 2), ...ctx }));

t("a day's work adds the rate, a spare hour its share, and the project is done at its research cost", () => {
  const worked = credit(project({ posted: [...days("dedicated", 1, 2, 3, 4), ...days("ancillary", 5), ...days("both", 6)] }), 10);
  assert.deepEqual([worked.credited, worked.project.credited.map((row) => row.amount)], [6, [100, 100, 100, 100, 25, 125]]);
  assert.deepEqual([progressOf(/** @type {never} */ (worked.project), at(10)).creditedGp, progressOf(/** @type {never} */ (worked.project), at(10)).complete], [550, true]);
});

t("only a day that has passed counts, and none counts twice", () => {
  const first = credit(project({ posted: days("dedicated", 3, 4) }), 4);
  assert.deepEqual([first.credited, first.project.posted.length], [1, 1]);
  assert.equal(credit(first.project, 4).credited, 0);
  assert.equal(progressOf(/** @type {never} */ (first.project), at(4)).dueDays, 5);
});

t("assistants add their own rate, as many as the researcher can lead", () => {
  const crew = { assistants: ["Actor.child", "Actor.pupil", "Actor.friend"] };
  const seen = (/** @type {number} */ int) => {
    const now = progressOf(/** @type {never} */ (project(crew)), at(1, int));
    return [now.daily, now.people.map((/** @type {{why: string}} */ one) => one.why)];
  };
  assert.deepEqual(seen(0), [140, ["", "below", "", "over"]]);
  assert.deepEqual(seen(1), [180, ["", "below", "", ""]]);
});

t("the throw is the ladder's, harder by the effect's level, with Intellect and the workshop to help", () => {
  const plan = planOf({}, { verdicts: [{ bonus: 1 }] });
  assert.deepEqual([plan.target, plan.levelRaise, plan.modifier], [11, 2, 3]);
  assert.equal(planOf({ throw: { target: 5 } }).target, 5, "a typed target stands");
});

t("the wrong components cost the throw by their share and lose the formula", () => {
  const right = planOf({}, { known: true, entries: [part("matched", 500)] });
  const half = planOf({}, { known: true, entries: [part("matched", 250), part("miscellaneous", 250)] });
  const wrong = planOf({}, { known: true, entries: [part("substitute", 500)] });
  assert.deepEqual([right, half, wrong].map((plan) => [plan.penalty, plan.formula.used]), [[0, true], [-2, false], [-4, false]]);
  assert.deepEqual([right.components.hold, planOf({}, { entries: [part("matched", 400)] }).components.short], [false, true]);
});

t("the lowest dice fail whatever is added, and the total decides the rest", () => {
  const plan = /** @type {never} */ ({ target: 11, modifier: 20 });
  assert.deepEqual([1, 2, 3].map((die) => throwResult(plan, tables.prose, die).success), [false, false, true]);
  assert.equal(throwResult(/** @type {never} */ ({ target: 11, modifier: 1 }), tables.prose, 9).success, false);
});

t("a workshop needs its minimum for the level, helps by what it is worth above it, and is shared", () => {
  const seen = (/** @type {number} */ workshop, /** @type {unknown[]} */ others = []) => {
    const mine = project();
    const [verdict] = facilityVerdicts(/** @type {never} */ (mine), /** @type {never} */ ({ facilities: { workshop }, projects: [mine, ...others], tables }));
    return [verdict?.minimum, verdict?.verdict, verdict?.bonus];
  };
  assert.deepEqual([seen(1400), seen(1500), seen(6000), seen(90_000)], [[1500, "below", 0], [1500, "ok", 0], [1500, "ok", 2], [1500, "ok", 3]]);
  assert.deepEqual(seen(12_000, [project({ id: "p2" })])[2], 2);
  const below = /** @type {never} */ ([{ verdict: "below" }]);
  assert.deepEqual([facilityGate(below, { judge: false }).ok, facilityGate(below, { judge: true }).ok], [false, true], "the Judge is warned and not stopped");
});

t("a charge goes only into an item that holds charges, never a potion or a scroll", () => {
  const item = (/** @type {Record<string, unknown>} */ over) => /** @type {never} */ ({ documentName: "Item", hasCharges: true, parentUuid: "Actor.mage", kind: "misc", ...over });
  const refusal = (/** @type {Record<string, unknown>} */ over) => chargeRefusal(item(over), { ownsItem: true });
  assert.deepEqual([refusal({}), refusal({ kind: "potion" }), refusal({ hasCharges: false }), refusal({ parentUuid: null })], ["", "chargeKind", "chargeKind", "chargeHeld"]);
});

console.log(`research project: ${passed} assertions passed`);
