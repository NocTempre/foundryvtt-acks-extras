/**
 * The item sheet's Inherited row for the active fighting style, where only a
 * class's own apply reaches: an effect stamped from a class is matched on the
 * style's folded id, grants no other style, and outranks an effect that also
 * trains it. The row's label and its other sources, made on a seat, are
 * `tools/e2e/equipment/item-sheet.spec.mjs`. Strings come from the shipped
 * lang file. All data is invented; no Foundry.
 *
 * Run: node tools/test-item-sheet-style-grant.mjs
 */
import assert from "node:assert";
import fs from "node:fs";

const lang = JSON.parse(fs.readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));
const flat = {};
const walk = (node, path) => {
  if (node && typeof node === "object") for (const [k, v] of Object.entries(node)) walk(v, path ? `${path}.${k}` : k);
  else flat[path] = node;
};
walk(lang, "");

globalThis.Hooks = { on() {}, once() {}, callAll() {} };
globalThis.game = {
  user: { isGM: false },
  settings: { get: () => null },
  i18n: {
    localize: (k) => flat[k] ?? k,
    format: (k, d = {}) => String(flat[k] ?? k).replaceAll(/\{(\w+)\}/g, (_, n) => d[n] ?? ""),
    has: (k) => k in flat,
  },
  modules: { get: () => ({ active: false }) },
};
globalThis.foundry = {
  utils: {},
  data: { fields: {} },
  applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: (B) => class extends B {}, DialogV2: class {} }, handlebars: {} },
};

const { styleGrant } = await import("../scripts/equipment/item-sheet/snapshot.mjs");

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};

/** A training effect double: a change on `styleProficient`, stamped from a class or not. */
const effect = ({ fromClass = false, value = "weaponShield", name = "Training" } = {}) => ({
  name,
  disabled: false,
  changes: [{ key: "flags.acks-extras.styleProficient", value }],
  getFlag: (_m, k) => (k === "fromClass" && fromClass ? "Compendium.x.y.Item.cls1" : undefined),
});
const actorWith = (effects = [], className = "Fighter") => ({
  type: "npc",
  system: { details: { class: className } },
  effects,
  items: [],
  getFlag: () => undefined,
});
const loadout = (over = {}) => ({ activeStyle: "weaponShield", styleProficient: true, ...over });

console.log("item sheet: the fighting-style row, from a class's apply");
test("the class is matched on the style's folded id", () => {
  const row = styleGrant(actorWith([effect({ fromClass: true, value: "single, Weapon & Shield" })], "Fighter"), loadout());
  assert.equal(row.src, "Fighter");
});
test("a class effect for another style does not grant this one", () => {
  const row = styleGrant(actorWith([effect({ fromClass: true, value: "dual" })]), loadout({ styleProficient: false }));
  assert.equal(row.src, "No class grants it");
});
test("a class training outranks an effect that also trains the style", () => {
  const row = styleGrant(actorWith([effect({ fromClass: false }), effect({ fromClass: true })], "Fighter"), loadout());
  assert.equal(row.src, "Fighter");
});

console.log(`\n${passed} passed`);
