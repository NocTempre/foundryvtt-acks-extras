// @ts-check
/**
 * Offline tests for a spell's penalty and the save against it (`cast-spared.mjs` and the cast, card and relay that read it). Every spell, creature
 * and figure here is invented.
 *
 * Usage: node tools/test-cast-saves.mjs
 */
import assert from "node:assert/strict";
import { passed as n, test as t, testAsync as ta } from "./suite.mjs";
import { FakeItem, sevens } from "./foundry-mock.mjs";

Object.assign(globalThis, {
  foundry: { utils: { escapeHTML: String } },
  game: { i18n: { format: String, localize: String }, user: { targets: new Set() } },
  Hooks: { once: () => 0, on: () => 0, off: () => 0, callAll: () => true },
  Roll: sevens(),
  CONFIG: { Item: { documentClass: FakeItem } },
});

const { checkApplyRequest, applyOnTarget } = await import("../scripts/magic/cast-apply.mjs");
const { buildTargets } = await import("../scripts/magic/cast-spell.mjs");
const { requestOf } = await import("../scripts/magic/cast-throw.mjs");
const { castCardView } = await import("../scripts/magic/cast-card.mjs");
const { modResisted, withSpared } = await import("../scripts/magic/cast-spared.mjs");

/** @typedef {import("../scripts/magic/cast-spared.mjs").Row & {key: string}} Row */
/** @typedef {{state: string, saved?: boolean, fraction?: number, despite?: boolean, recordIds?: string[]}} Entry */

const save = { category: "spell", effect: "negates" };
const DULL = { type: "modifier", key: "dull", target: "attackThrow", mode: "add", value: { kind: "flat", flat: -3 }, appliesTo: "target", lasts: "duration" };
const SLOW = { ...DULL, key: "slow", target: "damage", saveEffect: "none" };
const PASSED = { kind: "save", category: "spell", total: 19, target: 15, success: true };
const FAILED = { ...PASSED, total: 4, success: false };
const ON_DULL = "t1_dull";
const ON_SLOW = "t1_slow";
const KEPT_OFF = { state: "applied", saved: true, fraction: 0, recordIds: [] };
const target = { uuid: "Actor.h1", name: "Holder", type: "monster", system: { hp: { hd: "3" }, saves: { spell: { value: 14 } } }, items: [], effects: [], getFlag: () => null };

const keyed = (/** @type {Row[]} */ rows) => /** @type {import("../scripts/magic/cast-rows.mjs").KeyedRow[]} */ (rows.map((row, index) => ({ row, key: row.key, index })));

/**
 * A card of one target, whose entries wait unless given.
 * @param {Row[]} rows
 * @param {object | null} resist
 * @param {Record<string, Entry>} entries
 */
const cardFor = (rows, resist, entries = Object.fromEntries(rows.map(({ key }) => [`t1_${key}`, { state: "pending" }]))) => ({
  castId: "c1",
  spellUuid: "Actor.c1.Item.s1",
  spellName: "Testkind",
  casterUuid: "Actor.c1",
  casterLevel: { value: 5 },
  cite: "p. 9",
  save,
  order: rows.map(({ key }) => key),
  rows: Object.fromEntries(rows.map((row) => [row.key, { type: row.type, key: row.key, total: -3, saved: modResisted(row, save) }])),
  targets: { t1: { uuid: "Actor.h1", name: "Holder", resist } },
  entries,
});

/**
 * Applies the requests, and answers the entries and records written and the causes effects were lost to.
 * @param {ReturnType<typeof cardFor>} card
 * @param {Row[]} rows
 * @param {Array<{rowKey: string}>} requests
 */
async function apply(card, rows, requests = rows.map(({ key }) => ({ rowKey: key }))) {
  /** @type {{entries: Record<string, Entry>, made: object[], lost: string[]}} */
  const log = { entries: {}, made: [], lost: [] };
  await applyOnTarget(card, "t1", requests, {
    messageId: "m1",
    rows: keyed(rows),
    by: "u1",
    duration: { value: 60, units: "seconds" },
    spell: { uuid: "Actor.c1.Item.s1", name: "Testkind", img: "i.png", id: "def.spell.testKind", cite: "p. 9" },
    now: () => 500,
    resolve: () => Promise.resolve({ actor: target, hpTarget: null }),
    adjustHp: () => Promise.resolve([]),
    lose: (/** @type {object} */ _actor, /** @type {string} */ cause) => {
      log.lost.push(cause);
      return Promise.resolve(/** @type {string[]} */ ([]));
    },
    createRecords: (/** @type {object} */ _actor, /** @type {object[]} */ datas) => Promise.resolve(datas.map((data) => `r${log.made.push(data)}`)),
    writeEntry: (/** @type {string} */ id, /** @type {object} */ entry) => Promise.resolve(Object.assign(log.entries, { [id]: entry })),
  });
  return log;
}

t("a penalty laid on a target is saved against; one that holds regardless, a boon on the willing and a ward are not", () => {
  const resisted = (/** @type {object} */ over) => modResisted({ ...DULL, ...over }, save);
  assert.equal(resisted({}), true);
  assert.equal(resisted({ appliesTo: "area" }), true);
  assert.equal(resisted({ appliesTo: "", saveEffect: "negates" }), true, "a row naming nobody is saved against where it says so itself");
  for (const over of [{ appliesTo: "" }, { saveEffect: "none" }, { appliesTo: "recipient" }, { appliesTo: "self" }, { type: "ward" }]) assert.equal(resisted(over), false);
});

await ta("the cast throws a target's save for a penalty alone, and none for one that holds regardless", async () => {
  const thrown = async (/** @type {Row} */ row) => {
    const card = { rows: { [row.key]: { type: row.type, blank: false } }, casterLevel: { value: 5 } };
    const made = await buildTargets({ tokens: [{ uuid: "Scene.s.Token.k1", name: "Holder", id: "k1", actor: target }], card, rows: keyed([row]), save, situational: null, caster: null, randomID: () => "x1" });
    return Object.values(/** @type {Record<string, {resist: object | null}>} */ (made.targets)).map(({ resist }) => resist !== null);
  };
  assert.deepEqual(await thrown(DULL), [true]);
  assert.deepEqual(await thrown(SLOW), [false]);
});

await ta("a passed save keeps the penalty off and leaves what holds regardless; a failed one lands both in one record", async () => {
  const rows = [DULL, SLOW];
  const passed = await apply(cardFor(rows, PASSED), rows);
  assert.deepEqual(passed.entries, { [ON_DULL]: { by: "u1", ...KEPT_OFF }, [ON_SLOW]: { by: "u1", state: "applied", recordIds: ["r1"] } });
  const failed = await apply(cardFor(rows, FAILED), rows);
  assert.deepEqual(Object.values(failed.entries).map(({ saved, recordIds }) => [saved, recordIds]), [[false, ["r1"]], [undefined, ["r1"]]]);
  const willing = await apply(cardFor([DULL], null), [DULL]);
  assert.equal(willing.made.length, 1, "with no save made it lands");
});

await ta("a save that halves leaves a penalty to the Judge, and a hand applies what the save kept off, once", async () => {
  const judged = await apply(cardFor([DULL], PASSED), [{ ...DULL, saveEffect: "half" }]);
  assert.deepEqual(Object.values(judged.entries).map(({ state }) => state), ["judge"]);
  assert.equal(judged.made.length, 0);
  for (const entry of [KEPT_OFF, ...Object.values(judged.entries)]) {
    const card = cardFor([DULL], PASSED, { [ON_DULL]: entry });
    const request = requestOf("dull", entry, card);
    assert.deepEqual(request, { rowKey: "dull", despite: true });
    const world = { card, message: { authorId: "u1" }, ownsCaster: true, spellOfCaster: true, rows: keyed([DULL]), boundsOf: () => null, resist: { target: 15, min: 1, max: 20 } };
    const ask = (/** @type {{rowKey: string}} */ asked) => checkApplyRequest({ requestUserId: "u1", targetKey: "t1", resist: PASSED, entries: [asked] }, world);
    assert.deepEqual(ask(request), { ok: true });
    assert.deepEqual(ask({ rowKey: "dull" }), { refused: "applied" }, "a plain request does not pass the save by");
    const byHand = await apply(card, [DULL], [request]);
    assert.equal(byHand.made.length, 1);
    assert.deepEqual(byHand.lost, []);
    const again = await apply(cardFor([DULL], PASSED, byHand.entries), [DULL], [request]);
    assert.equal(again.made.length, 0);
  }
});

t("a press on one modifier the save kept off takes them all, and a plain press takes only its own", () => {
  const rows = keyed([DULL, SLOW, { ...DULL, key: "weak" }]);
  const entryOf = (/** @type {string} */ key) => (key === "slow" ? { state: "applied", recordIds: ["r1"] } : KEPT_OFF);
  assert.deepEqual(withSpared({ requests: [{ rowKey: "dull", despite: true }], rows, entryOf }).map(({ rowKey }) => rowKey), ["dull", "weak"]);
  assert.equal(withSpared({ requests: [{ rowKey: "dull" }], rows, entryOf }).length, 1);
});

t("the card shows the save beside a penalty, offers Apply on one it kept off and Undo on one applied by hand", () => {
  /** @typedef {{total: string | number, outcome: string, target?: number, detail: string, actions: Array<{label: string, tooltip: string}>}} Line */
  const lineOf = (/** @type {Entry} */ entry, seat = { isGM: true, canPress: true }) => {
    const { sections } = /** @type {{sections: Array<{rows: Line[]}>}} */ (castCardView(cardFor([DULL], PASSED, { [ON_DULL]: entry }), { ...seat, ownsTarget: () => seat.isGM }, String));
    const [line] = sections.flatMap(({ rows }) => rows);
    assert.ok(line);
    return line;
  };
  const off = lineOf(KEPT_OFF);
  assert.deepEqual([off.total, off.outcome, off.target, off.actions.map(({ tooltip }) => tooltip)], ["—", "state.saved", 15, ["tip.despite"]]);
  const on = lineOf({ state: "applied", saved: true, despite: true, recordIds: ["r1"] });
  assert.deepEqual([on.total, on.outcome, on.actions.map(({ label }) => label)], [-3, "state.applied", ["button.undo"]]);
  assert.ok(on.detail.includes("detail.despite"));
  assert.deepEqual(lineOf(KEPT_OFF, { isGM: false, canPress: false }).actions, [], "another player's seat has no press");
});

console.log(`\n${String(n)} cast-saves tests passed`);
