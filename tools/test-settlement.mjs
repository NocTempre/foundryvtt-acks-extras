// @ts-check
/**
 * Walking a settlement's streets (`scripts/formation/settlement.mjs`, JJ
 * 79-80): how far a turn takes a group, when it may lose its way, and how
 * often something happens. Every figure below is INVENTED; the real ones
 * arrive through the importer.
 */
import assert from "node:assert/strict";
import { blocksPerTurn, citySpec, feetPerTurn, resolveCityCadence, SETTLEMENT_DOC, streetCadence } from "../scripts/formation/settlement.mjs";
import { PRIORITY, registerTable, resetTables } from "../scripts/lib/tables.mjs";
import { passed, test as t } from "./suite.mjs";

t("with nothing imported there is no pace, no throw and no figure in its place", () => {
  resetTables();
  assert.deepEqual([blocksPerTurn({ pace: "commuting" }).blocks, citySpec({ pace: "commuting" }).target, streetCadence({ where: "alley" })], [null, null, null]);
});

registerTable({
  id: SETTLEMENT_DOC,
  tables: {
    paces: { commuting: { blocksPerTurn: 8 }, meandering: { blocksPerTurn: 2 } },
    straggling: { tiers: [{ from: 5, multiplier: 0.75 }, { from: 11, multiplier: 0.5 }] },
    navigation: { target: 13, knownDestination: 6, strayBlocks: "1d6" },
    encounters: { avenue: { day: { everyTurns: 9, throw: 8 }, night: { everyTurns: 5, throw: 8 } }, alley: { day: { everyTurns: 5, throw: 8 }, night: { everyTurns: 2, throw: 7 } }, holedUp: { any: { everyTurns: 100, throw: 7 } } },
    encounterIntent: { trouble: 2 },
  },
}, { priority: PRIORITY.WORLD });

t("a crowd slows a hurried walk by its size, and a stroll not at all", () => {
  const blocks = (/** @type {string} */ pace, /** @type {number} */ headcount) => blocksPerTurn({ pace, headcount }).blocks;
  assert.deepEqual([4, 5, 10, 11].map((n) => blocks("commuting", n)), [8, 6, 6, 4]);
  assert.equal(blocks("meandering", 20), 2);
  assert.equal(feetPerTurn({ pace: "commuting", headcount: 5, blockFeet: /** @type {never} */ (100) }).feet, 600);
});

t("a hurried walk may lose its way, less where the place is known, never on a known road or at a stroll", () => {
  const spec = (/** @type {string} */ route) => citySpec({ pace: "commuting", route });
  assert.deepEqual([spec("unknown").target, spec("unknown").modifier, spec("destination").modifier], [13, 0, 6]);
  assert.deepEqual([spec("route").throws, citySpec({ pace: "meandering" }).throws], [false, false]);
});

t("night and alleys bring more encounters, and lying low the fewest", () => {
  const cadence = (/** @type {string} */ where, night = false) => {
    const now = streetCadence({ where, night });
    return [now?.everyTurns, now?.target];
  };
  assert.deepEqual([cadence("avenue"), cadence("avenue", true), cadence("alley"), cadence("alley", true), cadence("holedUp"), cadence("holedUp", true)], [[9, 8], [5, 8], [5, 8], [2, 7], [100, 7], [100, 7]]);
});

t("looking for trouble makes an encounter likelier", () => {
  const asked = streetCadence({ where: "avenue", intent: "trouble" });
  assert.deepEqual([asked?.target, asked?.bareTarget, asked?.everyTurns], [6, 8, 9]);
});

t("a district states its own odds over the street's, by day and by night", () => {
  const street = streetCadence({ where: "avenue", night: true });
  const district = /** @type {never} */ ({ encounterEveryDay: 7, encounterTargetDay: 5, encounterEveryNight: 3, encounterTargetNight: "" });
  const now = resolveCityCadence(street, { district, night: true });
  assert.deepEqual([now?.everyTurns, now?.target, now?.everyTurnsSource, now?.targetSource], [3, 8, "district", "street"]);
});

console.log(`settlement: ${passed} assertions passed`);
