/**
 * The spell extraction channel, offline: a spell register row's `effects` and
 * `values` materialize from the seat's own prose (`materializeEffects`), a
 * missed capture under `onMiss: "blank"` leaves the field unset and the row
 * kept, `bindSpell` writes rows only for a spell with authored extractions and
 * stamps them, and a repair replaces the stamped rows and keeps a Judge's.
 *
 * Every spell, sentence and number here is invented. Whatever compares the
 * extractions to the printed book is a rules test, which stays on the machine
 * that owns the books (`tools/rules-tests/`, gitignored).
 */
import assert from "node:assert/strict";
import { listWord } from "../lang-mock.mjs";
import { readFileSync } from "node:fs";
import { materializeEffects } from "../../scripts/importer/executor.mjs";
import { inksOf } from "../../scripts/importer/transforms/attack-records.mjs";
import { bindSpell, bindSpellNamed, summonNamesOf } from "../../scripts/importer/importing/variations.mjs";
import { REPAIR, decidedPolicy, mergeRowsByOrigin, refreshPlan, rowTakeKey } from "../../scripts/importer/refresh.mjs";
import { MODULE_ID } from "../../scripts/importer/constants.mjs";
import { VOCAB } from "../../scripts/importer/arb/terms.mjs";
import { SPELL_NARROWING_WORDS, spellExtractionProblems, spellcastingModProblems } from "./spell-extraction-rules.mjs";

Object.assign(globalThis, { game: { i18n: { localize: listWord } } });

let n = 0;
const t = (name, fn) => {
  fn();
  n++;
  console.log(`ok - ${name}`);
};
const paras = (...lines) => lines.map((text) => ({ text }));

// An invented spell. Its prose is made up, with welded words and a curly apostrophe as extraction leaves them.
const PROSE = paras(
  "This spell hurls a cone of glittering frost with a 15’ radius. Every living creature caught in the cone is allowed a Death save.",
  "A creature that fails takes 2d8 + 3 extraordinary acidic damage and is chilled. A creature that saves takes half.",
);
const DICE = "\\d+\\s*d\\s*\\d+(?:\\s*[+-]\\s*\\d+)?";
const ROW = {
  key: "scorch",
  type: "damage",
  appliesTo: "area",
  saveEffect: "half",
  delivery: "none",
  lasts: "instant",
  from: [
    { into: "roll", pattern: `takes\\s*(${DICE})` },
    { into: "damage", pattern: `takes\\s*${DICE}\\s*(?:extraordinary\\s*)?(\\w+)\\s*damage` },
    { into: "extraordinary", pattern: "extraordinary\\s*\\w+\\s*damage" },
  ],
};
const VALUES = {
  target: { model: "area", area: { shape: "cone", measure: "radius" } },
  save: { effect: "half", kind: "save", perTarget: true },
  from: [
    { into: "save.category", pattern: "allowed\\s*an?\\s*(\\w+)\\s*save" },
    { into: "target.area.size", pattern: "with\\s*an?\\s*(\\d+)\\S?\\s*radius" },
    { into: "target.filters", pattern: "every\\s*(\\w+)\\s*creature" },
  ],
};

t("a spell row materializes its dice, damage type and mark from the prose, whitespace removed", () => {
  const [row] = materializeEffects([{ ...ROW, onMiss: "blank" }], PROSE);
  assert.equal(row.roll, "2d8+3");
  assert.deepEqual(row.damage, ["acidic"]);
  assert.equal(row.extraordinary, true);
  assert.equal(row.unread, undefined, "nothing missed, nothing listed");
  assert.equal(row.onMiss, undefined, "onMiss never rides into the world");
  assert.equal(row.saveEffect, "half", "the structure ships as authored");
});

t("a values spec materializes a SpellExtras fragment, at any depth, without writing through the extraction", () => {
  const spec = { ...VALUES, onMiss: "blank" };
  const [frag] = materializeEffects([spec], PROSE);
  assert.equal(frag.save.category, "death");
  assert.deepEqual(frag.save.effect, "half", "the extraction's own structure is kept beside the located category");
  assert.deepEqual(frag.target.area.size, { kind: "flat", flat: 15 });
  assert.equal(frag.target.area.shape, "cone");
  assert.equal(frag.target.area.measure, "radius", "the authored measure rides beside the located size");
  assert.deepEqual(frag.target.filters, ["living"]);
  assert.equal(spec.target.area.size, undefined, "the shared extraction object is copied, never written through");
  assert.equal(spec.save.category, undefined);
});

t("a plural whose singular is spelled otherwise still names its target, and a weapon category keeps its key's own word", () => {
  assert.partialDeepStrictEqual(materializeEffects([{ ...VALUES, onMiss: "blank", from: [{ into: "target.filters", pattern: "affects\\s*(\\w+\\s*and\\s*\\w+)" }] }], paras("It affects allies and enemies.")), [{ target: { filters: ["ally", "enemy"] } }]);
  assert.equal(VOCAB.weaponCategory.unarmed, "unarmed");
});

t("under onMiss blank a missed locator leaves its field unset, lists it as unread, and keeps the row", () => {
  const prose = paras("A creature that fails takes 2d8 + 3 acidic damage.");
  const [row] = materializeEffects([{ ...ROW, onMiss: "blank" }], prose);
  assert.ok(row, "the row is kept");
  assert.equal(row.roll, "2d8+3", "the locators after a miss still read");
  assert.deepEqual(row.damage, ["acidic"]);
  assert.ok(!("extraordinary" in row), "the missed field is unset, not false");
  assert.deepEqual(row.unread, ["extraordinary"]);
  assert.equal(row.delivery, "none");
});

t("a damage mark's quality is read from its ink, and never from the prose", () => {
  const spec = { ...ROW, onMiss: "blank", from: [...ROW.from.slice(0, 2), { into: "extraordinary", pattern: "(extraordinary|mundane)\\s*\\w+\\s*damage" }] };
  /** @type {(quality?: string) => {extraordinary?: boolean, damage?: string[], unread?: string[]}} */
  const read = (quality) => materializeEffects([spec], [{ text: "It takes 2d8 acidic damage.", ...(quality ? { marked: `It takes 2d8 ${quality} acidic damage.` } : {}) }])[0];
  assert.deepEqual([read("extraordinary").extraordinary, read("mundane").extraordinary, read().unread], [true, false, ["extraordinary"]]);
  assert.deepEqual(read("extraordinary").damage, ["acidic"], "the other locators read the prose as it stands");
});

t("each row of a template reads its own match's mark, and only damage its page tags neither way states its mark, as mundane", () => {
  const spec = { key: "hit", type: "damage", each: { pattern: "\\w+:\\s*\\d+d\\d+\\s*\\w+" }, from: [{ into: "extraordinary", pattern: "\\d+d\\d+\\s*(extraordinary|mundane)" }] };
  const rows = /** @type {{extraordinary?: boolean}[]} */ (materializeEffects([spec], [{ text: "low: 1d6 cold high: 2d6 fire", marked: "low: 1d6 mundane cold high: 2d6 extraordinary fire" }]));
  assert.deepEqual(rows.map(({ extraordinary }) => extraordinary), [false, true]);
  const said = (/** @type {object} */ more) => spellExtractionProblems({ effects: [{ key: "hit", type: "damage", ...more }] }).filter((/** @type {string} */ one) => one.includes("extraordinary"));
  assert.deepEqual([said({ extraordinary: false }).length, said({ extraordinary: true }).length, said({ extraordinary: false, from: spec.from }).length], [0, 1, 1]);
});

t("a page's marks pair with their inks one to one, or not at all", () => {
  const items = [{ str: "1d6 *" }, { str: "+" }];
  const inked = [{ text: "*", fill: "red" }, { text: "+", fill: "black" }];
  const marks = new Set(["*", "+"]);
  assert.deepEqual([...(inksOf(items, inked, marks) ?? new Map()).values()], ["red", "black"]);
  assert.equal(inksOf(items, [...inked].reverse(), marks), null);
  assert.equal(inksOf(items, inked.slice(1), marks), null);
});

t("a word no vocabulary member answers to, and a malformed dice capture, are misses", () => {
  const word = paras("A creature takes 2d8 vermilion damage.");
  const [a] = materializeEffects([{ ...ROW, onMiss: "blank" }], word);
  assert.equal(a.roll, "2d8");
  assert.ok(!("damage" in a));
  assert.deepEqual(a.unread, ["damage", "extraordinary"]);
  const [b] = materializeEffects(
    [{ type: "damage", onMiss: "blank", from: { into: "roll", pattern: "takes\\s*(\\w+)\\s*damage" } }],
    paras("It takes heavy damage."),
  );
  assert.deepEqual(b.unread, ["roll"], "a word is no dice formula");
});

t("a bookless import under onMiss blank keeps every row with every locator unread", () => {
  const [row] = materializeEffects([{ ...ROW, onMiss: "blank" }], []);
  assert.deepEqual(row.unread, ["roll", "damage", "extraordinary"]);
});

t("without onMiss a missed locator still drops the whole row", () => {
  const prose = paras("A creature that fails takes 2d8 + 3 acidic damage.");
  assert.deepEqual(materializeEffects([ROW], prose), []);
  assert.equal(materializeEffects([ROW], PROSE).length, 1, "the same extraction on a page that prints every part keeps it");
});

t("a field that is not locatable drops the row even under onMiss blank", () => {
  assert.deepEqual(materializeEffects([{ type: "damage", onMiss: "blank", from: { into: "saveEffect", pattern: "x" } }], PROSE), []);
});

/* -------------------------------------------- */
/*  bindSpell                                    */
/* -------------------------------------------- */

const STAT = "Arcane 3 Type: blast Range: 60’ Duration: instantaneous";
const nodeFor = (specs, valueSpecs) => ({
  fields: {
    name: { title: "Glimmerfrost" },
    stat: STAT,
    description: PROSE,
    // What `executeEntry` leaves on a node: the extraction's rows, else the scan's guesses.
    effects: specs ? materializeEffects(specs, PROSE) : [{ type: "damage", roll: "1d6", unread: undefined, guessed: true }],
    ...(valueSpecs ? { values: materializeEffects(valueSpecs, PROSE) } : {}),
  },
});
const entryFor = (specs, valueSpecs) => ({
  id: "def.spell.glimmerfrost",
  name: "Glimmerfrost",
  cite: "TT p.1",
  fields: {
    ...(specs ? { effects: { op: "effects", specs } } : {}),
    ...(valueSpecs ? { values: { op: "effects", specs: valueSpecs } } : {}),
  },
});

t("bindSpell writes the extraction's rows stamped as the register's, and merges the values into the primitive", () => {
  const specs = [{ ...ROW, onMiss: "blank" }];
  const values = [{ ...VALUES, onMiss: "blank" }];
  const built = bindSpell(entryFor(specs, values), nodeFor(specs, values), "def.spell.glimmerfrost");
  const spell = built.flags[MODULE_ID].spell;
  assert.equal(spell.effects.length, 1);
  assert.equal(spell.effects[0].origin, "register");
  assert.equal(spell.effects[0].key, "scorch", "the authored key rides into the row");
  assert.equal(spell.effects[0].roll, "2d8+3");
  assert.equal(spell.save.category, "death");
  assert.equal(spell.save.kind, "save");
  assert.deepEqual(spell.target.area.size, { kind: "flat", flat: 15 });
  assert.equal(spell.type, "blast", "the stat block's own fields survive the merge");
  assert.ok(!("unread" in spell), "a fragment's unread list is not a field of the primitive");
});

t("bindSpell writes no rows for a spell with no authored extraction, whatever the scan guessed", () => {
  const built = bindSpell(entryFor(null, null), nodeFor(null, null), "def.spell.glimmerfrost");
  assert.ok(!("effects" in built.flags[MODULE_ID].spell));
});

t("a spell whose extraction dropped every row still binds with no rows", () => {
  const specs = [ROW];
  const bare = nodeFor(specs, null);
  bare.fields.description = paras("Nothing printed here matches.");
  bare.fields.effects = materializeEffects(specs, bare.fields.description);
  const built = bindSpell(entryFor(specs, null), bare, "def.spell.glimmerfrost");
  assert.deepEqual(built.flags[MODULE_ID].spell.effects, []);
});

/* -------------------------------------------- */
/*  repair by origin and key                     */
/* -------------------------------------------- */

const register = (roll) => ({ type: "damage", roll, origin: "register" });
const reg = (key, roll) => ({ key, type: "damage", roll, origin: "register" });
const judge = { type: "heal", roll: "1d4", origin: "" };
const edited0 = { type: "damage", roll: "9d9", origin: "" };
const own = { key: "_abcd1234", type: "damage", roll: "7d7", origin: "" };
const edited = (key, roll = "9d9") => ({ key, type: "damage", roll, origin: "" });
const stored = (rows, { retired, spell = {}, read } = {}) => ({
  type: "spell",
  system: {},
  flags: { [MODULE_ID]: { spell: { ...spell, effects: rows, ...(retired ? { retired } : {}) }, ...(read ? { cookbook: { read: { spell: read } } } : {}) } },
});
const freshBuild = (rows, { spell = {}, read } = {}) => ({
  type: "spell",
  system: {},
  flags: { [MODULE_ID]: { spell: { ...spell, ...(rows ? { effects: rows } : {}) }, ...(read ? { cookbook: { read: { spell: read } } } : {}) } },
});
const rowsAfter = (plan) => plan.update.flags[MODULE_ID].spell.effects;

t("a repair replaces the register's rows from the fresh bind and keeps a Judge's, in order", () => {
  const plan = refreshPlan(stored([judge, register("1d1"), edited0]), freshBuild([register("2d2"), register("3d3")]), REPAIR.spell);
  assert.deepEqual(rowsAfter(plan), [judge, register("2d2"), register("3d3"), edited0]);
});

t("a row's effects list rides the extraction through materialization, bindSpell and a repair, beside a located field", () => {
  const spec = { key: "hold", type: "afflictionDelay", appliesTo: "recipient", effects: ["disease", "poison"], lasts: "duration", onMiss: "blank", from: [{ into: "value", pattern: "with\\s*a\\s*(\\d+)\\W+\\s*radius" }] };
  assert.deepEqual(spellExtractionProblems({ effects: [spec] }), []);
  const [made] = materializeEffects([spec], PROSE);
  assert.deepEqual(made.effects, ["disease", "poison"]);
  assert.deepEqual(made.value, { kind: "flat", flat: 15 }, "the located field rides beside it");
  const bound = bindSpell(entryFor([spec], null), nodeFor([spec], null), "def.spell.glimmerfrost").flags[MODULE_ID].spell.effects[0];
  assert.deepEqual([bound.effects, bound.type, bound.origin], [["disease", "poison"], "afflictionDelay", "register"]);
  const plan = refreshPlan(stored([{ ...bound, effects: ["disease"] }]), freshBuild([bound]), REPAIR.spell);
  assert.deepEqual(rowsAfter(plan)[0].effects, ["disease", "poison"], "the register's row replaces the stored one whole");
});

t("a stamped row with no key is replaced, and so is one whose key the build no longer has", () => {
  const { rows, kept } = mergeRowsByOrigin([register("1d1"), judge, reg("gone", "5d5")], [reg("a", "2d2"), reg("b", "3d3")]);
  assert.deepEqual(rows, [reg("a", "2d2"), reg("b", "3d3"), judge]);
  assert.deepEqual(kept, []);
});

t("a stamped row is replaced by the fresh row of its key, in its own place", () => {
  const { rows } = mergeRowsByOrigin([judge, reg("b", "1d1"), own, reg("a", "1d1")], [reg("a", "2d2"), reg("b", "3d3")]);
  assert.deepEqual(rows, [judge, reg("b", "3d3"), own, reg("a", "2d2")]);
});

t("a register row the fresh build gained goes in straight after the row that precedes it in the build", () => {
  const { rows } = mergeRowsByOrigin([judge, reg("a", "1d1")], [reg("a", "2d2"), reg("c", "4d4")]);
  assert.deepEqual(rows, [judge, reg("a", "2d2"), reg("c", "4d4")]);
});

t("a register row missing from the middle returns to its extraction place, and one with nothing before it to the first stamped row's", () => {
  const middle = mergeRowsByOrigin([reg("a", "1d1"), reg("c", "1d1"), judge], [reg("a", "2d2"), reg("b", "3d3"), reg("c", "4d4")]);
  assert.deepEqual(middle.rows, [reg("a", "2d2"), reg("b", "3d3"), reg("c", "4d4"), judge]);
  const first = mergeRowsByOrigin([judge, reg("b", "1d1")], [reg("a", "2d2"), reg("b", "3d3")]);
  assert.deepEqual(first.rows, [judge, reg("a", "2d2"), reg("b", "3d3")]);
  const beforeEdited = mergeRowsByOrigin([judge, edited("b"), reg("c", "1d1")], [reg("a", "2d2"), reg("b", "3d3"), reg("c", "4d4")]);
  assert.deepEqual(beforeEdited.rows, [judge, reg("a", "2d2"), edited("b"), reg("c", "4d4")], "an edited row keeps its place behind it");
});

t("an edited register row stands in for the fresh one, which is not added, and is held when it no longer covers it", () => {
  const mine = edited("a");
  const { rows, kept } = mergeRowsByOrigin([judge, mine], [reg("a", "2d2")]);
  assert.deepEqual(rows, [judge, mine], "no fourth row beside the Judge's");
  assert.deepEqual(kept, [{ key: "a", current: mine, page: reg("a", "2d2") }]);
  const plan = refreshPlan(stored([judge, mine]), freshBuild([reg("a", "2d2")]), REPAIR.spell);
  assert.deepEqual(rowsAfter(plan), [judge, mine]);
  assert.deepEqual(plan.keptRows, [{ key: "a", current: mine, page: reg("a", "2d2"), path: "spell.effects" }]);
});

t("a decision that takes the held row puts the fresh row in its place, and no other row moves", () => {
  const { rows, kept } = mergeRowsByOrigin([judge, edited("a"), own], [reg("a", "2d2")], { take: new Set(["a"]) });
  assert.deepEqual(rows, [judge, reg("a", "2d2"), own]);
  assert.deepEqual(kept, []);
});

t("a Judge's row that still covers the fresh row raises nothing, whatever it adds or clears beside it", () => {
  const fresh = { ...reg("a", "2d2"), damage: ["alpha"], unread: ["extraordinary"] };
  const mine = { ...edited("a", "2d2"), damage: ["alpha"], note: "mine", condition: "when angry", extraordinary: true };
  const { rows, kept } = mergeRowsByOrigin([mine], [fresh]);
  assert.deepEqual(rows, [mine]);
  assert.deepEqual(kept, []);
});

t("a retired key is skipped and held, and a decision that takes it writes the row and clears the key", () => {
  const kept = mergeRowsByOrigin([judge], [reg("a", "2d2"), reg("b", "3d3")], { retired: ["a"] });
  assert.deepEqual(kept.rows, [reg("b", "3d3"), judge]);
  assert.deepEqual(kept.retired, ["a"]);
  assert.deepEqual(kept.kept, [{ key: "a", page: reg("a", "2d2"), retired: true }]);
  const taken = mergeRowsByOrigin([judge], [reg("a", "2d2"), reg("b", "3d3")], { retired: ["a"], take: new Set(["a"]) });
  assert.deepEqual(taken.rows, [reg("a", "2d2"), reg("b", "3d3"), judge]);
  assert.deepEqual(taken.retired, []);
  assert.deepEqual(taken.kept, []);
  const plan = refreshPlan(stored([judge], { retired: ["a"] }), freshBuild([reg("a", "2d2")]), REPAIR.spell);
  assert.deepEqual(rowsAfter(plan), [judge], "the repair writes no row for a retired key");
  assert.deepEqual(plan.keptRows.map((r) => [r.key, r.retired]), [["a", true]]);
  assert.ok(!("retired" in plan.update.flags[MODULE_ID].spell), "and leaves the retired list as it stands");
  const restored = refreshPlan(stored([judge], { retired: ["a"] }), freshBuild([reg("a", "2d2")]), { ...REPAIR.spell, takeRows: new Set([rowTakeKey("spell.effects", "a")]) });
  assert.deepEqual(rowsAfter(restored), [reg("a", "2d2"), judge]);
  assert.deepEqual(restored.update.flags[MODULE_ID].spell.retired, []);
});

t("a Judge's own row, keyed with an underscore, stays through every repair, a forced one included", () => {
  const unforced = mergeRowsByOrigin([own, reg("a", "1d1")], [reg("a", "2d2")]);
  assert.deepEqual(unforced.rows, [own, reg("a", "2d2")]);
  const forced = mergeRowsByOrigin([own, edited("a")], [reg("a", "2d2")], { force: true });
  assert.deepEqual(forced.rows, [own, reg("a", "2d2")], "force puts the page over an edited register row");
  assert.deepEqual(forced.kept, []);
});

t("a forced repair writes a retired row back and clears the key", () => {
  const plan = refreshPlan(stored([judge], { retired: ["a"] }), freshBuild([reg("a", "2d2")]), { ...REPAIR.spell, force: true });
  assert.deepEqual(rowsAfter(plan), [reg("a", "2d2"), judge]);
  assert.deepEqual(plan.update.flags[MODULE_ID].spell.retired, []);
  assert.deepEqual(plan.keptRows, []);
});

t("a repair whose build carries no rows removes the register's and keeps the Judge's", () => {
  const plan = refreshPlan(stored([register("1d1"), judge]), freshBuild(null), REPAIR.spell);
  assert.deepEqual(rowsAfter(plan), [judge]);
});

t("a repair with nothing stored and nothing built writes no rows", () => {
  const plan = refreshPlan({ type: "spell", system: {}, flags: { [MODULE_ID]: { spell: {} } } }, freshBuild(null), REPAIR.spell);
  assert.ok(!("effects" in plan.update.flags[MODULE_ID].spell));
});

t("mergeRowsByOrigin tolerates a missing side", () => {
  assert.deepEqual(mergeRowsByOrigin(undefined, [register("1d1")]).rows, [register("1d1")]);
  assert.deepEqual(mergeRowsByOrigin([judge], undefined).rows, [judge]);
});

/* -------------------------------------------- */
/*  the values leaves                            */
/* -------------------------------------------- */

const READ = { "save%2Ecategory": "alpha", "target%2Earea%2Esize%2Eflat": 15, "target%2Efilters": ["living"] };
const spellOf = (category) => ({ save: { category, effect: "half" }, target: { area: { size: { kind: "flat", flat: 15 } }, filters: ["living"] } });
const leafPlan = (have, { stamp = READ, page = "beta", policy = REPAIR.spell } = {}) =>
  refreshPlan(stored([], { spell: spellOf(have), ...(stamp ? { read: stamp } : {}) }), freshBuild([], { spell: spellOf(page), read: { ...READ, "save%2Ecategory": page } }), policy);
const writtenCategory = (plan) => plan.update.flags[MODULE_ID].spell.save?.category;
const stampedCategory = (plan) => plan.update.flags[MODULE_ID].cookbook.read.spell["save%2Ecategory"];

t("a leaf still as the import wrote it takes the page's new figure, and the stamp follows", () => {
  const plan = leafPlan("alpha");
  assert.equal(writtenCategory(plan), "beta");
  assert.equal(stampedCategory(plan), "beta");
  assert.deepEqual(plan.keptLeaves, []);
});

t("a leaf that already holds the page's figure raises nothing", () => {
  const plan = leafPlan("beta");
  assert.equal(writtenCategory(plan), "beta");
  assert.deepEqual(plan.keptLeaves, []);
});

t("a leaf that differs from both the stamp and the page is held, and the stamp keeps what the import wrote", () => {
  const plan = leafPlan("gamma");
  assert.equal(writtenCategory(plan), undefined, "the Judge's figure is not written over");
  assert.equal(plan.update.flags[MODULE_ID].spell.save.effect, "half", "its neighbours still are");
  assert.equal(stampedCategory(plan), "alpha", "the next repair finds the difference again");
  assert.deepEqual(plan.keptLeaves, [{ path: "spell", leaf: "save.category", current: "gamma", page: "beta" }]);
  assert.equal(leafPlan("gamma", { stamp: plan.update.flags[MODULE_ID].cookbook.read.spell }).keptLeaves.length, 1, "and holds it again");
});

t("a decision that takes the held leaf writes the page's figure and stamps it", () => {
  const plan = leafPlan("gamma", { policy: { ...REPAIR.spell, takeLeaves: new Set(["save.category"]) } });
  assert.equal(writtenCategory(plan), "beta");
  assert.equal(stampedCategory(plan), "beta");
  assert.deepEqual(plan.keptLeaves, []);
});

t("a leaf in a spell imported before the stamp existed takes the page", () => {
  const plan = leafPlan("gamma", { stamp: null });
  assert.equal(writtenCategory(plan), "beta");
  assert.deepEqual(plan.keptLeaves, []);
});

t("a forced repair writes the page's figure over a leaf a Judge changed", () => {
  const plan = leafPlan("gamma", { policy: { ...REPAIR.spell, force: true } });
  assert.equal(writtenCategory(plan), "beta");
  assert.deepEqual(plan.keptLeaves, []);
});

t("a leaf nested several levels deep, and an array leaf, are held by their dotted path", () => {
  const mine = spellOf("alpha");
  mine.target.area.size.flat = 30;
  mine.target.filters = ["dead"];
  const plan = refreshPlan(stored([], { spell: mine, read: READ }), freshBuild([], { spell: { ...spellOf("alpha"), target: { area: { size: { kind: "flat", flat: 20 } }, filters: ["living", "dead"] } }, read: { ...READ, "target%2Earea%2Esize%2Eflat": 20, "target%2Efilters": ["living", "dead"] } }), REPAIR.spell);
  assert.deepEqual(plan.keptLeaves.map((l) => l.leaf), ["target.area.size.flat", "target.filters"]);
  assert.equal(plan.update.flags[MODULE_ID].spell.target.area.size.flat, undefined);
  assert.equal(plan.update.flags[MODULE_ID].spell.target.filters, undefined);
});

t("bindSpell stamps the leaves its values fragments wrote, a nested one and an array one each as a leaf of its own", () => {
  const specs = [{ ...ROW, onMiss: "blank" }];
  const values = [{ ...VALUES, onMiss: "blank" }];
  const built = bindSpell(entryFor(specs, values), nodeFor(specs, values), "def.spell.glimmerfrost");
  const read = built.flags[MODULE_ID].cookbook.read.spell;
  assert.equal(read["save%2Ecategory"], "death");
  assert.equal(read["target%2Earea%2Esize%2Eflat"], 15);
  assert.equal(read["target%2Earea%2Esize%2Ekind"], "flat");
  assert.deepEqual(read["target%2Efilters"], ["living"]);
  assert.equal(read["target%2Earea%2Eshape"], "cone", "a structure leaf the extraction states is recorded too");
  assert.ok(Object.keys(read).every((k) => !k.includes("unread")));
  const plain = bindSpell(entryFor([{ ...ROW, onMiss: "blank" }], null), nodeFor([{ ...ROW, onMiss: "blank" }], null), "def.spell.glimmerfrost");
  assert.ok(!("read" in plain.flags[MODULE_ID].cookbook), "a spell with no values extraction records no leaves");
});

t("a merged repair lists a held row and a held leaf as edits, and a decision that takes them writes both", () => {
  const source = { name: "Glimmerfrost", ...stored([edited("a")], { spell: spellOf("gamma"), read: READ }) };
  const built = freshBuild([reg("a", "2d2")], { spell: spellOf("beta"), read: { ...READ, "save%2Ecategory": "beta" } });
  const kept = decidedPolicy(source, built, REPAIR.spell, { uuid: "Item.x" });
  assert.deepEqual(kept.edits.map((e) => e.path), [`flags.${MODULE_ID}.spell.effects[a]`, `flags.${MODULE_ID}.spell.save.category`]);
  assert.match(kept.edits[0].current, /^Damage: .*9d9/, "a row reads as its one-line description");
  assert.match(kept.edits[0].page, /2d2/);
  assert.equal(kept.edits[1].current, "gamma");
  assert.equal(writtenCategory(refreshPlan(source, built, kept.policy)), undefined);
  const taken = decidedPolicy(source, built, REPAIR.spell, { uuid: "Item.x", decision: "take" });
  assert.deepEqual(taken.edits, []);
  const plan = refreshPlan(source, built, taken.policy);
  assert.deepEqual(rowsAfter(plan), [reg("a", "2d2")]);
  assert.equal(writtenCategory(plan), "beta");
  const one = decidedPolicy(source, built, REPAIR.spell, { uuid: "Item.x", decision: { take: new Set([kept.edits[0].key]) } });
  assert.deepEqual(one.edits.map((e) => e.path), [`flags.${MODULE_ID}.spell.save.category`], "each edit is decided by its own key");
});

/* -------------------------------------------- */
/*  the extraction rules                             */
/* -------------------------------------------- */

t("the extraction rules accept a well-formed spell extraction and refuse a printed figure, a located field and an unknown key", () => {
  assert.deepEqual(spellExtractionProblems({ effects: [{ ...ROW, onMiss: "blank" }], values: [{ ...VALUES, onMiss: "blank" }] }), []);
  const bad = spellExtractionProblems({
    effects: [
      { type: "damage", roll: "1d6", from: [] },
      { type: "damage", damage: ["fire"], from: [] },
      { type: "modifier", target: "ac", value: 2 },
      { type: "damage", onMiss: "keep", conditions: ["nope"], from: [{ into: "roll", pattern: "(\\d", per: 2 }] },
      { type: "damage", origin: "register", from: [{ into: "gate.loadMax", pattern: "x" }] },
    ],
    values: [{ save: { category: "death" }, target: { hdCap: 3 } }, { from: { into: "roll", pattern: "x" } }],
  });
  const has = (s) => assert.ok(bad.some((p) => p.includes(s)), `expected a problem naming: ${s}\n${bad.join("\n")}`);
  has("effects[0].roll is located");
  has("effects[1].damage is located");
  has("effects[2].value is located");
  has("effects[3].onMiss");
  has('"nope"');
  has("does not compile");
  has("effects[3].from[0].per is a literal figure");
  has('effects[4] carries "origin"');
  has("values[0].save.category");
  has("values[0].target.hdCap");
  has("values[1].from[0].into");
  assert.deepEqual(spellExtractionProblems({ effects: [{ key: "k", type: "modifier", target: "damage", gate: { kind: "weaponMundane" }, notStacksWith: ["kw:x"] }] }), []);
  assert.ok(spellExtractionProblems({ effects: [{ key: "k", type: "modifier", target: "damage", gate: { kind: "nowhere" } }] }).some((p) => p.includes("gate.kind")));
});

t("the extraction rules take an affliction row's effect keys as structure, from lib's effect keywords", () => {
  const row = (extra) => ({ key: "k", type: "afflictionDelay", appliesTo: "recipient", lasts: "duration", ...extra });
  assert.deepEqual(spellExtractionProblems({ effects: [row({ effects: ["disease", "poison"] })] }), []);
  const bad = spellExtractionProblems({ effects: [row({ effects: ["nowhere"] }), row({ key: "j", effects: [] })] });
  assert.ok(bad.some((p) => p.includes('effects[0].effects names "nowhere"')), bad.join(" | "));
  assert.ok(bad.some((p) => p.includes("effects[1].effects is a non-empty list")), bad.join(" | "));
});

t("the extraction rules require a key on every row, in the module's pattern, once per entry, a reversed twin's included", () => {
  const rows = (...keys) => keys.map((key) => ({ ...(key === undefined ? {} : { key }), type: "heal" }));
  const has = (problems, s) => assert.ok(problems.some((p) => p.includes(s)), `expected a problem naming: ${s}\n${problems.join("\n")}`);
  has(spellExtractionProblems({ effects: rows(undefined) }), "effects[0] carries no key");
  has(spellExtractionProblems({ effects: rows("mend", "mend") }), 'effects[1].key "mend" repeats effects[0]');
  assert.deepEqual(spellExtractionProblems({ effects: [...rows("mend"), { ...rows("mendReversed")[0], reversed: true }] }), [], "a reversed twin with a key of its own is well formed");
  for (const bad of ["Mend", "1mend", "_abcd1234", "mend-it", "mend it", ""]) has(spellExtractionProblems({ effects: rows(bad) }), "is not a key");
  has(spellExtractionProblems({ effects: [{ type: "heal", key: 5 }] }), "is not a key");
  assert.deepEqual(spellExtractionProblems({ effects: rows("a", "b2", "cD3") }), []);
});

t("a row's scope rides through materialize and bind untouched, a nested anyOf included", () => {
  const scope = {
    vsKinds: ["alpha"],
    anyOf: [
      { vsEnemy: true, vsAlignmentOf: "source", vsAlignmentMode: "except" },
      { vsKinds: ["beta", "gamma"], vsAlignment: "chaotic" },
    ],
  };
  const specs = [{ ...ROW, ...scope, onMiss: "blank" }];
  const [row] = materializeEffects(specs, PROSE);
  assert.deepEqual(row.anyOf, scope.anyOf);
  assert.deepEqual(row.vsKinds, ["alpha"]);
  const built = bindSpell(entryFor(specs, null), nodeFor(specs, null), "def.spell.glimmerfrost");
  assert.deepEqual(built.flags[MODULE_ID].spell.effects[0].anyOf, scope.anyOf, "the binder writes the branches as authored");
  assert.deepEqual(spellExtractionProblems({ effects: [specs[0]] }), [], "and the rules accept them");
});

t("a row's recurrence, pick option, rounds and size exemption materialize, bind, and pass the rules", () => {
  const prose = paras("A creature that fails takes 2d8 + 3 acidic damage, and is held for 1d4 rounds. Any being of Huge build is unmoved.");
  const specs = [
    {
      ...ROW,
      key: "pulse",
      lasts: "rounds",
      recur: "laterRounds",
      recurAt: "bearerStart",
      recurSave: "row",
      recurTarget: "pick",
      pick: "mode",
      pickOption: "held",
      onMiss: "blank",
      from: [
        ...ROW.from,
        { into: "rounds", pattern: "held\\s*for\\s*(\\d*d\\d+)\\s*rounds" },
        { into: "exemptSizeFrom", pattern: "any\\s*being\\s*of\\s*(\\w+)\\s*build" },
      ],
    },
  ];
  const [row] = materializeEffects(specs, prose);
  assert.equal(row.rounds, "1d4");
  assert.equal(row.exemptSizeFrom, "huge");
  for (const field of ["recur", "recurAt", "recurSave", "recurTarget", "pick", "pickOption", "lasts"]) assert.equal(row[field], specs[0][field], `${field} ships as authored`);
  const built = bindSpell(entryFor(specs, null), { fields: { ...nodeFor(specs, null).fields, description: prose, effects: [row] } }, "def.spell.glimmerfrost");
  const written = built.flags[MODULE_ID].spell.effects[0];
  for (const field of ["rounds", "exemptSizeFrom", "recurAt", "recurSave", "recurTarget", "pickOption"]) assert.equal(written[field], row[field], `${field} survives the binder`);
  assert.deepEqual(spellExtractionProblems({ effects: specs }), [], "and the rules accept them");
});

t("the extraction rules refuse a literal count, a loose recurrence field, a stray option and an unread rounds", () => {
  const base = { key: "k", type: "damage", from: [{ into: "roll", pattern: "(\\d+d\\d+)" }] };
  const has = (problems, s) => assert.ok(problems.some((p) => p.includes(s)), `expected a problem naming: ${s}\n${problems.join("\n")}`);
  const ladder = { into: "value", on: "level", pattern: "(\\d+)" };
  has(spellExtractionProblems({ effects: [{ ...base, from: [{ ...ladder, count: 2 }] }] }), "from[0].count is a literal figure");
  has(spellExtractionProblems({ effects: [{ ...base, from: [{ ...ladder, increment: 1 }] }] }), "from[0].increment is a literal figure");
  has(spellExtractionProblems({ effects: [{ ...base, from: [{ ...ladder, steps: [1, 3] }] }] }), "from[0].steps is a literal figure");
  has(spellExtractionProblems({ effects: [{ ...base, rounds: "1d4" }] }), "effects[0].rounds is located from the page");
  has(spellExtractionProblems({ effects: [{ ...base, exemptSizeFrom: "huge" }] }), "effects[0].exemptSizeFrom is located from the page");
  has(spellExtractionProblems({ effects: [{ ...base, from: [{ ...ladder, accumulate: 1 }] }] }), "accumulate is true or absent");
  has(spellExtractionProblems({ effects: [{ ...base, from: [{ into: "value", accumulate: true, pattern: "(\\d+)" }] }] }), 'accumulate reads a ladder and needs "on"');
  has(spellExtractionProblems({ effects: [{ ...base, from: [{ ...ladder, articles: "yes" }] }] }), "articles is true or absent");
  has(spellExtractionProblems({ effects: [{ ...base, recurAt: "bearerStart" }] }), "recurAt needs a recur");
  has(spellExtractionProblems({ effects: [{ ...base, recur: "eachRound", recurAt: "sometime" }] }), "is not a recurrence moment");
  has(spellExtractionProblems({ effects: [{ ...base, recur: "eachRound", recurSave: "both" }] }), "is not a recurrence save");
  has(spellExtractionProblems({ effects: [{ ...base, recur: "eachRound", recurTarget: "all" }] }), "is not a recurrence target");
  has(spellExtractionProblems({ effects: [{ ...base, pickOption: "a" }] }), "pickOption names an option of a pick group");
  has(spellExtractionProblems({ effects: [{ ...base, lasts: "rounds" }] }), "no locator reads its rounds");
  has(spellExtractionProblems({ effects: [{ ...base, from: [{ into: "rounds", pattern: "(\\d+d\\d+)" }] }] }), "its lasts is not rounds");
  assert.deepEqual(spellExtractionProblems({ effects: [{ ...base, lasts: "nextTurn", recur: "eachRound", recurAt: "casterTurn", recurTarget: "pick" }] }), []);
});

t("a values spec carries the area's measure and unit, and locates its size and its width", () => {
  const prose = paras("The spell fills a strip of mist, 20’ in length and 6’ wide.");
  const spec = {
    target: { model: "area", area: { shape: "line", measure: "length", unit: "feet" } },
    onMiss: "blank",
    from: [
      { into: "target.area.size", pattern: "(\\d+)\\S?\\s*in\\s*length" },
      { into: "target.area.width", pattern: "length\\s*and\\s*(\\d+)\\S?\\s*wide" },
    ],
  };
  const [frag] = materializeEffects([spec], prose);
  assert.deepEqual(frag.target.area.size, { kind: "flat", flat: 20 });
  assert.deepEqual(frag.target.area.width, { kind: "flat", flat: 6 }, "the width is a located level value");
  assert.equal(frag.unread, undefined);
  assert.equal(frag.target.area.measure, "length");
  assert.equal(frag.target.area.unit, "feet");
  assert.deepEqual(spellExtractionProblems({ values: [spec] }), [], "a length with its width locator is well formed");
});

t("the extraction rules refuse an area size with no measure, a pattern that never names it, a length with no width, and a stray width", () => {
  const sizeLoc = (pattern) => ({ into: "target.area.size", pattern });
  const area = (areaSpec, from) => spellExtractionProblems({ values: [{ target: { model: "area", area: areaSpec }, from }] });
  const has = (problems, s) => assert.ok(problems.some((p) => p.includes(s)), `expected a problem naming: ${s}\n${problems.join("\n")}`);
  has(area({ shape: "sphere" }, [sizeLoc("an (\\d+) radius")]), "states no target.area.measure");
  has(area({ shape: "sphere", measure: "radius" }, [sizeLoc("an (\\d+) diameter")]), 'never says "radius"');
  assert.deepEqual(area({ shape: "sphere", measure: "radius" }, [sizeLoc("a (\\d+)\\S? RADIUS")]), [], "the word is found whatever its case");
  has(area({ shape: "line", measure: "length" }, [sizeLoc("is (\\d+) length")]), "locates no target.area.width");
  assert.deepEqual(area({ shape: "line", measure: "length" }, [sizeLoc("is (\\d+) length"), { into: "target.area.width", pattern: "by (\\d+)" }]), []);
  has(area({ shape: "sphere", measure: "radius" }, [sizeLoc("a (\\d+) radius"), { into: "target.area.width", pattern: "(\\d+)" }]), "only a length measure reads");
  has(area({ shape: "sphere", measure: "breadth" }, []), "is not an area measure");
  has(area({ shape: "sphere", measure: "radius", unit: "leagues" }, []), "is not a distance unit");
  has(area({ shape: "sphere", size: { kind: "flat", flat: 5 } }, []), "target.area.size is not structure");
  assert.deepEqual(area({ shape: "sphere", measure: "diameter", unit: "miles" }, []), [], "a measure and a unit with no located size are well formed");
});

t("the extraction rules check an anyOf branch: its keys, its values, a clause, and never a sign", () => {
  const row = (anyOf) => spellExtractionProblems({ effects: [{ key: "k", type: "modifier", target: "ac", anyOf }] });
  const has = (problems, s) => assert.ok(problems.some((p) => p.includes(s)), `expected a problem naming: ${s}\n${problems.join("\n")}`);
  assert.deepEqual(row([{ vsEnemy: true }, { vsKinds: ["alpha"], vsAlignment: "lawful" }]), []);
  has(row([]), "non-empty list");
  has(row("alpha"), "non-empty list");
  has(row(["alpha"]), "is not an object");
  has(row([{ vsEnemy: true, sign: -1 }]), 'carries "sign"');
  has(row([{ vsAlignment: "lawful", vsAlignmentMode: "sign" }]), "never takes sign");
  has(row([{ anyOf: [{ vsEnemy: true }] }]), 'carries "anyOf"');
  has(row([{ tones: ["alpha"] }]), 'carries "tones"');
  has(row([{}]), "declares no clause");
  has(row([{ vsEnemy: false }]), "declares no clause");
  has(row([{ vsEnemy: "yes" }]), "vsEnemy is true or false");
  has(row([{ vsAlignment: "sideways" }]), "is not an alignment");
  has(row([{ vsAlignmentOf: "target" }]), "is not an alignment reference");
  has(row([{ vsKinds: "alpha" }]), "list of kind tokens");
  has(spellExtractionProblems({ effects: [{ type: "modifier", target: "ac", vsAlignmentOf: "elsewhere" }] }), "is not an alignment reference");
  assert.deepEqual(spellExtractionProblems({ effects: [{ key: "k", type: "modifier", target: "ac", vsEnemy: true, vsAlignmentOf: "source", vsAlignmentMode: "except" }] }), [], "a row's own scope keys are structure");
});

/* -------------------------------------------- */
/*  a printed option list: each, conditions      */
/* -------------------------------------------- */

// An invented option list: three numbered options, the middle one naming no condition the catalogue holds.
const OPTIONS = paras(
  "The caster picks one mood for the target. First, the target is blinded and zorbed, for the length of the spell. Second, the target turns zorbed or flumped. Third, the target is deafened, Concentrating and Stationary, or berserk.",
);
const EACH_ROW = {
  key: "mood",
  type: "conditionGrant",
  appliesTo: "target",
  pick: "mood",
  each: { pattern: "(?:First|Second|Third),[^.]*\\." },
  from: [{ into: "conditions", pattern: "target\\s*(?:is|turns)\\s*([^.]*)" }],
};

t("a row's each expands once per match in page order into keyed rows and options, and drops an option naming no known word", () => {
  const rows = materializeEffects([EACH_ROW], OPTIONS);
  assert.deepEqual(rows.map((r) => r.key), ["mood1", "mood3"], "the second option names no condition; its number is left unused");
  assert.deepEqual(rows.map((r) => r.pickOption), ["1", "3"], "pickOption is the match's place, as a string");
  assert.deepEqual(rows[0].conditions, ["blinded"], "a word no catalogue member answers to is skipped inside a list");
  assert.deepEqual(rows[1].conditions, ["deafened", "concentrating-and-stationary", "berserk"], "a label of several words reads whole, in printed order");
  assert.ok(rows.every((r) => r.pick === "mood" && !("each" in r) && r.type === "conditionGrant"), "the structure ships, the template locator does not");
  assert.deepEqual(materializeEffects([{ ...EACH_ROW, onMiss: "blank" }], OPTIONS).map((r) => r.key), ["mood1", "mood3"], "onMiss blank never keeps an option with no condition");
});

t("each reads its locators inside the match, and a note locator reads inside it too", () => {
  const prose = paras("Option A: the target is mute. Option B: the target is prone, noting it falls.");
  const rows = materializeEffects(
    [{ ...EACH_ROW, key: "opt", each: { pattern: "Option\\s*[AB]:[^.]*\\." }, noteFrom: { pattern: "noting\\s*(it\\s*falls)" } }],
    prose,
  );
  assert.deepEqual(rows.map((r) => [r.key, r.pickOption, r.conditions]), [["opt1", "1", ["mute"]], ["opt2", "2", ["prone"]]]);
  assert.equal(rows[0].note, undefined, "a clause outside the match is not read");
  assert.equal(rows[1].note, "it falls");
  const grouped = materializeEffects([{ ...EACH_ROW, each: { pattern: "(First|Second|Third),\\s*([^.]*)\\.", group: 2 } }], OPTIONS);
  assert.deepEqual(grouped.map((r) => r.key), ["mood1", "mood3"], "a group narrows what each match reads");
});

t("each yields no row with no page, no match or a malformed pattern, and never throws", () => {
  assert.deepEqual(materializeEffects([EACH_ROW], []), []);
  assert.deepEqual(materializeEffects([EACH_ROW], paras("Nothing is listed here.")), []);
  assert.deepEqual(materializeEffects([{ ...EACH_ROW, each: { pattern: "(\\d" } }], OPTIONS), []);
  assert.deepEqual(materializeEffects([{ ...EACH_ROW, each: {} }], OPTIONS), []);
});

t("the conditions locator maps words onto catalogue keys, singular or plural, and a row with none known is a miss", () => {
  const one = (body, extra = {}) => materializeEffects([{ type: "conditionGrant", ...extra, from: { into: "conditions", pattern: "(\\w[\\w ,/]*)\\." } }], paras(body));
  assert.deepEqual(one("Mute, prone, and zorbed.")[0].conditions, ["mute", "prone"]);
  assert.deepEqual(one("Choking / Vomiting.")[0].conditions, ["choking", "vomiting"], "a doubled heading as printed reads as its two names, each an id");
  assert.deepEqual(one("Concentrating and Stationary, cover waist high.")[0].conditions, ["concentrating-and-stationary", "cover-waist-high"], "a hyphenated id answers the words it is made of");
  assert.deepEqual(one("Mute, mute, mute.")[0].conditions, ["mute"], "each key once");
  assert.deepEqual(one("Zorbed and flumped."), [], "no known word drops the row");
  assert.deepEqual(one("Zorbed and flumped.", { onMiss: "blank" })[0].unread, ["conditions"], "or lists the field as unread under onMiss blank");
});

t("target.hdBelow is a locatable level value like hdCap", () => {
  const prose = paras("Creatures of fewer than 5 Hit Dice are affected, and creatures of 3 Hit Dice or less drop.");
  const [frag] = materializeEffects(
    [{ target: { model: "area" }, from: [{ into: "target.hdBelow", pattern: "fewer\\s*than\\s*(\\d+)\\s*Hit" }, { into: "target.hdCap", pattern: "of\\s*(\\d+)\\s*Hit\\s*Dice\\s*or" }] }],
    prose,
  );
  assert.deepEqual(frag.target.hdBelow, { kind: "flat", flat: 5 });
  assert.deepEqual(frag.target.hdCap, { kind: "flat", flat: 3 });
  assert.equal(frag.target.model, "area");
  assert.deepEqual(spellExtractionProblems({ values: [{ target: { model: "area" }, from: { into: "target.hdBelow", pattern: "(\\d+)" } }] }), []);
});

t("a values spec's reversedDurationFromNote parses duration.note into reversedDuration, same shape as duration", () => {
  const values = [{ ...VALUES, onMiss: "blank", reversedDurationFromNote: true }];
  const bind = (duration, specs = values) => {
    const node = { fields: { ...nodeFor(null, null).fields, stat: `Arcane 3 Type: blast Range: 60’ Duration: ${duration}` } };
    node.fields.values = materializeEffects(specs, PROSE);
    return bindSpell(entryFor(null, specs), node, "def.spell.glimmerfrost").flags[MODULE_ID];
  };
  const made = bind("3 turns (2 rounds)");
  const spell = made.spell;
  assert.equal(spell.duration.shape, "fixed");
  assert.deepEqual(Object.keys(spell.reversedDuration), Object.keys(spell.duration), "the same shape as duration");
  assert.equal(spell.reversedDuration.value, 2);
  assert.equal(spell.reversedDuration.unit, "rounds");
  assert.ok(!("reversedDurationFromNote" in spell), "the switch never reaches the world");
  assert.equal(made.cookbook.read.spell["reversedDuration%2Evalue"], 2, "a repair can tell the Judge's edit from the import's");
  assert.ok(!("reversedDuration" in bind("3 turns (2 rounds)", [{ ...VALUES, onMiss: "blank" }]).spell), "a spec that does not ask writes none");
  assert.ok(!("reversedDuration" in bind("3 turns").spell), "no parenthetical, no reversed duration");
  assert.ok(!("reversedDuration" in bind("3 turns (zorbed)").spell), "a note that reads as no duration writes none");
  assert.deepEqual(spellExtractionProblems({ values: [{ ...VALUES, reversedDurationFromNote: true }] }), []);
  assert.ok(spellExtractionProblems({ values: [{ ...VALUES, reversedDurationFromNote: "yes" }] }).some((p) => p.includes("reversedDurationFromNote is true or absent")));
});

t("a values spec's corruption kind is structure the lint checks, and reaches the spell flag through bindSpell", () => {
  const has = (problems, s) => assert.ok(problems.some((p) => p.includes(s)), `expected a problem naming: ${s}\n${problems.join("\n")}`);
  for (const corruption of ["none", "creates", "souls"]) assert.deepEqual(spellExtractionProblems({ values: [{ corruption }] }), [], `${corruption} is a kind`);
  has(spellExtractionProblems({ values: [{ corruption: "zorbed" }] }), 'values[0].corruption "zorbed" is not a corruption kind');
  has(spellExtractionProblems({ values: [{ corruption: 3 }] }), "is not a corruption kind");
  const values = [{ corruption: "souls" }];
  const spell = bindSpell(entryFor(null, values), nodeFor(null, values), "def.spell.glimmerfrost").flags[MODULE_ID].spell;
  assert.equal(spell.corruption, "souls");
  assert.equal(bindSpell(entryFor(null, null), nodeFor(null, null), "def.spell.glimmerfrost").flags[MODULE_ID].spell.corruption, undefined, "a spell whose row authors no kind writes none, which the schema reads as blank");
});

t("the BTA invocation register rows author a corruption kind, the compiled cookbook holds the same specs, and each reaches the spell flag", () => {
  const read = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
  const register = read("../../register/bta/p129-p132-invocations.json");
  const entries = read("../../cookbook/spells.json").entries;
  assert.equal(register.length, 5, "the register's five invocation rows");
  const made = register.map((row) => {
    assert.deepEqual(spellExtractionProblems({ values: row.values }), [], `${row.id} passes the extraction rules`);
    const entry = entries[row.id];
    assert.deepEqual(entry?.fields?.values?.specs, row.values, `${row.id}: the cookbook holds the register's values`);
    const node = { fields: { name: { title: "Invented" }, stat: STAT, description: PROSE, values: materializeEffects(entry.fields.values.specs, PROSE) } };
    return bindSpell(entry, node, row.id).flags[MODULE_ID].spell.corruption;
  });
  assert.deepEqual(made, ["none", "none", "none", "souls", "none"]);
});

t("the extraction rules hold an each row to a pick and a key, refuse its pickOption, and keep authored condition keys structure", () => {
  const has = (problems, s) => assert.ok(problems.some((p) => p.includes(s)), `expected a problem naming: ${s}\n${problems.join("\n")}`);
  assert.deepEqual(spellExtractionProblems({ effects: [EACH_ROW] }), [], "a well-formed template row");
  const { pick, ...noPick } = EACH_ROW;
  const { key, ...noKey } = EACH_ROW;
  has(spellExtractionProblems({ effects: [noPick] }), "each expands into the options of a pick group");
  has(spellExtractionProblems({ effects: [noKey] }), "each numbers its rows from the row's key");
  has(spellExtractionProblems({ effects: [{ ...EACH_ROW, pickOption: "a" }] }), "each writes each row's pickOption");
  has(spellExtractionProblems({ effects: [{ ...EACH_ROW, each: { pattern: "(\\d" } }] }), "each.pattern does not compile");
  has(spellExtractionProblems({ effects: [{ ...EACH_ROW, each: { pattern: "x", group: "2" } }] }), "each.group is a capture group number");
  assert.deepEqual(spellExtractionProblems({ effects: [{ ...EACH_ROW, each: { pattern: "x", group: 2 } }] }), [], "a group number is not a printed figure");
  assert.deepEqual(spellExtractionProblems({ effects: [{ key: "k", type: "conditionGrant", conditions: ["berserk"] }] }), [], "a row may still author its condition keys");
  has(spellExtractionProblems({ effects: [{ key: "k", type: "conditionGrant", conditions: ["berserk"], from: EACH_ROW.from }] }), "conditions is located from the page and also written");
});

// Invented ability prose for the spellcastingMod extractions: every word and figure is made up.
const ABILITY = paras(
  "The bearer is a master of frost magic. When casting rime spells, the spell effects are calculated as if he were two class levels higher. Targets of his rime spells suffer a -3 penalty on their saves. He rebukes ghosts as a priest of one half his class level.",
);
const CL = { type: "spellcastingMod", target: "casterLevel", schools: ["protection"], onMiss: "blank", from: { pattern: "calculated\\s*as\\s*if\\s*he\\s*were\\s*(\\w+)\\s*(?:class|caster)\\s*levels?" } };
const SV = { type: "spellcastingMod", target: "save", saveCategories: ["paralysis"], onMiss: "blank", from: { pattern: "suffer\\s*a\\s*(-\\d+)\\s*penalty" } };

t("a spellcastingMod extraction locates its figure with the sign the page prints, and the narrowing words ride unchanged", () => {
  const [cl, sv] = materializeEffects([CL, SV], ABILITY);
  assert.deepEqual(cl.value, { kind: "flat", flat: 2 });
  assert.deepEqual(cl.schools, ["protection"]);
  assert.equal(cl.casterLevelDelta, undefined);
  assert.deepEqual(sv.value, { kind: "flat", flat: -3 });
  assert.deepEqual(sv.saveCategories, ["paralysis"]);
});

t("a spellcastingMod row whose figure the page does not print stays, blank and listed, with its narrowing", () => {
  const [row] = materializeEffects([CL], paras("Nothing here."));
  assert.equal(row.value, undefined);
  assert.deepEqual(row.unread, ["value"]);
  assert.deepEqual(row.schools, ["protection"]);
  assert.deepEqual(materializeEffects([{ ...CL, onMiss: undefined }], paras("Nothing here.")), [], "without onMiss a miss drops the row");
});

t("an atLevel locator writes a progressionAs row's fraction pair, and nothing at a whole level", () => {
  const spec = (word) => ({ type: "progressionAs", as: "priest", from: { into: "atLevel", pattern: `priest\\s*of\\s*(${word})\\s*his\\s*class\\s*level` } });
  const [half] = materializeEffects([spec("one\\s*half")], ABILITY);
  assert.deepEqual([half.as, half.atLevelNum, half.atLevelDen], ["priest", 1, 2]);
  const [third] = materializeEffects([spec("two-thirds")], paras("as a priest of two-thirds his class level"));
  assert.deepEqual([third.atLevelNum, third.atLevelDen], [2, 3]);
  const [whole] = materializeEffects([spec("one")], paras("as a priest of one his class level"));
  assert.equal(whole.atLevelNum, undefined);
  assert.deepEqual(materializeEffects([spec("zzz")], ABILITY), [], "a word that is no proportion drops the row");
});

t("the spellcastingMod lint holds rule 104's guards, the word lists, literal figures and stacking tokens", () => {
  const has = (problems, s) => assert.ok(problems.some((p) => p.includes(s)), `expected a problem naming: ${s}\n${problems.join("\n")}`);
  assert.deepEqual(spellcastingModProblems([CL, SV, { type: "modifier", target: "research" }]), [], "well-formed rows, and a row of another type is not this lint's");
  has(spellcastingModProblems([{ ...CL, target: "range" }]), "is not one of casterLevel, save, damage");
  has(spellcastingModProblems([{ ...CL, schools: undefined }]), "narrows on no spell");
  has(spellcastingModProblems([{ ...CL, schools: ["glitter"] }]), 'names "glitter"');
  has(spellcastingModProblems([{ ...CL, schools: [] }]), "non-empty list of words");
  assert.deepEqual(spellcastingModProblems([{ ...CL, schools: [...SPELL_NARROWING_WORDS] }]), [], "an allowlisted word passes");
  has(spellcastingModProblems([{ ...SV, saveCategories: ["none"] }]), "no save category");
  has(spellcastingModProblems([{ ...CL, value: { kind: "flat", flat: 2 } }]), "value is a literal figure");
  has(spellcastingModProblems([{ ...CL, casterLevelDelta: 2 }]), "casterLevelDelta is a literal figure");
  has(spellcastingModProblems([{ ...CL, from: undefined }]), "locates no value");
  has(spellcastingModProblems([{ ...CL, from: { into: "roll", pattern: "x" } }]), "locates no value");
  has(spellcastingModProblems([{ ...CL, perDie: true }]), "perDie is true on a damage row");
  assert.deepEqual(spellcastingModProblems([{ ...CL, target: "damage", perDie: true, bySelection: true, schools: undefined }]), []);
  has(spellcastingModProblems([{ ...CL, bySelection: "yes" }]), "bySelection is true or absent");
  const known = (token) => ["kw:alpha", "def.prof.alpha"].includes(token);
  assert.deepEqual(spellcastingModProblems([{ ...CL, ifHas: ["kw:alpha"], notStacksWith: ["def.prof.alpha"] }], { tokenKnown: known }), []);
  has(spellcastingModProblems([{ ...CL, ifHas: ["kw:alpah"] }], { tokenKnown: known }), 'names "kw:alpah"');
  has(spellcastingModProblems([{ ...CL, notStacksWith: ["def.prof.me"] }], { selfId: "def.prof.me" }), "names the ability the row is on");
  has(spellcastingModProblems([{ type: "progressionAs", as: "priest", atLevelNum: 1, atLevelDen: 2 }]), "atLevelNum is a literal fraction");
});

t("the extraction rules know the record rows' narrowing keys: tokens, attack kinds, a mode, and the two switches", () => {
  const has = (problems, s) => assert.ok(problems.some((p) => p.includes(s)), `expected a problem naming: ${s}\n${problems.join("\n")}`);
  const row = (over) => ({ key: "r", type: "modifies", target: "proficiencyThrow", mode: "add", refs: ["kw:climbing"], ifHas: ["kw:climbing"], ...over });
  assert.deepEqual(spellExtractionProblems({ effects: [row({ appliesToRoll: "climbing" })] }), []);
  assert.deepEqual(spellExtractionProblems({ effects: [{ key: "g", type: "grants", mode: "set", ref: "def.prof.invented", onMiss: "blank", from: [{ pattern: "(\\d+)" }] }] }), []);
  assert.deepEqual(spellExtractionProblems({ effects: [{ key: "a", type: "modifier", target: "ac", mode: "set", attackKinds: ["missile", "thrown"], onMiss: "blank", from: [{ pattern: "(\\d+)" }] }] }), []);
  assert.deepEqual(spellExtractionProblems({ effects: [{ key: "p", type: "modifier", target: "attackThrow", pickKind: true, vsKinds: ["undead"], onMiss: "blank", from: [{ pattern: "(\\d+)" }] }] }), []);
  assert.deepEqual(spellExtractionProblems({ effects: [{ key: "o", type: "modifier", target: "save", ownSave: true, forWhat: "paralysis", onMiss: "blank", from: [{ pattern: "(\\d+)" }] }] }), []);
  has(spellExtractionProblems({ effects: [row({ mode: "double" })] }), 'mode "double" is not a combination mode');
  has(spellExtractionProblems({ effects: [row({ refs: [] })] }), "refs is a non-empty list of tokens");
  has(spellExtractionProblems({ effects: [row({ ifHas: "kw:climbing" })] }), "ifHas is a non-empty list of tokens");
  has(spellExtractionProblems({ effects: [row({ ref: 4 })] }), "ref is a token");
  has(spellExtractionProblems({ effects: [row({ attackKinds: ["spell"] })] }), "attackKinds is a non-empty list of melee, missile, thrown");
  has(spellExtractionProblems({ effects: [row({ attackKinds: [] })] }), "attackKinds is a non-empty list");
  has(spellExtractionProblems({ effects: [row({ appliesToRoll: 3 })] }), "appliesToRoll is a string");
  has(spellExtractionProblems({ effects: [row({ ownSave: false })] }), "ownSave is true or absent");
  has(spellExtractionProblems({ effects: [row({ ownSave: true })] }), "ownSave marks a modifier on a save");
  has(spellExtractionProblems({ effects: [row({ pickKind: true })] }), "pickKind offers the row's vsKinds");
  has(spellExtractionProblems({ effects: [row({ exemptSizeOver: "man" })] }), "effects[0].exemptSizeOver is located from the page");
});

t("the extraction rules know the invocation-level keys and refuse a range that runs backwards", () => {
  const problems = (over) => spellExtractionProblems({ effects: [{ key: "k", type: "damage", ...over }] });
  const has = (list, s) => assert.ok(list.some((p) => p.includes(s)), `expected a problem naming: ${s}\n${list.join("\n")}`);
  const lacks = (list, s) => assert.ok(list.every((p) => !p.includes(s)), `unexpected problem naming: ${s}\n${list.join("\n")}`);
  // The keys are known to the extraction: neither is reported as a key an extraction does not carry.
  for (const over of [{ invocationFrom: 2 }, { invocationTo: 4 }, { invocationFrom: 2, invocationTo: 4 }, { invocationFrom: 3, invocationTo: 3 }]) {
    const list = problems(over);
    lacks(list, "which a spell row extraction does not");
    lacks(list, "is above invocationTo");
    lacks(list, "is a whole number of an invocation level");
  }
  has(problems({ invocationFrom: 5, invocationTo: 2 }), "effects[0].invocationFrom is above invocationTo");
  has(problems({ invocationFrom: 2.5 }), "effects[0].invocationFrom is a whole number of an invocation level");
  has(problems({ invocationTo: "3" }), "effects[0].invocationTo is a whole number of an invocation level");
  lacks(problems({ invocationFrom: 5 }), "is above invocationTo");
  lacks(problems({ invocationTo: 1 }), "is above invocationTo");
  lacks(problems({}), "invocation");
});

t("an extraction locates a row's invocation range from the page, refuses a literal one, and the lint knows both keys as locatable", () => {
  const prose = paras("At invocation levels two through five the bolt deals 1d6 force damage.");
  const lower = { into: "invocationFrom", pattern: "levels\\s*(\\w+)\\s*through" };
  const upper = { into: "invocationTo", pattern: "through\\s*(\\w+)\\s*the bolt" };
  const spec = (from, over = {}) => ({ key: "bolt", type: "damage", appliesTo: "target", saveEffect: "half", delivery: "none", lasts: "instant", from, ...over });
  const roll = { into: "roll", pattern: `deals\\s*(${DICE})` };
  const [row] = materializeEffects([spec([roll, lower, upper])], prose);
  assert.equal(row.invocationFrom, 2, "a word numeral reads as its figure");
  assert.equal(row.invocationTo, 5);
  assert.equal(row.unread, undefined);
  const [low] = materializeEffects([spec([roll, lower])], prose);
  assert.equal(low.invocationFrom, 2, "a lower bound alone is a half-open row");
  assert.equal(low.invocationTo, undefined);
  assert.deepEqual(spellExtractionProblems({ effects: [spec([roll, lower, upper])] }), [], "locating both keys is well formed");
  assert.ok(spellExtractionProblems({ effects: [spec([roll], { invocationTo: 4 })] }).some((p) => p.includes("invocationTo is located from the page")), "a literal bound is a printed value");
});

t("a row whose invocation range runs backwards, or whose bound the page does not print, is dropped even under onMiss blank", () => {
  const base = { key: "bolt", type: "damage", appliesTo: "target", saveEffect: "half", delivery: "none", lasts: "instant" };
  const roll = { into: "roll", pattern: `deals\\s*(${DICE})` };
  const lower = { into: "invocationFrom", pattern: "levels\\s*(\\w+)\\s*through" };
  const upper = { into: "invocationTo", pattern: "through\\s*(\\w+)\\s*the bolt" };
  const backwards = paras("At invocation levels five through two the bolt deals 1d6 force damage.");
  assert.deepEqual(materializeEffects([{ ...base, from: [roll, lower, upper] }], backwards), [], "from above to is dropped");
  assert.deepEqual(materializeEffects([{ ...base, from: [roll, lower, upper], onMiss: "blank" }], backwards), [], "and under blank");
  const forwards = paras("At invocation levels two through five the bolt deals 1d6 force damage.");
  const unreadBound = { into: "invocationTo", pattern: "up to\\s*(\\w+)\\s*tier" };
  assert.deepEqual(materializeEffects([{ ...base, from: [roll, lower, unreadBound], onMiss: "blank" }], forwards), [], "an unread bound is no blank");
  const [blankRoll] = materializeEffects([{ ...base, from: [{ into: "roll", pattern: "deals\\s*(\\d+d\\d+)x" }, lower], onMiss: "blank" }], forwards);
  assert.deepEqual(blankRoll.unread, ["roll"], "any other miss still blanks");
  assert.equal(blankRoll.invocationFrom, 2);
});

/* -------------------------------------------- */
/*  a summon row's creature name                 */
/* -------------------------------------------- */

const SUMMON = { key: "call", type: "summon", ref: "def.creature.quillbeast", amount: 2, value: 3 };
const summonSpell = (rows = [SUMMON]) => {
  const specs = [{ key: "call", type: "summon" }];
  return { entry: entryFor(specs, null), node: { fields: { ...nodeFor(specs, null).fields, effects: rows } } };
};
// A world holding only what a test puts in it: ref → an invented creature's name.
const shelf = (held) => async (ref) => (held[ref] ? { documentName: "Actor", name: held[ref] } : null);
const ID = "def.spell.glimmerfrost";

const named = async (held, rows) => {
  const { entry, node } = summonSpell(rows);
  return (await bindSpellNamed(entry, node, ID, { actorOf: shelf(held) })).flags[MODULE_ID].spell.effects;
};

{
  const [row] = await named({ "def.creature.quillbeast": "Quillbeast of Teststead" });
  assert.equal(row.name, "Quillbeast of Teststead", "the referenced creature's materialized name rides on the row");
  assert.equal(row.ref, SUMMON.ref, "the ref is still the key");
  assert.equal(row.origin, "register");
  n++;
  console.log("ok - bindSpellNamed writes the referenced creature's materialized name onto its summon row");
}

{
  const [row] = await named({});
  assert.ok(!("name" in row), "a creature that is not imported leaves the row unnamed, never a stand-in");
  const [blank] = await named({ "def.creature.quillbeast": "   " });
  assert.ok(!("name" in blank), "a nameless document is no name");
  const [plain] = await named({ "def.creature.quillbeast": "Quillbeast" }, [{ key: "scorch", type: "damage", roll: "1d6", ref: "def.creature.quillbeast" }]);
  assert.ok(!("name" in plain), "only a summon row is named");
  const [loose] = await named({ "": "Quillbeast" }, [{ key: "call", type: "summon" }]);
  assert.ok(!("name" in loose), "a summon row with no ref has no creature");
  assert.equal(bindSpell(summonSpell().entry, summonSpell().node, ID).flags[MODULE_ID].spell.effects[0].name, undefined, "bindSpell alone names nothing");
  n++;
  console.log("ok - a summon row whose creature is not imported carries no name");
}

{
  const lookedUp = [];
  const names = await summonNamesOf([SUMMON, { ...SUMMON, key: "again" }, { type: "damage", ref: "def.creature.other" }], {
    actorOf: async (ref) => {
      lookedUp.push(ref);
      return { name: "Quillbeast" };
    },
  });
  assert.deepEqual(lookedUp, [SUMMON.ref], "one lookup per distinct ref, and none for a row that is not a summon");
  assert.deepEqual([...names], [[SUMMON.ref, "Quillbeast"]]);
  const thrown = await summonNamesOf([SUMMON], { actorOf: async () => { throw new Error("shelf down"); } });
  assert.equal(thrown.size, 0, "a lookup that throws is no answer");
  n++;
  console.log("ok - summonNamesOf looks each distinct summon ref up once, and a lookup that fails names nothing");
}

{
  const rowOf = (plan) => rowsAfter(plan)[0];
  const before = await named({});
  const document = stored(before);
  const first = refreshPlan(document, freshBuild(before), REPAIR.spell);
  assert.ok(!("name" in rowOf(first)), "the repair before the creature arrives leaves the row unnamed");
  const after = await named({ "def.creature.quillbeast": "Quillbeast of Teststead" });
  const plan = refreshPlan(document, freshBuild(after), REPAIR.spell);
  assert.equal(rowOf(plan).name, "Quillbeast of Teststead", "a repair after the creature arrives fills the name");
  assert.equal(rowOf(plan).origin, "register");
  const renamed = refreshPlan(stored(after), freshBuild(await named({ "def.creature.quillbeast": "Quillbeast, renamed" })), REPAIR.spell);
  assert.equal(rowOf(renamed).name, "Quillbeast, renamed", "and a later repair refreshes it");
  const gone = refreshPlan(stored(after), freshBuild(await named({})), REPAIR.spell);
  assert.ok(!("name" in rowOf(gone)), "a creature since removed blanks it again");
  const mine = { ...after[0], origin: "", name: "Judge's label" };
  const kept = refreshPlan(stored([mine]), freshBuild(after), REPAIR.spell);
  assert.equal(rowOf(kept).name, "Judge's label", "a row a Judge took over keeps its name");
  n++;
  console.log("ok - a repair fills a summon row's name once its creature is imported, and refreshes or clears it after");
}
