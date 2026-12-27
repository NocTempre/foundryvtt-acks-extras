/**
 * `classIsApplied`, the reading behind the character sheet's Class tab `bound`,
 * on plain data: a class flag that names neither a uuid nor a key binds
 * nothing, and no class document or no flag is unbound. Stand-in actors and
 * classes; every name is invented. What the tab shows of the other readings (a
 * flag by uuid, by key once the document was replaced, a class found only by
 * the typed name, the owner's controls) is `tools/e2e/classes/class-sheet.spec.mjs`'s.
 */
import assert from "node:assert/strict";
import { stage } from "./foundry-mock.mjs";
import { passed, test } from "./suite.mjs";

stage({ game: { settings: { get: () => ({}) }, user: {}, users: { get: () => null, find: () => null, filter: () => [], contents: [] } } });

const { classIsApplied } = await import("../scripts/classes/registry.mjs");

const classDoc = { uuid: "Item.tc1", name: "Testclass", system: { key: "testclass" } };
const actorOf = (flag) => ({ getFlag: (scope, key) => (scope === "acks-extras" && key === "classes" ? flag : undefined) });

test("a flag with neither uuid nor key binds nothing", () => {
  assert.equal(classIsApplied(actorOf({ paths: {} }), classDoc), false);
});

test("no flag and no class document bind nothing", () => {
  assert.equal(classIsApplied(actorOf(undefined), classDoc), false);
  assert.equal(classIsApplied(actorOf({ uuid: "Item.tc1", key: "testclass" }), null), false);
});

console.log(`test-class-tab: ${passed} assertion groups passed.`);
