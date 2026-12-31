// @ts-check
/**
 * The special components a creature template's choices print (`template-parts.mjs`), and those a creature
 * has of its rolled abilities (`template-abilities.mjs`). Every creature, part and figure is invented.
 *
 * Run: node tools/importer/test-template-parts.mjs
 */
import assert from "node:assert/strict";
import { addParts, proveParts } from "../../scripts/importer/template-parts.mjs";
import { applyAbilities } from "../../scripts/monsters/template-abilities.mjs";
import { resolveActor } from "../../scripts/lib/template-logic.mjs";
import { passed, test } from "../suite.mjs";

/** @typedef {import("../../scripts/importer/template-parts.mjs").PartsStatement} PartsStatement */
/** @typedef {import("../../scripts/importer/template-parts.mjs").Made} Made */
/** @typedef {[number, number]} Span */
/** @typedef {{name: string, system: {cost: number, weight6: number}, flags: {"acks-extras": {researchEffects: string[]}}}} Part */

const TEXT = "Small ones give a quill (2 st, 7gp, charm, sway). Tiers: low 1,200gp, 3 2/6 st. Moss - green dust (any moss effects). Rolled: 4 st, 50gp, for 2 of them. Alpha: blood (haste). Beta: blood (sleep, haste). Gamma: bone (ward).";
const ABILITIES = ["alpha", "beta", "gamma"];

/** @type {(words: string, from?: number) => Span} */
const at = (words, from = 0) => {
  const start = TEXT.indexOf(words, from);
  assert.notEqual(start, -1, words);
  return [start, start + words.length];
};
/** @type {(row: string, name: string, ...effects: string[]) => {name: Span, effects: Span[]}} */
const named = (row, name, ...effects) => ({ name: at(name, at(row)[0]), effects: effects.map((words) => at(words, at(row)[0])) });

/** @type {PartsStatement} */
const PARTS = {
  section: "s",
  own: { axis: "age", parts: { small: [{ ...named("Small", "quill", "charm", "sway"), cost: at("7"), stone: at("2") }] } },
  joined: { axes: ["age", "kind"], worth: { small: { cost: at("1,200"), stone: at("3"), part: at("2/6") } }, named: { moss: named("Moss", "green dust", "any moss effects") } },
  rolled: {
    axis: "age",
    worth: { small: { cost: at("50"), stone: at("4"), count: { as: "int", at: at("2 of them")[0], to: at("2 of them")[0] + 1 } } },
    named: { alpha: named("Alpha", "blood", "haste"), beta: named("Beta", "blood", "sleep", "haste"), gamma: named("Gamma", "bone", "ward") },
  },
};

/** @type {(key: string, xp?: number) => Made["axes"][number]["options"][number]} */
const option = (key, xp) => ({ key, merge: xp ? { details: { xp } } : {}, items: [] });

/**
 * A template of two axes and three abilities, with what `parts` adds to it.
 * @param {PartsStatement} parts
 * @param {Partial<Made>} [more]
 */
function made(parts, more = {}) {
  const template = {
    axes: [{ key: "age", options: [option("small", 90), option("large")] }, { key: "kind", options: [option("moss"), option("rust")] }],
    cells: more.cells ?? [],
    menu: { rows: ABILITIES.map((label) => /** @type {{label: string, gives?: Record<string, unknown>[]}} */ ({ label })) },
  };
  addParts({ parts: { ...parts, section: "s" }, menu: { rows: ABILITIES.map((section) => ({ section })) } }, { ...template, rows: template.menu.rows, sectionText: new Map([["s", TEXT]]), grids: more.grids });
  return template;
}

/** @type {(template: ReturnType<typeof made>, choices: Record<string, string>, rolled?: string[]) => (string|number)[][]} */
const generated = (template, choices, rolled = []) => {
  const creature = resolveActor(template, choices, {});
  applyAbilities(creature, { template: { system: template }, choices, picks: template.menu.rows.filter(({ label }) => rolled.includes(label)).toSorted((a, b) => rolled.indexOf(a.label) - rolled.indexOf(b.label)) });
  return /** @type {Part[]} */ (/** @type {unknown} */ (creature.items)).map(({ name, system, flags }) => [name, system.cost, system.weight6, flags["acks-extras"].researchEffects.join("/")]);
};

test("an option's own part and the part two choices print between them", () => {
  const template = made(PARTS);
  assert.deepEqual(generated(template, { age: "small", kind: "moss" }), [["Quill", 7, 12, "charm/sway"], ["Green dust", 1200, 20, "any moss effects"]]);
  assert.deepEqual(generated(template, { age: "small", kind: "rust" }), [["Quill", 7, 12, "charm/sway"]]);
  assert.deepEqual(generated(template, { age: "large", kind: "moss" }), []);
});

test("a shared part is worth both and counts for both, and no more parts come than the option allows", () => {
  const template = made(PARTS.rolled ? { rolled: PARTS.rolled } : {});
  const choices = { age: "small", kind: "moss" };
  assert.deepEqual(generated(template, choices, ["alpha", "beta", "gamma"]), [["Blood", 100, 48, "haste/sleep"]]);
  assert.deepEqual(generated(template, choices, ["alpha", "gamma"]), [["Blood", 50, 24, "haste"], ["Bone", 50, 24, "ward"]]);
  Object.assign(template.axes[0]?.options[0]?.gives?.[0] ?? {}, { choose: 1 });
  assert.deepEqual(generated(template, choices, ["gamma", "alpha"]), [["Bone", 50, 24, "ward"]]);
  assert.deepEqual(generated(template, { age: "large", kind: "moss" }, ["alpha"]), []);
});

test("a part with no printed worth takes the award of each cell, and none without the page's row", () => {
  /** @type {(cells?: {[column: string]: unknown}) => number[][][]} */
  const worth = (row) => {
    const cells = [{ by: ["age", "speech"], key: "small|speaks", merge: { details: { xp: 130 } }, items: [] }, { by: ["age", "speech"], key: "small|silent", merge: {}, items: [] }];
    const template = made({ award: { axis: "age", grid: "g", effects: [[0, 9]] } }, { cells, grids: { g: { rows: row ? [{ cells: row }] : [] } } });
    return template.cells.map(({ items }) => /** @type {Part[]} */ (items).map(({ system }) => [system.cost, system.weight6]));
  };
  assert.deepEqual(worth({ name: "ooze", effects: "all gloom" }), [[[130, 0]], [[90, 0]]]);
  assert.deepEqual(worth(), [[], []]);
});

test("a stated place that reads no component is named by its option", () => {
  proveParts(PARTS, [{ section: "s", text: TEXT }]);
  assert.throws(() => {
    proveParts(PARTS, [{ section: "s", text: `Not ${TEXT}` }]);
  }, /small/u);
});
console.log(`template parts: ${passed} passed`);
