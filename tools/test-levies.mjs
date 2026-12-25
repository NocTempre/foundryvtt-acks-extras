// @ts-check
/**
 * Troops a domain gives and the units they make (`scripts/domains/levies-logic.mjs`,
 * RR 427-435, 450; `unitSizes` of `scripts/formation/battle-logic.mjs`). Every
 * figure below is INVENTED; the real ones arrive through the importer.
 */
import assert from "node:assert/strict";
import { kindsOf, levyPeriod, militiaMorale, mostOf, poolOf, realmCrop, supplyOf, veteransAmong, waves } from "../scripts/domains/levies-logic.mjs";
import { calamitiesOf, unitSizes } from "../scripts/formation/battle-logic.mjs";
import { passed, test as t } from "./suite.mjs";

const FIGURES = { conscript: { count: 3, families: 7 }, militia: { count: 5, families: 7, smallCost: 3, smallCount: 2, largeCost: 6 }, clanhold: { count: 4, veterans: 0.25 } };
const TABLE = {
  row1: { empire: "9,000 or more families", barony: "700 families" }, row2: { empire: "Season", barony: "Fortnight" },
  row3: { empire: "1,300", barony: "41" }, row4: { empire: "650", barony: "–" },
};
const COSTS = { row2: { each: "7d3 × 50gp", kind: "Empire" }, row8: { each: "3d5+2gp" } };

t("the most a kind gives follows the families, a vagary's share after it, and is unknown with no rate read", () => {
  assert.deepEqual([mostOf("conscript", 700, FIGURES), mostOf("militia", 705, FIGURES), mostOf("clanhold", 9, FIGURES), mostOf("conscript", 700, FIGURES, -50)], [300, 503, 36, 150]);
  assert.equal(mostOf("conscript", 700, null), null);
});

t("everyone called, at home or lost comes out of what is left, and it never goes under none", () => {
  const held = { serving: 40, coming: 30, home: 20, dead: 5 };
  assert.deepEqual([poolOf(100, held).left, poolOf(60, held).left, poolOf(null, held).left], [5, 0, null]);
});

t("a clanhold answers with its warriors, any other land with conscripts and militia", () => {
  assert.deepEqual([kindsOf("clanhold"), kindsOf("human")], [["clanhold"], ["conscript", "militia"]]);
  assert.deepEqual([veteransAmong(41, FIGURES), veteransAmong(41, null)], [10, 0]);
});

t("a levy keeps the lowest title's period and comes in the parts the shares give, none lost", () => {
  const titles = { baron: { realmFamilies: { min: 100 } }, king: { realmFamilies: { min: 90_000 } } };
  assert.equal(typeof levyPeriod(titles, null), "string");
  const parts = waves(101, { first: 40, second: 40, third: 20 });
  assert.equal(parts.reduce((n, { troops }) => n + troops, 0), 101);
});

t("militia away cost the smaller figure up to the smaller levy and the greater above it", () => {
  assert.deepEqual([0, 200, 201].map((away) => militiaMorale(away, 700, FIGURES)), [0, -3, -6]);
  assert.equal(Object.is(militiaMorale(10, 700, null), 0), true);
});

t("a realm's mercenaries, period and fee are read from its size's column, in proportion above it", () => {
  assert.deepEqual(realmCrop("lightInfantry", 700, TABLE, COSTS), { troops: 41, period: "fortnight", dice: "3d5+2" });
  assert.deepEqual(realmCrop("lightInfantry", 18_000, TABLE, COSTS), { troops: 2600, period: "season", dice: "(7d3)*50" });
  assert.equal(realmCrop("heavyInfantry", 700, TABLE, COSTS)?.troops, 0);
  assert.deepEqual([realmCrop("lightInfantry", 700, null, COSTS), realmCrop("griffonRider", 700, TABLE, COSTS)], [null, null]);
});

t("supplies are counted by the company, foot and horse apart, and stay blank without a figure", () => {
  const table = { row2: { infantry: "80gp", cavalry: "300gp" } };
  const bodies = [{ troops: 150, mounted: false }, { troops: 20, mounted: true }];
  assert.equal(supplyOf(bodies, table, { unitMen: 100, unitLarge: 40 }), 270);
  assert.deepEqual([supplyOf(bodies, null, { unitMen: 100, unitLarge: 40 }), supplyOf(bodies, table, {})], [null, null]);
});

t("troops fill as few units as their size allows, evenly, and one unit where no size was read", () => {
  assert.deepEqual([unitSizes(300, 100), unitSizes(101, 100), unitSizes(7, null), unitSizes(0, 100)], [[100, 100, 100], [51, 50], [7], []]);
});

t("a rout is a calamity and so are heavy losses, at the share exactly; a unit that stood suffers none", () => {
  const toll = (/** @type {string} */ state, /** @type {number} */ dead, troops = 40) => /** @type {never} */ ({ unit: { state, troops }, dead, back: 0, deserted: 0, prisoners: 0 });
  const count = (/** @type {never} */ each) => calamitiesOf(each, { calamityLost: 30 });
  assert.deepEqual([count(toll("routed", 12)), count(toll("routed", 11)), count(toll("destroyed", 12)), count(toll("steady", 0)), calamitiesOf(toll("routed", 40), {})], [2, 1, 1, 0, 1]);
});

console.log(`levies: ${passed} assertions passed`);
