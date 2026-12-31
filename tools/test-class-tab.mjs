/**
 * `classIsApplied`, the reading behind the character sheet's Class tab `bound`,
 * on plain data: a class flag that names neither a uuid nor a key binds
 * nothing, and no class document or no flag is unbound. Stand-in actors and
 * classes; every name is invented. What the tab shows of the other readings (a
 * flag by uuid, by key once the document was replaced, a class found only by
 * the typed name, the owner's controls) is `tools/e2e/classes/class-sheet.spec.mjs`'s.
 */
import assert from "node:assert/strict";
import { setProperty, stage } from "./foundry-mock.mjs";
import { passed, test } from "./suite.mjs";

stage({ foundry: { utils: { setProperty } }, game: { settings: { get: () => ({}) }, user: {}, users: { get: () => null, find: () => null, filter: () => [], contents: [] } } });

const { classIsApplied } = await import("../scripts/classes/registry.mjs");
const { guardLevelWrite, levelUpDue } = await import("../scripts/classes/levelup.mjs");
const { buildClassTab } = await import("../scripts/character-sheet/tabs/class.mjs");
const { registerTable } = await import("../scripts/lib/tables.mjs");

const classDoc = { uuid: "Item.tc1", name: "Testclass", system: { key: "testclass" } };
const actorOf = (flag) => ({ getFlag: (scope, key) => (scope === "acks-extras" && key === "classes" ? flag : undefined) });

test("a flag with neither uuid nor key binds nothing", () => {
  assert.equal(classIsApplied(actorOf({ paths: {} }), classDoc), false);
});

test("no flag and no class document bind nothing", () => {
  assert.equal(classIsApplied(actorOf(undefined), classDoc), false);
  assert.equal(classIsApplied(actorOf({ uuid: "Item.tc1", key: "testclass" }), null), false);
});

test("a character no player owns has the level-up button of a player's", () => {
  /** @type {(o: object, value?: number) => object} a 0th-level character at `value` of a stored threshold of 50 */
  const zero = (over, value = 60) => ({
    ...actorOf(undefined), type: "character", isOwner: true, items: [], effects: [], name: "Reed",
    flags: { "acks-extras": { zeroLevelXp: 50 } },
    system: { details: { level: 0, xp: { value, next: 50 } }, hp: {} }, ...over,
  });
  const read = (actor) => {
    const { full, canLevelUp } = buildClassTab(actor);
    return [full, canLevelUp];
  };
  for (const hasPlayerOwner of [true, false]) {
    assert.deepEqual(read(zero({ hasPlayerOwner })), [true, true]);
    assert.deepEqual(read(zero({ hasPlayerOwner }, 40)), [false, false], "short of the experience: no button");
    assert.deepEqual(read(zero({ hasPlayerOwner, isOwner: false })), [true, false], "a seat that doesn't own it sees the band and no button");
  }
});

/** An invented default for a character's next experience. */
const DEFAULT = 7;
/** @type {(next: number | null, over?: object & { value?: number }) => object} a 0th-level character with a next experience */
const newcomer = (next, { value = 0, ...over } = {}) => ({
  ...actorOf(undefined), type: "character", isOwner: true, hasPlayerOwner: false, items: [],
  system: { schema: { getField: () => ({ initial: DEFAULT }) }, details: { level: 0, xp: { value, next } } }, ...over,
});

test("an experience write stores the threshold of a 0th-level character no player owns, as of a player's", () => {
  registerTable({ id: "experience", tables: { zeroLevelXp: { assumed: 50 } } });
  for (const hasPlayerOwner of [true, false]) {
    const changes = { system: { details: { xp: { value: 60 } } } };
    guardLevelWrite(newcomer(DEFAULT, { hasPlayerOwner }), changes, {});
    assert.equal(changes.system.details.xp.next, 50);
    assert.equal(changes.flags["acks-extras"].zeroLevelXp, 50);
  }
});

test("a next experience somebody typed is left alone, and is the threshold", () => {
  /** @type {(actor: object, xp?: object) => number | undefined} the next experience an experience write adds */
  const writes = (actor, xp = {}) => {
    const changes = { system: { details: { xp: { value: 60, ...xp } } } };
    guardLevelWrite(actor, changes, {});
    return changes.system.details.xp.next;
  };
  const stored = { flags: { "acks-extras": { zeroLevelXp: 40 } } };
  assert.equal(writes(newcomer(null)), 50, "a blank is filled");
  assert.equal(writes(newcomer(40, stored)), 50, "the module's own figure follows the table");
  assert.equal(writes(newcomer(70)), undefined, "typed");
  assert.equal(writes(newcomer(70, stored)), undefined, "typed over the module's");
  assert.equal(writes(newcomer(DEFAULT, stored)), undefined, "the default, typed over the module's");
  assert.equal(writes(newcomer(DEFAULT), { next: 70 }), 70, "typed in the same write");
  assert.equal(writes(newcomer(70), { next: null }), 50, "cleared in the same write");
  assert.equal(writes(newcomer(90, actorOf({ applied: { system: { details: { xp: { next: 90 } } } } }))), 50, "a class row's");
  assert.equal(levelUpDue(newcomer(70, { value: 60 })), false);
  assert.equal(levelUpDue(newcomer(70, { value: 80 })), true);
});

test("a character with a class and the experience is due a level whoever owns it", () => {
  const doc = { ...classDoc, type: "acks-extras.class", documentName: "Item", system: { key: "testclass", nextXp: (/** @type {number} */ level) => level * 50 } };
  /** @type {{fromUuidSync?: unknown}} */ (globalThis).fromUuidSync = () => doc;
  /** @type {(hasPlayerOwner: boolean, value: number) => boolean} */
  const read = (hasPlayerOwner, value) => {
    const actor = { ...actorOf({ uuid: doc.uuid }), type: "character", isOwner: true, hasPlayerOwner, system: { details: { level: 1, xp: { value } } } };
    return levelUpDue(actor);
  };
  assert.deepEqual([read(true, 50), read(true, 49)], [true, false]);
  assert.deepEqual([read(false, 50), read(false, 49)], [true, false]);
});

console.log(`test-class-tab: ${passed} assertion groups passed.`);
