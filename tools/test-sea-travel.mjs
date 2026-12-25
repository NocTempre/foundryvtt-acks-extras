// @ts-check
/**
 * What the wind, the crew and the helm do to a vessel's speed, and the throws
 * that keep her on course and off the rocks (`scripts/vehicles/vehicle-speed.mjs`,
 * `scripts/vehicles/navigation.mjs`, RR 316-321). Every figure below is
 * INVENTED; the real ones arrive through the importer.
 */
import assert from "node:assert/strict";
import { PRIORITY, registerTable, resetTables } from "../scripts/lib/tables.mjs";
import { VOYAGES_DOC, isMasterMariner, sailShare, seaSpeeds, windFor } from "../scripts/vehicles/vehicle-speed.mjs";
import { hazardSpec, hazardThrow, kelpHours, lightenChance, navigationThrow } from "../scripts/vehicles/navigation.mjs";
import { passed, test as t } from "./suite.mjs";

const TABLES = {
  windStrength: [
    { key: "still", min: 1, max: 3, sail: 0, oar: 1 },
    { key: "gentle", min: 4, max: 6, sail: 0.4, oar: 1 },
    { key: "moderate", min: 7, max: 9, sail: 1, oar: 1 },
    { key: "strong", min: 10, max: 12, sail: 1.2, oar: 1 },
    { key: "gale", min: 13, max: null, sail: 0.6, oar: 0.5 },
  ],
  tacking: { multiplier: 0.1 },
  masterMariner: { rank: 4 },
  hunger: { underfed: 0.8, starving: 0.2 },
  mast: { stowedFeet: 20 },
  sailCrew: { sailDayCrew: 0.6 },
  navigation: { targets: { lakeOrRiver: 3, coast: 8, openSea: 15 }, oneArt: 2, bothArts: 5 },
  hazardThrow: { captain: 13, masterMariner: 9, halfSpeed: 3, shallowDraft: 1, speedShare: 0.5, damageShare: 0.5 },
  hazards: { kelpForest: { freeFormula: "1d8", perTons: 30 }, rockReefWreck: { damage: "3d4" }, sandbarShoal: { damage: "2d4", escapePctPerStone: 0.02, perStone: 100 } },
};
const crewed = (/** @type {number} */ rowers, /** @type {number} */ sailors) => [
  { key: "rowers", motive: true, required: 20, aboard: rowers },
  { key: "sailors", motive: true, required: 10, aboard: sailors },
];
const ship = (/** @type {Record<string, unknown>} */ over = {}, roles = crewed(20, 10)) => /** @type {never} */ ({
  speeds: { oarSprint: 200, oarCruise: 100, oarSlow: 50, sail: 150, voyageOar: 40, voyageSail: 80 },
  crew: { roles },
  ...over,
});
/** @typedef {{oarSprint: number, oarCruise: number, oarSlow: number, sail: number, voyageOar: number, voyageSail: number, becalmed: boolean, canTack: boolean, tackSpeed: number | null}} Speeds */
/** @typedef {{damage: string | null, immobile: boolean, missing: boolean} | null} Hazard */
const sailing = (/** @type {Record<string, unknown>} */ over, wind = "moderate", roles = crewed(20, 10)) => /** @type {Speeds} */ (/** @type {unknown} */ (seaSpeeds(ship(over, roles), { wind })));
const speeds = (/** @type {Record<string, unknown>} */ over, wind = "moderate", roles = crewed(20, 10)) => {
  const { sail, voyageSail, oarCruise, voyageOar } = sailing(over, wind, roles);
  return [sail, voyageSail, oarCruise, voyageOar];
};
const asHazard = (/** @type {unknown} */ spec) => /** @type {Hazard} */ (spec);
const asThrow = (/** @type {unknown} */ spec) => /** @type {{target: number | null, bonus: number, effective: number | null}} */ (spec);
const hazard = (/** @type {string} */ kind) => asHazard(hazardSpec(kind));
const courseThrow = (/** @type {Record<string, unknown>} */ how) => asThrow(navigationThrow(how));

t("with nothing imported no throw has a target, and the tables are named as missing", () => {
  resetTables();
  assert.deepEqual([navigationThrow().target, navigationThrow().missing, hazardThrow().target, hazardThrow().missing], [null, true, null, true]);
  assert.deepEqual([isMasterMariner(9), hazard("rockReefWreck")?.missing, lightenChance(500)], [false, true, null]);
  assert.deepEqual(speeds({ condition: { starving: true } }), [null, null, null, null], "a hungry crew's speed is unknown, never full");
});

registerTable({ id: VOYAGES_DOC, tables: TABLES }, { priority: PRIORITY.WORLD });

t("the wind roll names its strength, and a roll past the top is still the worst wind", () => {
  assert.deepEqual([1, 6, 7, 13, 20].map((roll) => windFor(roll)), ["still", "gentle", "moderate", "gale", "gale"]);
});

t("the wind scales sail and oar each by its own share", () => {
  assert.deepEqual(speeds({}), [150, 80, 100, 40]);
  assert.deepEqual(speeds({}, "gentle"), [60, 32, 100, 40]);
  assert.deepEqual(speeds({}, "gale"), [90, 48, 50, 20]);
  assert.deepEqual([speeds({}, "still"), sailing({}, "still").becalmed], [[0, 0, 100, 40], true]);
});

t("only a master mariner tacks in a hard wind, at the slow rate", () => {
  const helm = (/** @type {number} */ seafaringRank, /** @type {string} */ wind) => {
    const { canTack, tackSpeed } = sailing({ seafaringRank }, wind);
    return [canTack, tackSpeed];
  };
  assert.deepEqual([helm(3, "moderate"), helm(3, "strong"), helm(4, "strong")], [[true, null], [false, null], [true, 15]]);
});

t("a hungry crew slows every speed, and starving stands in place of underfed", () => {
  assert.deepEqual(speeds({ condition: { underfed: true } }), [120, 64, 80, 32]);
  assert.deepEqual(speeds({ condition: { underfed: true, starving: true } }), [30, 16, 20, 8]);
});

t("missing rowers slow the oars and missing sailors the sails", () => {
  assert.deepEqual(speeds({}, "moderate", crewed(10, 10)), [150, 80, 50, 20]);
  assert.deepEqual(speeds({}, "moderate", crewed(20, 3)), [75, 40, 100, 40]);
  assert.deepEqual([sailShare(crewed(20, 8), "day"), sailShare(crewed(20, 8), "even"), Number(sailShare(crewed(20, 8), "night").toFixed(2))], [1, 0.8, 0.5]);
});

t("a stowed mast takes its feet off the sprint and the cruise, not the slow stroke", () => {
  const { oarSprint, oarCruise, oarSlow } = sailing({ mastStowed: true });
  assert.deepEqual([oarSprint, oarCruise, oarSlow], [180, 80, 50]);
});

t("each water has its own navigation throw, and the crew's two arts help more together", () => {
  assert.deepEqual(["lakeOrRiver", "coast", "openSea"].map((terrain) => courseThrow({ terrain }).target), [3, 8, 15]);
  const bonus = (/** @type {boolean} */ pathfinding, /** @type {boolean} */ navigation) => courseThrow({ pathfinding, navigation }).bonus;
  assert.deepEqual([bonus(false, false), bonus(true, false), bonus(false, true), bonus(true, true)], [0, 2, 2, 5]);
});

t("the captain's hazard throw is lower for a master mariner, and slowing down helps", () => {
  const thrown = (/** @type {Record<string, boolean>} */ how) => {
    const { target, bonus, effective } = asThrow(hazardThrow(how));
    return [target, bonus, effective];
  };
  assert.deepEqual([thrown({}), thrown({ masterMariner: true }), thrown({ halfSpeed: true, shallowDraft: true })], [[13, 0, 13], [9, 0, 9], [13, 4, 9]]);
});

t("a hazard holds or hurts by its kind, and a shoal lets go as cargo leaves", () => {
  const facts = (/** @type {string} */ kind) => {
    const spec = hazard(kind);
    return [spec?.damage, spec?.immobile];
  };
  assert.deepEqual(["kelpForest", "rockReefWreck", "sandbarShoal"].map((kind) => facts(kind)), [[null, true], ["3d4", false], ["2d4", true]]);
  assert.deepEqual([kelpHours(5, 29), kelpHours(5, 95)], [5, 8]);
  assert.deepEqual([lightenChance(0), lightenChance(1000), lightenChance(90_000)], [0, 0.2, 1]);
});

console.log(`sea-travel: ${passed} passed`);
