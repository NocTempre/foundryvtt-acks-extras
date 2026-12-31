// @ts-check
// Treasure sold under a taxing city, and sewer sludge: the arithmetic of both, on invented figures.
// Run: node tools/test-city-perils.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { askChance, fenceShare, recentSales, shareOf, soldLately } from "../scripts/markets/rules/treasure-tax.mjs";
import { CLEAN, SLUDGE_SAVES, aired, breathed, owedBy, saveBonus, sickAt, threw } from "../scripts/formation/sludge-logic.mjs";
import { stripsOf } from "../scripts/importer/transforms/tunnel-strips.mjs";
import { assemblePerils } from "../scripts/importer/transforms/city-perils.mjs";
import { turnsPerHour } from "../scripts/lib/time-unit.mjs";
import { laySludge } from "../scripts/importer/importing/sludge.mjs";

const TAX = { chance: 11, step: 3, stepGp: 700, share: 40 };
const FUMES = { every: 2, guardedEvery: 5, guardBonus: 7, attack: -3, damage: -4, restTurns: 2, fallBonus: 6, reaction: -5, surprise: -6, initiative: -7, throws: -8, runShare: 0.25, onset: "1d3" };

await test("an official's chance grows by a step for each full sum sold before, and stops at certainty", () => {
  assert.deepEqual([0, 699, 700, 2100].map((sold) => askChance(TAX, sold)?.chance), [11, 11, 14, 20]);
  assert.equal(askChance(TAX, 700 * 100)?.chance, 100);
  assert.equal(askChance({ ...TAX, chance: null }, 700), null);
  assert.equal(askChance({ ...TAX, stepGp: null }, 700)?.chance, 11);
});

await test("a share of a value, and the fence's price for a friend", () => {
  assert.equal(shareOf(250, 40), 100);
  assert.equal(shareOf(250, null), null);
  assert.equal(fenceShare({ share: 30, friendShare: 45 }, true), 45);
  assert.equal(fenceShare({ share: 30, friendShare: null }, true), 30);
  assert.equal(fenceShare({ share: null, friendShare: 45 }, false), null);
});

await test("only a party's own sales of the last month count", () => {
  const sales = [{ partyId: "a", time: 10, gp: 5 }, { partyId: "a", time: 90, gp: 7 }, { partyId: "b", time: 95, gp: 9 }, { partyId: "a", time: 96, gp: -2 }];
  assert.equal(soldLately(sales, "a", 100, 50), 5);
  assert.equal(recentSales(sales, 100, 50).length, 3);
});

await test("the fumes call for a save each span of turns, longer behind a cloth, and none from the weakened", () => {
  const once = breathed({ ...CLEAN }, FUMES, false);
  assert.deepEqual([once.turns, owedBy(once)], [1, []]);
  const two = breathed(once, FUMES, false);
  assert.deepEqual([two.turns, owedBy(two)], [0, ["air"]]);
  let covered = { ...CLEAN, cloth: true };
  for (let turn = 0; turn < 4; turn++) covered = breathed(covered, FUMES, false);
  assert.deepEqual(owedBy(covered), []);
  assert.deepEqual(owedBy(breathed(covered, FUMES, false)), ["air"]);
  assert.deepEqual(owedBy(breathed(once, FUMES, true)), []);
  assert.deepEqual(owedBy(breathed(once, { ...FUMES, every: null }, false)), []);
});

await test("each span of turns left unrolled owes its own save, until one fails", () => {
  let state = { ...CLEAN };
  for (let turn = 0; turn < 6; turn++) state = breathed(state, FUMES, false);
  assert.equal(state.owes.air, 3);
  const held = threw(state, "air", { rolled: 12, target: 9, saved: true });
  assert.equal(held.owes.air, 2);
  assert.equal(threw(held, "air", { rolled: 4, target: 9, saved: false }).owes.air, 0);
});

await test("only rest out of the sludge clears a head, and a turn back in it starts the rest again", () => {
  const first = aired({ ...CLEAN }, FUMES, true);
  assert.equal(first.cleared, false);
  assert.equal(aired(first.state, FUMES, false).cleared, false);
  assert.equal(aired(first.state, FUMES, true).cleared, true);
  assert.equal(aired(breathed(first.state, FUMES, true), FUMES, true).cleared, false);
});

await test("a sickness shows after its onset and owes one save for each day since", () => {
  const sickness = { showsAt: 100, nextAt: 124, shown: false, eaten: false };
  assert.deepEqual(sickAt(sickness, 99, 24), { sickness, due: 0 });
  assert.deepEqual([sickAt(sickness, 100, 24).sickness.shown, sickAt(sickness, 123, 24).due, sickAt(sickness, 124, 24).due], [true, 0, 1]);
  const late = sickAt(sickness, 175, 24);
  assert.deepEqual([late.due, late.sickness.nextAt], [3, 196]);
  assert.equal(sickAt(late.sickness, 195, 24).due, 0);
});

await test("a thrown save is owed no longer, and the cloth helps against the fumes alone", () => {
  const owing = { ...CLEAN, cloth: true, owes: { air: 1, fall: 0, day: 2 } };
  const after = threw(threw(owing, "air", { rolled: 4, target: 9, saved: false }), "day", { rolled: 4, target: 9, saved: false });
  assert.deepEqual(after.owes, { air: 0, fall: 0, day: 1 });
  assert.deepEqual(SLUDGE_SAVES.map((kind) => saveBonus(kind, owing, FUMES)), [7, 6, null]);
  assert.equal(saveBonus("air", CLEAN, FUMES), null);
});

await test("a tunnel's line becomes one strip for each piece, as wide as it says", () => {
  assert.deepEqual(stripsOf([[0, 0, 10, 0, 10, 0]], 2), [[[-1, 1], [11, 1], [11, -1], [-1, -1]]]);
});

await test("the staged figures become the city's tables, spans told in turns, and none staged gives no table", () => {
  const { treasureTax, treasureFence, sewerSludge } = assemblePerils({
    treasureProse: { chance: 11, step: 3, stepGp: 1700, share: 40, fenceShare: 30, friendShare: 45 },
    sludgeProse: { saveSpan: "turn", guardedSpan: "hour", weakened: -3, alertness: -7, restTurns: 2, onset: "1d3", reaction: -5, runShare: 0.25 },
  });
  assert.deepEqual(treasureTax, { chance: 11, step: 3, stepGp: 1700, share: 40 });
  assert.deepEqual(treasureFence, { share: 30, friendShare: 45 });
  assert.deepEqual(sewerSludge, { every: 1, guardedEvery: turnsPerHour(), attack: -3, damage: -3, restTurns: 2, onset: "1d3", reaction: -5, surprise: -7, initiative: -7, runShare: 0.25 });
  assert.deepEqual(assemblePerils({}), {});
});

await test("an import lays a map's sludge once", async () => {
  /** @type {{visibility?: number, shapes: {points: number[]}[], behaviors: {type: string}[], flags: Record<string, Record<string, unknown>>}[]} */
  const made = [];
  /** @type {{regions: {getFlag: (scope: string, key: string) => unknown}[], createEmbeddedDocuments: (type: string, data: object[]) => Promise<unknown>}} */
  const scene = {
    regions: [],
    createEmbeddedDocuments: (_type, data) => {
      made.push(...(/** @type {typeof made} */ (data)));
      return Promise.resolve();
    },
  };
  const job = { bookId: "bk", id: "bk.map", name: "Sludge", stated: { lines: [[0, 0, 10, 0]], width: 2, picture: { page: 1, crop: {} } }, scene, placed: { toScene: (/** @type {number[]} */ ...point) => point.map((at) => at * 10) } };
  assert.equal(await laySludge(job), true);
  const [region] = made;
  assert.deepEqual([region?.shapes[0]?.points, region?.behaviors[0]?.type, region?.visibility], [[-10, 10, 110, 10, 110, -10, -10, -10], "acks-extras.sludge", 0]);
  scene.regions = [{ getFlag: (scope, key) => region?.flags[scope]?.[key] }];
  assert.equal(await laySludge(job), false);
});
