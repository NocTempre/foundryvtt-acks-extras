// @ts-check
/**
 * How a settlement is worked out from its families and its class
 * (`scripts/formation/town-logic.mjs`, JJ 213-221). Every figure below is
 * INVENTED; the real ones arrive through the importer.
 */
import assert from "node:assert/strict";
import { figuresOf, rosterOf, sizeOf, totalsOf, wagesOf } from "../scripts/formation/town-logic.mjs";
import { passed, test as t } from "./suite.mjs";

const all = (/** @type {number} */ count) => ({ fighter: count, crusader: count, thief: count, mage: count, explorer: count, venturer: count });
const shapes = { circular: "", linear: "", rectangular: "" };
const market = { members: 8, boss: 3, syndicate: 2, guild: 1, treasury: 700 };
const TABLES = {
  rosters: [{ marketClass: 3, level: 1, ...all(20) }, { marketClass: 3, level: 2, ...all(0.4) }, { marketClass: 5, level: 1, ...all(3) }],
  sizes: [{ families: 0, name: "Camp", density: 5, ...shapes }, { families: 100, name: "Thorp", density: 20, ...shapes }, { families: 900, name: "Burg", density: null, ...shapes }],
  markets: [{ marketClass: 1, families: 4000, moorage: 90, loan: 60, venture: 30, deposit: 120, ...market }, { marketClass: 3, families: 400, moorage: 50, loan: 40, venture: null, deposit: 20, ...market }],
  figures: { per: 4000, middleBase: 300, middleEach: 2, middleOver: 350, middlePer: 10, smallEach: 4, storySeats: 200, seatGp: 6, facility: 11, bookGp: 7, spellBase: 9 },
};
const town = (/** @type {number} */ families, /** @type {number} */ marketClass) => figuresOf(/** @type {never} */ (TABLES), /** @type {never} */ ({ families, marketClass, templeWages: 10, towerWages: 20, treasury: 55.4 }));

t("the size row is the last one the families reach, and an acre holds its row's families", () => {
  assert.deepEqual([99, 100, 899, 2000].map((families) => sizeOf(TABLES.sizes, families)?.name), ["Camp", "Thorp", "Thorp", "Burg"]);
  assert.deepEqual([town(50, 5).acres, town(410, 3).acres, town(2, 5).acres, town(1000, 3).acres], [10, 21, 1, null]);
});

t("a class's roster scales with the families, and less than one is a chance of one", () => {
  const people = (/** @type {number} */ families) => rosterOf(/** @type {never} */ (TABLES), { families, marketClass: 3 }).map(({ level, cells }) => [level, cells[0]?.count, cells[0]?.chance]);
  assert.deepEqual([people(400), people(200), people(1000)], [[[1, 20, 0], [2, 0, 40]], [[1, 10, 0], [2, 0, 20]], [[1, 50, 0], [2, 1, 0]]]);
});

t("an arena seats its base and so many for each step of families past its class, and a small town none", () => {
  const { seats, stories, arenaGp } = town(414, 3);
  assert.deepEqual([seats, stories, arenaGp], [312, 2, 1872]);
  assert.deepEqual([town(50, 4).seats, town(50, 5).seats, town(50, 5).stories], [200, null, null]);
});

t("only the greatest class scales its docks and bank by its families, and a blank stays blank", () => {
  const trade = (/** @type {number} */ families, /** @type {number} */ marketClass) => {
    const { moorage, loan, venture, deposit } = town(families, marketClass);
    return [moorage, loan, venture, deposit];
  };
  assert.deepEqual([trade(8000, 1), trade(800, 3), trade(100, 6)], [[180, 120, 60, 240], [50, 40, null, 20], [null, null, null, null]]);
});

t("a temple and a tower are worth their people's wages, a library its families, and spells reach by class", () => {
  const { temple, templeTreasury, tower, library, spells } = town(400, 3);
  assert.deepEqual([temple, templeTreasury, tower, library, spells], [110, 55, 220, 2800, 6]);
});

t("a roster adds up by class, and its wages by level", () => {
  const roster = [{ level: 1, ...all(2), mage: 5 }, { level: 3, ...all(1) }];
  assert.deepEqual(totalsOf(roster).map(({ total }) => total), [3, 3, 3, 6, 3, 3]);
  assert.equal(wagesOf(roster, "mage", (level) => level * 10), 80);
});

console.log(`town-logic: ${passed} passed`);
