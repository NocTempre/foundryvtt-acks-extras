/**
 * Offline tests for what the recipe editor decides on plain data
 * (scripts/monsters/recipe-editor-view.mjs): the tables' rows and counts, the
 * single change each control makes, which document each entry point opens, and
 * the reading pane's marks. Foundry-free and book-free: every part, word,
 * sentence and page reference below is invented.
 *
 * What a seat sees of the editor (the window, its fields, the refused values,
 * the mount link, the read-only seat, the import's Reset) is asserted in
 * tools/e2e/monsters/recipe-editor.spec.mjs.
 *
 * Run: node tools/test-recipe-editor-view.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readEcologyRecipe } from "../scripts/importer/ecology-recipe.mjs";
import { bookText } from "../scripts/importer/prose.mjs";
import { REGISTER_ORIGIN } from "../scripts/lib/magic-vocab.mjs";
import { readStored, savePart, sentenceMarks } from "../scripts/monsters/recipe-editor-logic.mjs";
import { MONSTERS_LANG, RECIPE_STATES, buildContext, changesFor, countEdit, doorOf, extrasAt } from "../scripts/monsters/recipe-editor-view.mjs";

const tests = [];
const t = (name, fn) => tests.push([name, fn]);

const LANG = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));
const format = (key, data = {}) => (LANG[key] ?? key).replaceAll(/\{(\w+)\}/g, (_, n) => String(data[n] ?? ""));
const loc = (key, data) => format(key, data);
const K = (key) => `${MONSTERS_LANG}.recipe.${key}`;
const read = (name) => readFileSync(new URL(`../templates/monsters/${name}`, import.meta.url), "utf8");

/** A part in the stored shape, as the import writes it. */
const part = (key, role, over = {}) => ({
  key, origin: REGISTER_ORIGIN, label: over.label ?? key, role,
  source: { uuid: "", templateCell: "", stat: "", name: "", ...over.source },
  count: { dice: "", literal: null, ratioOf: "", percent: null, round: "", perUnit: "", forEvery: null, ...over.count },
  chance: over.chance ?? null,
  when: { state: "", place: "", units: [], ...over.when },
  branch: { group: "", band: "" },
  moraleWhileAlive: over.moraleWhileAlive ?? null, fixedHp: over.fixedHp ?? null, cite: over.cite ?? "XX p. 1", basis: over.basis ?? "page",
});

const IMPORT = [
  part("size-wilderness-wandering", "body", { label: "band", count: { dice: "1d6" }, when: { state: "wandering", place: "wilderness", units: ["band"] } }),
  part("size-dungeon-lair", "unit", { label: "hold", source: { name: "band" }, count: { dice: "1d10" }, when: { state: "lair", place: "dungeon", units: ["hold"] } }),
  part("archers", "body", { count: { ratioOf: "unit", percent: 40, round: "up" }, when: { units: ["band"] } }),
  part("leader-chief", "leader", { label: "QA chief", count: { literal: 1 }, moraleWhileAlive: 2, when: { units: ["hold", "band"] } }),
  part("mounts", "mount", { label: "QA riders' mounts", source: { name: "QA qux" }, count: { dice: "1d4" } }),
  part("pen-lair", "captive", { label: "QA prisoners", count: { dice: "2d4", perUnit: "band" }, chance: 10, when: { state: "lair", units: ["band"] } }),
];
const clone = (x) => structuredClone(x);
const LIBRARY = [{ name: "QA Qux", uuid: "Actor.qux1" }, { name: "QA Qux, giant", uuid: "Actor.qux2" }, { name: "QA Other", uuid: "Actor.oth1" }];

/** The context for one render, with the defaults of a Judge's open window. */
const ctxOf = (over = {}) => buildContext({ recipe: clone(IMPORT), readCopy: clone(IMPORT), state: "lair", canWrite: true, library: LIBRARY, cite: "XX p. 1", loc, ...over });

/* -------------------------------------------- */
/*  The context                                  */
/* -------------------------------------------- */

t("the tables are the tab's state, each row named by its label, its role or its place in the key", () => {
  const c = ctxOf();
  assert.deepEqual(c.units.map((r) => r.key), ["size-dungeon-lair"]);
  assert.deepEqual(c.parts.map((r) => r.key), ["archers", "leader-chief", "mounts", "pen-lair"]);
  assert.deepEqual(c.states.map((s) => [s.key, s.active]), RECIPE_STATES.map((s) => [s, s === "lair"]));
  assert.equal(c.parts[0].name, "archers");
  assert.equal(c.partsLabel, format(K("partsCount"), { n: 4 }));
  assert.ok(c.partsTip.includes("XX p. 1") && c.head.tip.includes("XX p. 1"));
  assert.ok(ctxOf({ cite: "" }).head.tip.length > 0, "the hand count carries a tooltip with no page too");
  assert.equal(c.parts[0].muted, false);
});

t("a share reads as a share of the units, and a count rolled per unit says which", () => {
  const c = ctxOf();
  assert.equal(c.parts[0].countText, format(K("count.share"), { text: "40%", of: format(K("count.ofUnits")) }));
  assert.equal(c.parts.find((r) => r.key === "pen-lair").countText, format(K("count.per"), { text: "2d4", unit: "band" }));
});

t("a count for every so many bodies reads as its die for every block, names what it counts, and its tooltip gives the block size", () => {
  const dep = part("dep", "dependant", { label: "QA dep", count: { dice: "3d5", ratioOf: "bodies", forEvery: 6 }, when: { units: ["band"] } });
  const recipe = [...clone(IMPORT), dep];
  const row = ctxOf({ recipe, readCopy: recipe }).parts.find((r) => r.key === "dep");
  assert.equal(row.countText, format(K("count.every"), { text: "3d5", n: 6, of: format(K("count.ofBodies")) }));
  assert.match(row.tip, /for every 6 bodies/);
  const named = [...clone(IMPORT), part("dep", "dependant", { label: "QA dep", count: { literal: 1, ratioOf: "archers", forEvery: 4 }, when: { units: ["band"] } })];
  assert.equal(ctxOf({ recipe: named, readCopy: named }).parts.find((r) => r.key === "dep").countText, format(K("count.every"), { text: "1", n: 4, of: "archers" }));
});

t("a share of another part names that part, and a unit word's case does not matter to its checkbox", () => {
  const shares = [...clone(IMPORT), part("warriors", "body", { label: "QA warriors", count: { ratioOf: "archers", percent: 60 }, when: { units: ["band"] } })];
  const row = ctxOf({ recipe: shares, readCopy: shares }).parts.find((r) => r.key === "warriors");
  assert.equal(row.countText, format(K("count.share"), { text: "60%", of: "archers" }));
  assert.match(row.countText, /^60% of archers$/);
  assert.match(ctxOf().parts[0].countText, /^40% of the units$/);
  assert.deepEqual(changesFor("unit", false, { when: { units: ["Band", "hold"] } }, "band").changes, { when: { units: ["hold"] } });
});

t("a blank figure carries the page reference alone", () => {
  const blanked = clone(IMPORT).map((p) => (p.key === "mounts" ? { ...p, count: { ...p.count, dice: "" } } : p));
  const row = ctxOf({ recipe: blanked, readCopy: blanked }).parts.find((r) => r.key === "mounts");
  assert.equal(row.countBlank, true);
  assert.equal(row.countTip, "XX p. 1");
});

t("Found in lists the places the recipe names and filters both tables; none named, no select", () => {
  const c = ctxOf({ state: "wandering" });
  assert.deepEqual(c.places.map((p) => p.value), ["", "wilderness", "dungeon"]);
  assert.equal(c.places[1].label, LANG[K("place.wilderness")]);
  assert.deepEqual(ctxOf({ state: "wandering", place: "dungeon" }).units.map((r) => r.key), []);
  assert.deepEqual(ctxOf({ state: "wandering", place: "wilderness" }).units.map((r) => r.key), ["size-wilderness-wandering"]);
  const none = clone(IMPORT).map((p) => ({ ...p, when: { ...p.when, place: "" } }));
  assert.deepEqual(ctxOf({ recipe: none, readCopy: none }).places, []);
});

/* -------------------------------------------- */
/*  One change from one control                  */
/* -------------------------------------------- */

t("a control makes only its own field's change, so a field left alone is never rewritten", () => {
  assert.deepEqual(changesFor("label", "QA new", IMPORT[3]), { ok: true, changes: { label: "QA new" } });
  assert.deepEqual(changesFor("state", "lair", IMPORT[3]), { ok: true, changes: { when: { state: "lair" } } });
  assert.deepEqual(changesFor("morale", "3", IMPORT[3]).changes, { moraleWhileAlive: "3" });
  assert.deepEqual(changesFor("fixedHp", "", IMPORT[3]).changes, { fixedHp: "" });
  assert.equal(changesFor("nope", "x", IMPORT[3]).ok, false);
});

t("a unit word's checkbox keeps the part's other words", () => {
  const leader = IMPORT[3];
  assert.deepEqual(changesFor("unit", false, leader, "band").changes, { when: { units: ["hold"] } });
  assert.deepEqual(changesFor("unit", true, leader, "gang").changes, { when: { units: ["hold", "band", "gang"] } });
  const next = savePart(clone(IMPORT), IMPORT, "leader-chief", changesFor("unit", false, leader, "band").changes);
  assert.deepEqual(next.find((p) => p.key === "leader-chief").when.units, ["hold"]);
  assert.equal(next.find((p) => p.key === "leader-chief").origin, "");
});

t("a for-every count keeps what it counts and its block size when a die or figure is typed, and a percentage makes it a share of the same", () => {
  const dep = part("dep", "dependant", { count: { dice: "3d5", ratioOf: "bodies", forEvery: 6 } });
  assert.deepEqual(countEdit("3d4", dep), { ok: true, count: { dice: "3d4", literal: null, ratioOf: "bodies", percent: null, forEvery: 6 } });
  assert.deepEqual(countEdit("2", dep), { ok: true, count: { dice: "", literal: 2, ratioOf: "bodies", percent: null, forEvery: 6 } });
  assert.deepEqual(countEdit("40%", dep), { ok: true, count: { dice: "", literal: null, forEvery: null, ratioOf: "bodies", percent: 40 } });
  assert.deepEqual(changesFor("forEvery", "", dep).changes.count, { ratioOf: "", forEvery: null });
  assert.deepEqual(changesFor("forEvery", "8", IMPORT[4]).changes.count, { ratioOf: "bodies", forEvery: 8 });
  assert.equal(changesFor("countOf", "unit", dep).ok, false, "a share of the units is a percentage");
  assert.deepEqual(countEdit("", dep), { ok: true, count: { dice: "", literal: null, ratioOf: "", percent: null, forEvery: null } }, "blank clears the count whole");
  const recipe = [...clone(IMPORT), dep];
  const saved = savePart(recipe, recipe, "dep", changesFor("count", "3d4", dep).changes);
  assert.deepEqual([saved.find((p) => p.key === "dep").count.dice, saved.find((p) => p.key === "dep").count.forEvery], ["3d4", 6]);
});

t("a share keeps its ratio when a percentage is typed, and a figure typed over it replaces the share", () => {
  const share = IMPORT[2];
  assert.deepEqual(countEdit("55%", share), { ok: true, count: { dice: "", literal: null, forEvery: null, ratioOf: "unit", percent: 55 } });
  assert.deepEqual(countEdit("40%", share), { ok: true, count: { dice: "", literal: null, forEvery: null, ratioOf: "unit", percent: 40 } });
  assert.equal(countEdit("3", share).count.ratioOf, "");
  assert.equal(countEdit("1d8", share).count.dice, "1d8");
  assert.equal(countEdit("55%", IMPORT[0]).ok, false, "a Units row is sized by its line and takes no share");
  const same = savePart(clone(IMPORT), IMPORT, "archers", changesFor("count", "40%", share).changes);
  assert.equal(same.find((p) => p.key === "archers").origin, REGISTER_ORIGIN);
  const other = savePart(clone(IMPORT), IMPORT, "archers", changesFor("count", "55%", share).changes);
  assert.equal(other.find((p) => p.key === "archers").origin, "");
  assert.equal(other.find((p) => p.key === "archers").count.ratioOf, "unit");
});

/* -------------------------------------------- */
/*  The doors                                    */
/* -------------------------------------------- */

const TEMPLATE = {
  type: "acks-extras.template", name: "QA Family", uuid: "Actor.fam1",
  system: { axes: [{ key: "variant", options: [{ key: "qa", label: "QA Breed", flags: { "acks-extras": { extras: { encounter: { dungeon: {} }, recipe: [] } } } }] }] },
};
const MONSTER = { type: "monster", name: "QA Creature", uuid: "Actor.mon1", flags: { "acks-extras": { extras: { description: { combat: "<p>x</p>" } } } } };

t("a monster actor opens its own recipe, a template opens the option named, a host opens the option its record names", () => {
  const m = doorOf(MONSTER);
  assert.deepEqual([m.ok, m.target.kind, m.option], [true, "actor", ""]);
  const o = doorOf(TEMPLATE, { optionKey: "qa" });
  assert.deepEqual([o.ok, o.target.kind, o.option, o.name, o.doc], [true, "option", "QA Breed", "QA Family", TEMPLATE]);
  const h = doorOf({ type: "faction", name: "QA Host", system: { units: [] } }, { hostTemplate: { doc: TEMPLATE, variant: "qa" } });
  assert.deepEqual([h.ok, h.doc, h.target.optionKey, h.option], [true, TEMPLATE, "qa", "QA Breed"]);
});

t("nothing opens where the subject, the option or the host's record is missing, each with its own reason", () => {
  assert.equal(doorOf(null).reason, "noDoc");
  assert.equal(doorOf(TEMPLATE).reason, "noOption", "a template with no option named");
  assert.equal(doorOf(TEMPLATE, { optionKey: "zz" }).reason, "noOption");
  const host = { type: "faction", name: "QA Host", system: { units: [] } };
  assert.equal(doorOf(host).reason, "noRecord");
  assert.equal(doorOf(host, { hostTemplate: { doc: TEMPLATE, variant: "" } }).reason, "noRecord");
  assert.equal(doorOf(host, { hostTemplate: { doc: TEMPLATE, variant: "zz" } }).reason, "noOption");
});

t("a target's extras are the actor's own or the variant option's", () => {
  assert.equal(extrasAt(MONSTER, doorOf(MONSTER).target).description.combat, "<p>x</p>");
  const o = doorOf(TEMPLATE, { optionKey: "qa" });
  assert.deepEqual(Object.keys(extrasAt(TEMPLATE, o.target)), ["encounter", "recipe"]);
});

/* -------------------------------------------- */
/*  The reading pane                             */
/* -------------------------------------------- */

const COMBAT = ["35% of gangs or warbands encountered will be archers (round down), 65% will be warriors (round up).", "A QA sentence no locator reads."];
const ECOLOGY = ["Each zorb gang will be led by two champions with 9 AC and 14 HD. A zorb lair or village will be led by a chieftain with 13 AC and 21 HD."];
const stored = (paras) => bookText(paras, "XX p. 2", { id: "qa-1" });

t("the pane's sentences are grouped by paragraph, read ones name their parts, and the unread are counted", () => {
  const wrote = readEcologyRecipe({ combat: COMBAT, ecology: ECOLOGY, encounter: null, variant: "zorb", cite: "XX p. 2" });
  const r = readStored({ combat: stored(COMBAT), ecology: stored(ECOLOGY), encounter: null, variant: "zorb", cite: "XX p. 2" });
  const marks = sentenceMarks(r.paragraphs, wrote, r.sentences);
  const c = ctxOf({ recipe: wrote, readCopy: wrote, marks, editKey: "leader-chieftain" });
  assert.equal(c.pane.paragraphs.length, 3);
  const flat = c.pane.paragraphs.flatMap((p) => p.sentences);
  assert.ok(flat.some((s) => s.read && s.keys.includes("leader-chieftain")));
  assert.ok(flat.some((s) => s.unread));
  assert.equal(c.pane.unread, flat.filter((s) => s.unread).length);
  assert.ok(c.pane.selected.length > 0 && c.pane.selected.every((s) => flat.some((f) => f.text === s.text && f.selected)));
  assert.ok(flat.every((s) => s.press));
  assert.ok(ctxOf({ recipe: wrote, readCopy: wrote, marks, canWrite: false }).pane.paragraphs.flatMap((p) => p.sentences).every((s) => !s.press));
});

/* -------------------------------------------- */
/*  The strings                                  */
/* -------------------------------------------- */

t("every string the editor draws is a key of lang/en.json or a listed Foundry or system key", () => {
  const foreign = JSON.parse(readFileSync(new URL("./foreign-lang-keys.json", import.meta.url), "utf8"));
  const listed = new Set([...foreign.foundry.keys, ...foreign.acks.keys]);
  const used = new Set();
  for (const file of ["recipe-editor.hbs", "recipe-row.hbs", "recipe-editor-footer.hbs"]) for (const m of read(file).matchAll(/localize "([^"]+)"/g)) used.add(m[1]);
  for (const m of readFileSync(new URL("../scripts/monsters/recipe-editor-view.mjs", import.meta.url), "utf8").matchAll(/K\(`?"?([\w.${}]+)/g)) {
    if (!m[1].includes("$")) used.add(K(m[1]));
  }
  for (const key of used) assert.ok(key in LANG || listed.has(key), key);
  for (const r of ["body", "unit", "leader", "young", "dependant", "guard", "captive", "caster", "mount", "beast", "none"]) assert.ok(K(`role.${r}`) in LANG, r);
  for (const k of ["notice.noDoc", "notice.noOption", "notice.noRecord", "notice.noWrite", "notice.noPart", "title", "titleOption"]) assert.ok(K(k) in LANG, k);
});

let failures = 0;
for (const [name, fn] of tests) {
  try {
    fn();
    console.log(`ok    ${name}`);
  } catch (error) {
    failures++;
    console.error(`FAIL  ${name}\n      ${error.message}`);
  }
}
console.log(`\ntest-recipe-editor-view: ${tests.length - failures}/${tests.length} passed`);
if (failures) process.exit(1);
