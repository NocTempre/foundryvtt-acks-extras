/**
 * What an ability item minted for a stat block's proficiency says it is.
 *
 * A line whose authored `ref` names a definition resolves to the library's item
 * or to the definition built as `abilityDocument` builds it, so the minted copy
 * holds the definition's own extras, category included. A line with no `ref` is
 * minted as a namesake whose category is BLANK, which every reader answers as
 * unknown. It is never read as any one proficiency category.
 *
 * Foundry-free and book-free: every name and definition below is invented.
 * Run: node tools/importer/test-stat-block-proficiencies.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { bindMonster, loadCookbook } from "../../scripts/importer/importing.mjs";

let pass = 0;
const check = (label, fn) => {
  try {
    fn();
    pass++;
  } catch (error) {
    console.error(`FAIL ${label}`);
    throw error;
  }
};

const MODULE = "acks-extras";
const SCHEMA = "acks-cookbook/2";
const entry = (kind, name, category, extra = {}) => ({ kind, name, cite: "ZZ 1", pages: [1], book: "rr", fields: {}, meta: { category, general: kind === "kind.proficiency" }, ...extra });

const CONTENT = {
  proficiencies: {
    schema: SCHEMA,
    entries: {
      "def.prof.inventedStyle": entry("kind.proficiency", "Invented Style", "fightingStyle"),
      "def.prof.inventedHeld": entry("kind.proficiency", "Invented Held", "armorProficiency"),
    },
  },
  powers: {
    schema: SCHEMA,
    entries: { "def.power.inventedKnack": entry("kind.power", "Invented Knack", "classPower") },
  },
};
const REGISTERS = { tables: {} };

globalThis.foundry = {
  utils: {
    fetchJsonWithTimeout: async (url) => {
      const name = String(url).split("/").pop().replace(/\.json$/, "");
      if (name === "registers") return REGISTERS;
      if (name === "index") return { books: [], content: Object.keys(CONTENT) };
      if (CONTENT[name]) return structuredClone(CONTENT[name]);
      throw new Error(`404 ${url}`);
    },
    deepClone: (x) => structuredClone(x),
  },
};

/** An ability item the library holds, as a document answers for it. */
const heldItem = (id, name, extras) => {
  const flags = { [MODULE]: { cookbook: { id }, extras } };
  return {
    name,
    type: "ability",
    flags,
    getFlag: (scope, key) => flags[scope]?.[key],
    toObject: () => structuredClone({ _id: "keepOut", folder: "keepOut", sort: 9, name, type: "ability", flags }),
  };
};
globalThis.game = {
  packs: [],
  actors: [],
  items: [heldItem("def.prof.inventedHeld", "Invented Held", { category: "armorProficiency", qty: 2 })],
};

assert.ok(await loadCookbook(), "the invented cookbooks load");

const extrasOf = (item) => item.flags?.[MODULE]?.extras;
const cookbookIdOf = (item) => item.flags?.[MODULE]?.cookbook?.id;

/** One stat block's proficiencies, bound as a monster import binds them. */
const bound = (...profs) => bindMonster({ book: "mm", fields: { stats: { proficiencies: profs } } }).items.filter((i) => i.type === "ability");

/* --- bindMonster: the three tiers ------------------------------------------------------ */

const [fromCookbook, fromLibrary, fromKnack, unresolved] = bound(
  { text: "Invented Style", ref: "def.prof.inventedStyle", target: 6 },
  { text: "Invented Held", ref: "def.prof.inventedHeld" },
  { text: "Printed Knack", ref: "def.power.inventedKnack" },
  { text: "Uninvented Craft" },
);

check("a ref the cookbook carries is built with its definition's category", () => {
  assert.equal(cookbookIdOf(fromCookbook), "def.prof.inventedStyle");
  assert.equal(extrasOf(fromCookbook).category, "fightingStyle");
});

check("the creature's own throw rides the resolved item", () => {
  assert.equal(fromCookbook.system.rollTarget, 6);
  assert.equal(fromCookbook.system.roll, "1d20");
});

check("a ref the library already holds is copied whole, extras included, and leaves its filing behind", () => {
  assert.equal(cookbookIdOf(fromLibrary), "def.prof.inventedHeld");
  assert.equal(extrasOf(fromLibrary).category, "armorProficiency");
  assert.equal(extrasOf(fromLibrary).qty, 2);
  for (const key of ["_id", "folder", "sort"]) assert.equal(key in fromLibrary, false, key);
});

check("a ref to a power builds the power with its category", () => {
  assert.equal(cookbookIdOf(fromKnack), "def.power.inventedKnack");
  assert.equal(extrasOf(fromKnack).category, "classPower");
});

check("a line with no ref is a namesake of blank category, with no definition behind it", () => {
  assert.equal(unresolved.name, "Uninvented Craft");
  assert.ok(extrasOf(unresolved), "the item says so in its own extras");
  assert.equal(extrasOf(unresolved).category, "");
  assert.equal(cookbookIdOf(unresolved), undefined);
});

check("an unresolved name never reads as a proficiency", () => {
  assert.notEqual(extrasOf(unresolved).category, "proficiency");
  assert.notEqual(extrasOf(unresolved).category, undefined, "a category left absent would take the model's default");
});

check("the ref, not the printed name, names the definition", () => {
  const [item] = bound({ text: "Uninvented Craft", ref: "def.prof.inventedStyle" });
  assert.equal(cookbookIdOf(item), "def.prof.inventedStyle");
  assert.equal(item.name, "Invented Style");
});

check("a printed name no ref backs is never matched to a definition", () => {
  const [item] = bound({ text: "Invented Style" });
  assert.equal(cookbookIdOf(item), undefined);
  assert.equal(extrasOf(item).category, "");
});

check("a creature that prints no proficiency mints none", () => {
  assert.deepEqual(bound(), []);
  assert.deepEqual(bound({ text: "None" }), []);
});

/* --- the readers --------------------------------------------------------------------------- */

const { abilityContributions } = await import("../../scripts/lib/proficiency-strip.mjs");

check("the Training strip takes nothing from an unknown-category ability, whatever its name", () => {
  // The abilities API as the model answers it: the stored category, blank when none is.
  globalThis.acksExtras = {
    abilities: { selectionsOf: () => [], getExtras: (item) => ({ category: item.flags?.[MODULE]?.extras?.category ?? "" }) },
  };
  const actor = { items: [fromCookbook, fromLibrary, unresolved, { ...unresolved, name: "Invented Style", flags: {} }] };
  assert.deepEqual(abilityContributions(actor).map((c) => [c.name, c.category]), [["Invented Style", "fightingStyle"], ["Invented Held", "armorProficiency"]]);
});

/* --- the ability model and its sheet ------------------------------------------------------- */

// Only the schema's own defaults are read, so every field class is one recorder.
class Field {
  constructor(...args) {
    this.args = args;
    this.options = args[0] ?? {};
  }
}
globalThis.foundry.abstract = { DataModel: class {} };
globalThis.foundry.data = { fields: new Proxy({}, { get: () => Field }) };
const { default: AbilityExtras } = await import("../../scripts/abilities/ability-extras.mjs");

check("an ability with no stored category reads as unknown, not as a proficiency", () => {
  const field = AbilityExtras.defineSchema().category;
  assert.equal(field.options.initial, "", "the model's own default");
  assert.equal(field.options.blank, true, "a blank is a valid stored value");
  assert.ok(!Object.values(field.options.choices ?? {}).includes("unknown"), "blank is the unknown, not a vocabulary entry");
});

check("the sheet's category select offers the blank, so a save cannot stamp the first category", () => {
  const source = fs.readFileSync(new URL("../../templates/abilities/tab-mechanics.hbs", import.meta.url), "utf8");
  const select = /<select name="\{\{x\}\}\.category">([\s\S]*?)<\/select>/.exec(source)?.[1] ?? "";
  assert.match(select, /selectOptions choices\.category[^}]*\bblank=/);
});

console.log(`test-stat-block-proficiencies: ${pass} passed`);
