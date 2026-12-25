// @ts-check
/**
 * What hurts a vessel, how it slows her and what a crew can mend
 * (`scripts/vehicles/vessel-damage.mjs`, RR 316 and 322). Every share, grain
 * and gang below is INVENTED; the real ones arrive through the importer.
 */
import assert from "node:assert/strict";
import { PRIORITY, registerTable, resetTables } from "../scripts/lib/tables.mjs";
import { VOYAGES_DOC } from "../scripts/vehicles/vehicle-speed.mjs";
import { damageToVessel, isSinking, repairPlan, roundCombat, roundVoyage, sinkFormula, speedFactor } from "../scripts/vehicles/vessel-damage.mjs";
import { passed, test as t } from "./suite.mjs";

const TABLES = {
  damageShares: { lightBallista: 0.25, heavyThird: 0.5, spells: 0.2, aoeDivisor: 50, sinkDice: "2d4" },
  repair: { crewPerPoint: 3, seaFraction: 0.4 },
  rounding: { voyageMiles: 4, combatFeet: 20 },
};
const hull = (/** @type {number | null} */ value, max = 80) => ({ shp: { value, max }, crew: { roles: [] } });

t("with nothing imported a printed share is unknown, and a person still does nothing", () => {
  resetTables();
  assert.deepEqual(damageToVessel(12, "personal"), { dealt: 0, share: 0, ignored: true, missing: false });
  assert.deepEqual([damageToVessel(12, "spell").dealt, damageToVessel(12, "siege").dealt], [null, 12]);
  assert.equal(repairPlan(10, 6).missing, true);
  assert.equal(sinkFormula(), null);
});

registerTable({ id: VOYAGES_DOC, tables: TABLES }, { priority: PRIORITY.WORLD });

t("each source deals its own share of a hit", () => {
  assert.deepEqual(["personal", "lightArtillery", "heavyArtillery", "siege", "spell"].map((source) => Number(damageToVessel(40, source).dealt)), [0, 10, 20, 40, 8]);
});

t("a spell's area raises its share, and a small one never lowers it", () => {
  assert.equal(damageToVessel(40, "spell", { areaSquareFeet: 150 }).dealt, 24);
  assert.equal(damageToVessel(40, "spell", { areaSquareFeet: 10 }).dealt, 8);
});

t("a hull at 0 sinks, and one never filled in does not", () => {
  assert.deepEqual([hull(0), hull(-3), hull(1), hull(null)].map((vessel) => isSinking(vessel)), [true, true, false, false]);
  assert.equal(sinkFormula(), "2d4");
});

t("the worse of lost crew and lost hull slows her, never both", () => {
  const roles = /** @type {never} */ ([{ key: "rowers", motive: true, required: 10, aboard: 6 }]);
  assert.deepEqual(speedFactor(hull(20), { roles }), { factor: 0.25, worst: "hull", crew: 0.6, hull: 0.25 });
  assert.deepEqual(speedFactor(hull(76), { roles }), { factor: 0.6, worst: "crew", crew: 0.6, hull: 0.95 });
  assert.deepEqual([roundVoyage(21), roundVoyage(23), roundCombat(49), roundCombat(51)], [20, 24, 40, 60]);
});

t("a gang mends a point a turn, and at sea only part of the damage", () => {
  assert.deepEqual(repairPlan(20, 7), { repairable: 8, dockOnly: 12, turns: 4, crewPerPoint: 3, missing: false });
  assert.deepEqual(repairPlan(20, 7, { atSea: false }), { repairable: 20, dockOnly: 0, turns: 10, crewPerPoint: 3, missing: false });
  assert.equal(repairPlan(20, 2).turns, Infinity, "too few hands never finish");
});

console.log(`\n${passed} passed`);
