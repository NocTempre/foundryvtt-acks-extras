// @ts-check
/**
 * The automations' switches (scripts/lib/automations.mjs): on until switched
 * off, off stops a listener and an attack contributor, and every row of the
 * catalog is a worded world setting that something reads. The form itself is
 * `tools/e2e/guides/start-pages.spec.mjs`'s.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { FEATURE, OWN } from "../scripts/lib/automation-catalog.mjs";
import { automated, automationOn, registerAutomations } from "../scripts/lib/automations.mjs";
import { extractSettings } from "../docs/site/tools/extract-settings.mjs";
import { passed, test } from "./suite.mjs";

/** @type {Map<string, unknown>} */
const stored = new Map();
const settings = {
  register: (/** @type {string} */ _scope, /** @type {string} */ key, /** @type {{default: unknown}} */ data) => stored.set(key, data.default),
  get: (/** @type {string} */ _scope, /** @type {string} */ key) => stored.get(key),
};
Object.assign(globalThis, { game: { settings } });

const own = Object.values(OWN).flat();
const all = [...own, ...Object.values(FEATURE).flat()];

test("an automation runs before the settings stand, and by default after", () => {
  assert.equal(automationOn("automateCharges"), true);
  registerAutomations();
  assert.deepEqual([...stored.keys()], own);
  for (const key of own) assert.equal(automationOn(key), true, key);
});

test("switched off, its listener stops, and starts again when switched on", () => {
  let calls = 0;
  const listener = automated("automateGrog", (/** @type {number} */ by) => (calls += by));
  assert.equal(listener(2), 2);
  stored.set("automateGrog", false);
  assert.equal(listener(2), undefined);
  assert.equal(automationOn("automateCharges"), true, "another's switch stays on");
  stored.set("automateGrog", true);
  assert.equal(listener(1), 3);
});

test("a setting of several choices is off at none and at off", () => {
  for (const [value, on] of /** @type {const} */ ([["none", false], ["off", false], ["warn", true]])) {
    stored.set("enforceHenchmanLimit", value);
    assert.equal(automationOn("enforceHenchmanLimit"), on, value);
  }
});

test("every row is one worded world setting, drawn on the form alone, and every switch made here is read", () => {
  assert.equal(new Set(all).size, all.length, "no row twice");
  const rows = new Map(extractSettings().map((row) => [row.key, row]));
  const source = fs.globSync("scripts/**/*.mjs").filter((file) => !file.endsWith("automation-catalog.mjs")).map((file) => fs.readFileSync(file, "utf8")).join("\n");
  for (const key of all) {
    const row = rows.get(key);
    assert.ok(row?.name && row.hint, `${key} has a name and a hint`);
    assert.deepEqual([row.scope, row.config], ["world", false], key);
  }
  for (const key of own) assert.ok(source.includes(`"${key}"`), `${key} is read`);
});

console.log(`\n${passed} passed`);
