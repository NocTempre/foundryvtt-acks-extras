/**
 * The encounter recipe an entry states of a creature's own Combat and Ecology
 * prose (`importer/ecology-recipe.mjs`): every part kind, a part whose place no
 * longer holds what is stated (no part, no failure), the key a Role cell is
 * filed under, the sentences a part was read from, a repair clearing a recipe
 * the page no longer yields, and the data model declaring every field a part
 * stores. The people is invented (`recipe-mock.mjs`); the real pages are read
 * by `check-ecology-recipe.mjs`.
 */
import assert from "node:assert/strict";
import { listWord } from "../lang-mock.mjs";
import { encounterRecipe, attachRecipe, recipeReadStamp, memberVariant, RECIPE_BASIS } from "../../scripts/importer/ecology-recipe.mjs";
import { partSentences, readParts, partKind } from "../../scripts/monsters/recipe-parts.mjs";
import { CELLS, invented as read, placer, textOf } from "./recipe-mock.mjs";
import { refreshPlan, REPAIR } from "../../scripts/importer/refresh.mjs";
import { RECIPE_ROLES, RECIPE_BASES, RECIPE_STATES, RECIPE_PLACES, RECIPE_ROUNDS } from "../../scripts/monsters/config.mjs";

Object.assign(globalThis, { game: { i18n: { localize: listWord } } });

const MODULE = "acks-extras";

const byKey = (recipe) => Object.fromEntries(recipe.map((p) => [p.key, p]));
/** The fields a stored part carries, in the order the reader writes them. */
const FIELDS = ["key", "origin", "label", "role", "source", "count", "chance", "when", "branch", "moraleWhileAlive", "fixedHp", "cite", "basis"];

let passed = 0;
const check = (name, fn) => {
  fn();
  passed++;
};

/* ---- every part kind, in the stored shape ---- */

const recipe = read();
const parts = byKey(recipe);

check("every part carries every field, its page reference and its basis", () => {
  for (const p of recipe) {
    assert.deepEqual(Object.keys(p), FIELDS, p.key);
    assert.equal(p.cite, "XX p.1", p.key);
    assert.equal(p.basis, "page", p.key);
    assert.ok(Object.hasOwn(RECIPE_ROLES, p.role), p.key);
  }
  assert.equal(RECIPE_BASIS, "page");
});

check("the split: each share with its own rounding, over the units the sentence names", () => {
  assert.equal(parts.archers.role, "body");
  assert.deepEqual(parts.archers.count, { dice: "", literal: null, ratioOf: "unit", percent: 35, round: "down", perUnit: "", forEvery: null });
  assert.deepEqual(parts.warriors.count, { dice: "", literal: null, ratioOf: "unit", percent: 65, round: "up", perUnit: "", forEvery: null });
  assert.deepEqual(parts.archers.when.units, ["gang", "warband"]);
  assert.equal(partKind(parts.archers), "split");
});

check("a leader per unit, naming the Role cell, with the chieftain carrying the morale bonus", () => {
  assert.equal(parts["leader-champion"].source.templateCell, "zorb|champion");
  assert.equal(parts["leader-champion"].count.literal, 2);
  assert.deepEqual(parts["leader-champion"].when.units, ["gang"]);
  assert.deepEqual(parts["leader-subChieftain"].when.units, ["warband"]);
  assert.equal(parts["leader-subChieftain"].count.literal, 1);
  assert.deepEqual(parts["leader-chieftain"].when.units, ["lair", "village"]);
  assert.equal(parts["leader-chieftain"].moraleWhileAlive, 4);
  assert.equal(parts["leader-champion"].moraleWhileAlive, null);
  assert.equal(parts["leader-subChieftain"].moraleWhileAlive, null);
});

check("dependants: a share of every body per word, the rounding blank where the page prints none", () => {
  assert.equal(parts["dependant-drudge"].role, "dependant");
  assert.equal(parts["dependant-drudge"].source.templateCell, "zorb|drudge");
  assert.deepEqual(parts["dependant-drudge"].count, { dice: "", literal: null, ratioOf: "bodies", percent: 150, round: "", perUnit: "", forEvery: null });
  assert.equal(parts["dependant-whelp"].count.percent, 85);
  assert.equal(parts["dependant-whelp"].source.templateCell, "zorb|whelp");
  assert.deepEqual(parts["dependant-whelp"].when.units, ["lair", "village"]);
});

check("village guard beasts: chance, dice, and the creature as printed, per clause", () => {
  assert.equal(parts["guard-mossy-blimps"].role, "guard");
  assert.deepEqual(parts["guard-mossy-blimps"].source, { uuid: "", templateCell: "", stat: "", name: "mossy blimps" });
  assert.equal(parts["guard-mossy-blimps"].count.dice, "2d12");
  assert.equal(parts["guard-mossy-blimps"].chance, 41);
  assert.equal(parts["guard-tall-zorbles"].count.dice, "1d5+2");
  assert.equal(parts["guard-tall-zorbles"].chance, 17);
  assert.equal(parts["guard-tall-zorbles"].source.name, "tall zorbles");
  assert.deepEqual(parts["guard-mossy-blimps"].when.units, ["village"]);
  assert.equal(parts["guard-mossy-blimps"].branch.group, "");
});

check("the chieftain's escort points at the Role cell it is equivalent to", () => {
  assert.equal(partKind(parts["chieftain-guard"]), "chieftainGuard");
  assert.equal(parts["chieftain-guard"].source.templateCell, "zorb|champion");
  assert.equal(parts["chieftain-guard"].count.dice, "3d8");
  assert.equal(parts["chieftain-guard"].chance, null);
  assert.deepEqual(parts["chieftain-guard"].when.units, ["village"]);
});

check("captives: chance, dice, and the unit the dice is rolled for", () => {
  assert.equal(parts.captives.role, "captive");
  assert.equal(parts.captives.chance, 88);
  assert.equal(parts.captives.count.dice, "2d8");
  assert.equal(parts.captives.count.perUnit, "gang");
  assert.equal(parts.captives.source.name, "bound captives");
});

check("casters: each chance, the part pointing at the Role cell that holds the level die", () => {
  assert.equal(parts["caster-shaman"].chance, 29);
  assert.equal(parts["caster-shaman"].source.templateCell, "zorb|shaman");
  assert.equal(parts["caster-witchDoctor"].chance, 12);
  assert.equal(parts["caster-witchDoctor"].source.templateCell, "zorb|witchDoctor");
  assert.equal(parts["caster-shaman"].count.literal, 1);
  assert.deepEqual(parts["caster-shaman"].when.units, ["village"]);
});

check("the encounter lines' sizes: a body count, and the unit a side counts, each with its state and place", () => {
  assert.deepEqual(parts["size-dungeon-wandering"].role, "body");
  assert.equal(parts["size-dungeon-wandering"].count.dice, "2d7");
  assert.deepEqual(parts["size-dungeon-wandering"].when, { state: "wandering", place: "dungeon", units: ["pod"] });
  assert.equal(parts["size-dungeon-lair"].role, "unit");
  assert.equal(parts["size-dungeon-lair"].source.name, "cell");
  assert.equal(parts["size-dungeon-lair"].count.dice, "2d3");
  assert.deepEqual(parts["size-dungeon-lair"].when.units, ["nest"]);
  assert.ok(!("size-wilderness-wandering" in parts), "a side with no figure adds no part");
  assert.ok(Object.hasOwn(RECIPE_STATES, "lair") && Object.hasOwn(RECIPE_PLACES, "dungeon") && Object.hasOwn(RECIPE_ROUNDS, "up") && Object.hasOwn(RECIPE_BASES, "page"));
});

check("a single-figure count is a literal, and the bare lair side of a line counted in units reads as a unit", () => {
  const r = byKey(read({ encounter: { dungeon: { wandering: { noun: "pod", number: "4", unit: "" }, lair: { noun: "nest", number: "1", unit: "pod" } } } }));
  assert.equal(r["size-dungeon-wandering"].count.literal, 4);
  assert.equal(r["size-dungeon-wandering"].count.dice, "");
  assert.equal(r["size-dungeon-lair"].source.name, "pod");
});

/** The parts one invented sentence states. */
/** @typedef {(at: ReturnType<typeof placer>) => object[]} Stated */
const said = (/** @type {string} */ text, /** @type {Stated} */ cells) => readParts(cells(placer(text)).map((p) => /** @type {(typeof CELLS)[number]} */ ({ in: "ecology", units: [], ...p })), () => text);
const madeOf = (/** @type {string} */ text, /** @type {Stated} */ cells) => encounterRecipe({ parts: said(text, cells).parts, variant: "zorb" });

check("alternatives share one chance and one branch group, with no band invented", () => {
  const r = madeOf("There is a 23% chance for 3d7 mossy blimps or 5 tall zorbles.", (at) => ["3d7 [mossy blimps]", "5 [tall zorbles]"].map((label, i) => ({
    kind: "guard", or: "guard-or-1", label: at("printed", label), count: { number: at("dice", ["for [3d7]", "or [5] tall"][i]) }, chance: at("int", "[23]%"),
  })));
  assert.deepEqual(r.map((p) => [p.key, p.chance, p.branch]), [["guard-mossy-blimps", 23, { group: "guard-or-1", band: "" }], ["guard-tall-zorbles", 23, { group: "guard-or-1", band: "" }]]);
  assert.deepEqual([r[1].count.literal, r[1].count.dice], [5, ""], "a plain figure is a literal");
});

check("a dependant printed as a die for every so many of the creature's own kind, and one with no role of its own", () => {
  const [every, named] = madeOf("Zorbs have 3d5 whelps for every 40 zorbs and a militia of 60%.", (at) => [
    { kind: "dependant", role: "whelp", of: "bodies", label: at("printed", "[whelps]"), count: { number: at("dice", "[3d5]"), forEvery: at("int", "[40]") } },
    { kind: "dependant", of: "bodies", label: at("printed", "[militia]"), count: { percent: at("int", "[60]%") } },
  ]);
  assert.deepEqual(every.count, { dice: "3d5", literal: null, ratioOf: "bodies", percent: null, round: "", perUnit: "", forEvery: 40 });
  assert.equal(parts["dependant-drudge"].count.forEvery, null, "blank where the page prints no such count");
  assert.deepEqual([named.key, named.source.name, named.source.templateCell], ["dependant-militia", "militia", ""]);
});

check("an escort: a rank's Role cell per unit, or a creature as printed; one where the page counts none", () => {
  const [rank, creature] = madeOf("With him go an extra sub-chieftain for every warband and 2d4 mossy blimps.", (at) => [
    { kind: "escort", as: "subChieftain", label: at("printed", "[sub-chieftain]"), count: { perUnit: at("word", "[warband]") } },
    { kind: "escort", label: at("printed", "[mossy blimps]"), count: { number: at("dice", "[2d4]") } },
  ]);
  assert.deepEqual([rank.key, rank.source.templateCell, rank.count.literal, rank.count.perUnit], ["escort-sub-chieftain", "zorb|subChieftain", 1, "warband"]);
  assert.deepEqual([creature.key, creature.source.name, creature.count.dice, creature.count.literal], ["escort-mossy-blimps", "mossy blimps", "2d4", null]);
  assert.equal(partKind(rank), "chieftainGuard");
});

check("a morale penalty keeps its printed sign, and a guard the place its sentence puts it in", () => {
  const [p] = madeOf("In a wilderness lair a mossy blimp gives a -3 penalty.", (at) => [
    { kind: "guard", label: at("printed", "[mossy blimp]"), units: [at("word", "[lair]"), at("word", "[lair]")], place: at("word", "[wilderness]"), morale: at("int", "[-3]") },
  ]);
  assert.deepEqual([p.moraleWhileAlive, p.when.place, p.when.units], [-3, "wilderness", ["lair"]], "a unit named twice is one");
});

check("the variant key files the Role cells, and none leaves the role alone", () => {
  assert.equal(byKey(read({ variant: "other" }))["leader-champion"].source.templateCell, "other|champion");
  assert.equal(byKey(read({ variant: "" }))["leader-champion"].source.templateCell, "champion");
});

check("a part whose place does not hold its kind is left out and named; every other stays", () => {
  for (const [i, cells] of CELLS.entries()) {
    const label = { ...cells, chance: cells.label };
    const { problems } = readParts(CELLS.with(i, { ...label, chance: { ...cells.label, as: "int" } }), textOf);
    assert.deepEqual(problems, [`part ${i + 1} (${cells.kind} ${cells.role ?? ""}) does not read`]);
    const left = byKey(read({ cells: CELLS.with(i, { ...label, chance: { ...cells.label, as: "int" } }) }));
    assert.equal(Object.keys(left).length, recipe.length - 1);
  }
});

check("a creature that states no part has no recipe, whatever its encounter lines count", () => {
  assert.deepEqual(read({ cells: [] }), []);
  assert.deepEqual(encounterRecipe({}), []);
});

/* ---- a repair clears a recipe the page no longer yields ---- */

const heldExtras = { encounter: { lairChance: 10, recipe } };

check("attachRecipe leaves a creature with no parts as it is, and sets the list under encounter otherwise", () => {
  const extras = { encounter: { lairChance: 10 }, description: {} };
  assert.equal(attachRecipe(extras, []), extras);
  assert.deepEqual(attachRecipe(extras, recipe).encounter.lairChance, 10);
  assert.equal(attachRecipe({}, recipe).encounter.recipe, recipe);
});

check("a repair whose build reads no recipe clears the parts the import wrote and keeps a part a hand changed", () => {
  const source = { type: "monster", system: {}, flags: { [MODULE]: { extras: heldExtras } } };
  const build = (extras) => ({ type: "monster", system: {}, flags: { [MODULE]: { extras } } });
  const cleared = refreshPlan(source, build({ encounter: { lairChance: 10 } }), REPAIR.monster);
  assert.deepEqual(cleared.update.flags[MODULE].extras.encounter.recipe, [], "no list in the build, an empty one in the update");
  assert.equal(cleared.update.flags[MODULE].extras.encounter.lairChance, 10);
  const hand = { ...recipe[1], key: "_qa1", origin: "" };
  const kept = refreshPlan({ ...source, flags: { [MODULE]: { extras: { encounter: { recipe: [...recipe, hand] } } } } }, build({ encounter: { lairChance: 10 } }), REPAIR.monster);
  assert.deepEqual(kept.update.flags[MODULE].extras.encounter.recipe, [hand]);
  const bare = refreshPlan({ ...source, flags: { [MODULE]: { extras: { encounter: {} } } } }, build({ encounter: { lairChance: 10 } }), REPAIR.monster);
  assert.equal(bare.update.flags[MODULE].extras.encounter.recipe, undefined, "a document holding none gets no list written");
});

/* ---- origin, the sentence report, the guard keys and the read copy ---- */

check("every part the reader writes carries the register origin", () => {
  assert.ok(recipe.length > 0 && recipe.every((p) => p.origin === "register"));
});

check("a creature word named twice keeps both parts, the second under a numbered suffix", () => {
  const r = read({ cells: [CELLS[8], CELLS[8]] }).filter((p) => p.role === "guard");
  assert.deepEqual(r.map((p) => p.key), ["guard-mossy-blimps", "guard-mossy-blimps-2"]);
});

check("a part names the sentences its places stand in, its units' left out; none once the text has changed", () => {
  const text = textOf("ecology");
  const ends = [...text.matchAll(/\. ?/gu)].map((m) => m.index + 1);
  const sentences = { ecology: ends.map((to, i) => ({ at: i ? (ends[i - 1] ?? 0) + 1 : 0, to })) };
  const from = partSentences(CELLS, sentences, textOf);
  assert.deepEqual(from["leader-chieftain"], [{ field: "ecology", index: 2 }, { field: "ecology", index: 3 }], "what made it, then its morale bonus");
  assert.deepEqual(from["chieftain-guard"], [{ field: "ecology", index: 6 }]);
  assert.deepEqual(from.archers, [], "a section with no sentences given");
  assert.deepEqual(partSentences(CELLS, sentences, (section) => `x${textOf(section)}`), {});
  assert.deepEqual(partSentences(undefined, sentences, textOf), {});
});

check("the read copy is the recipe whole, kept apart from the parts, and an empty copy is written only on request", () => {
  const stamp = recipeReadStamp(recipe);
  assert.deepEqual(stamp, { read: { recipe } });
  assert.notEqual(stamp.read.recipe, recipe, "a copy, so a later edit of the parts leaves it as read");
  assert.notEqual(stamp.read.recipe[0], recipe[0]);
  assert.deepEqual(recipeReadStamp([]), {});
  assert.deepEqual(recipeReadStamp([], { replace: true }), { read: { recipe: [] } });
});

/* ---- the key the Role cells are filed under, on every path ---- */

check("a member's variant is found in the cookbooks it is declared in, and an entry in no family has none", () => {
  const books = [{ families: { "x.famA": { members: [{ id: "x.a1", variant: "Alpha" }, { id: "x.a2", variant: "Beta Two" }] } } }, {}];
  assert.equal(memberVariant("x.a2", books), "Beta Two");
  assert.equal(memberVariant("x.zzz", books), null);
  assert.equal(memberVariant("x.a1", undefined), null);
});

/* ---- the data model declares every field a part stores ---- */

{
  // The data model is built against a stand-in for Foundry's field classes: each keeps its constructor arguments, so the declared shape can be read back.
  class Field {
    constructor(options, extra) {
      this.options = options;
      this.extra = extra;
    }
  }
  class SchemaField extends Field {}
  class ArrayField extends Field {}
  globalThis.foundry = {
    abstract: { DataModel: class {} },
    data: { fields: new Proxy({ SchemaField, ArrayField }, { get: (t, k) => t[k] ??= class extends Field {} }) },
    utils: new Proxy({}, { get: () => () => ({}) }),
  };
  const { default: MonsterExtras } = await import("../../scripts/monsters/monster-extras.mjs");
  const schema = MonsterExtras.defineSchema();
  delete globalThis.foundry;
  const recipeField = schema.encounter.options.recipe;
  assert.ok(recipeField instanceof ArrayField, "the recipe is a list");
  assert.ok(recipeField.options instanceof SchemaField, "of parts");
  const f = recipeField.options.options;
  const sample = recipe.find((p) => p.key === "size-dungeon-lair");
  assert.deepEqual(Object.keys(f), FIELDS);
  for (const field of ["source", "count", "when", "branch"]) {
    assert.deepEqual(Object.keys(f[field].options), Object.keys(sample[field]), field);
  }
  assert.ok(f.when.options.units instanceof ArrayField, "the units are a list of words");
  assert.deepEqual(Object.keys(f.role.options.choices), Object.keys(RECIPE_ROLES));
  assert.deepEqual(Object.keys(f.role.options.choices).slice(-2), ["mount", "beast"], "a mount and a beast are roles a part may take");
  assert.deepEqual(f.role.options.choices.mount, "Mount");
  assert.ok(Object.values(f.role.options.choices).every((label) => typeof label === "string" && label), "every role carries a label");
  assert.ok(f.origin.options && "origin" in f, "a part declares its origin");
  assert.deepEqual(Object.keys(f.basis.options.choices), Object.keys(RECIPE_BASES));
  assert.deepEqual(Object.keys(f.count.options.round.options.choices), Object.keys(RECIPE_ROUNDS));
  assert.deepEqual(Object.keys(f.when.options.state.options.choices), Object.keys(RECIPE_STATES));
  assert.deepEqual(Object.keys(f.when.options.place.options.choices), Object.keys(RECIPE_PLACES));
  for (const p of recipe) {
    assert.ok(p.role in RECIPE_ROLES && p.basis in RECIPE_BASES, p.key);
    assert.ok(p.count.round === "" || p.count.round in RECIPE_ROUNDS, p.key);
    assert.ok(p.when.state === "" || p.when.state in RECIPE_STATES, p.key);
    assert.ok(p.when.place === "" || p.when.place in RECIPE_PLACES, p.key);
  }
  passed++;
}

console.log(`ecology recipe: ${passed} checks passed`);
