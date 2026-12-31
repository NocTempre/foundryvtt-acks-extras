// @ts-check
/**
 * The builds a book prints for its own spells, coming onto the spells
 * (`transforms/printed-builds.mjs`, `importing/spell-builds.mjs`), and what a
 * repair and a press on the Build tab leave of a hand's work. Offline; every
 * chart, figure and spell text is invented.
 *
 * Usage: node tools/importer/test-printed-builds.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { passed, test, testAsync } from "../suite.mjs";
import { gameOver, itemClass, itemShelf, MockFolder, noticesTo } from "./world-mock.mjs";

const { shelf, packs } = itemShelf();
const MockItem = itemClass(packs);
const ID = "def.spell.mageMissile";
const NAME = "Invented bolt";
const entry = { kind: "kind.spell", name: NAME, cite: "RR 1", pages: [1], book: "rr", fields: {} };
const files = /** @type {Record<string, object>} */ ({ registers: {}, index: { books: [], content: ["spells"] }, spells: { schema: "acks-cookbook/2", entries: { [ID]: entry } } });
const game = Object.assign(gameOver(packs), { actors: [] });
const fields = new Proxy({}, { get: () => Object });
Object.assign(globalThis, {
  ui: noticesTo([]), game, Item: MockItem, Folder: MockFolder, fromUuidSync: () => null,
  CONFIG: { Item: { dataModels: { "acks-extras.spellPiece": Object } } },
  foundry: {
    abstract: { DataModel: Object, TypeDataModel: Object }, data: { fields, validators: { isValidId: () => false } },
    utils: { getDocumentClass: () => MockItem, deepClone: structuredClone, escapeHTML: String, setProperty: () => true, mergeObject: (/** @type {object} */ a, /** @type {object} */ b) => ({ ...a, ...b }), fetchJsonWithTimeout: (/** @type {string} */ url) => Promise.resolve(files[/[^/]+(?=\.json)/u.exec(url)?.[0] ?? ""]) },
  },
});

const { registerTable } = await import("../../scripts/lib/tables.mjs");
const { REGISTER_ORIGIN, REGISTER_KEY } = await import("../../scripts/lib/magic-vocab.mjs");
const { OWN_WORDS } = await import("../../scripts/importer/books/jj/spell-builds.mjs");
const { buildsIn, halvesOf, readBuild } = await import("../../scripts/importer/transforms/build-reader.mjs");
const { readParagraphs } = await import("../../scripts/importer/prose-paragraphs.mjs");
const { printedBuild, printedBuildNames, withPrintedBuild } = await import("../../scripts/importer/transforms/printed-builds.mjs");
const { mergeRowsByOrigin } = await import("../../scripts/importer/refresh.mjs");
const { priceBuild } = await import("../../scripts/magic/spell-cost.mjs");
const { WRITTEN, applyBuild, composeSpell } = await import("../../scripts/magic/spell-pieces.mjs");
const { rowsOver, sameWork } = await import("../../scripts/magic/printed-rows.mjs");

/** @typedef {Record<string, unknown>} Row */
/** @typedef {import("../../scripts/magic/spell-pieces.mjs").SpellFlag} SpellFlag */

const factor = (/** @type {number} */ figure, /** @type {string} */ piece, numbers = "") => ({ label: `${piece} ${numbers}`, factor: `x ${figure}`, factorFigure: figure, piece, numbers, kind: "" });
const cost = (/** @type {number} */ figure, /** @type {string} */ piece, numbers = "", times = false) => ({ label: `${piece} ${numbers}`, baseCost: String(figure), baseCostFigure: figure, baseCostTimes: times, piece, numbers, kind: "" });
/** The build as its page prints it, broken over two columns. */
const printed = (/** @type {{target?: string, range?: string, total?: number}} */ { target = "creatures 1 (×2)", range = "feet 77 (×1.5)", total = 75 } = {}) => ({
  blastBuilds: { p1: { text: `Bolt, Invented (8): Blast, damageLevel 1d3 (50), damageMost 4 (×0.5), target ${target}, range ${range},` }, p2: { text: `duration concentration (×1), saveNone (×1), source (×1), total cost ${total}.` }, p3: { text: "Another (1): Blast, damageLevel 1d3 (50), total 50" } },
});
const charts = {
  blastEffects: { row2: cost(50, "damageLevel", "1d3"), row9: cost(0.5, "damageMost", "4", true) },
  blastTargeting: { row2: factor(2, "creatures", "1") }, blastRange: { row10: factor(1.5, "feet", "77") },
  ...printed(),
  blastDuration: { row7: factor(1, "concentration") }, blastSave: { row1: factor(1, "saveNone") }, blastSource: { row1: factor(1, "source") },
};
/** The spell as its page gave it. */
const page = () => /** @type {SpellFlag} */ ({
  range: { shape: "distance", value: 11, unit: "feet" }, save: { effect: "negates", category: "death" },
  effects: [
    { key: "missile", origin: REGISTER_ORIGIN, type: "damage", appliesTo: "target", roll: "1d3", damage: ["arcane"], extraordinary: true, note: "Its own words" },
    { key: "undone", origin: REGISTER_ORIGIN, type: "damage", appliesTo: "target", roll: "1d2", reversed: true, saveEffect: "negates" },
    { key: "told", origin: REGISTER_ORIGIN, type: "limitation", note: "A reminder" },
  ],
});
const keys = (/** @type {SpellFlag | undefined} */ spell) => (spell?.effects ?? []).map(({ key, origin }) => `${String(key)}:${String(origin)}`);
const given = async () => {
  const laid = await withPrintedBuild(ID, NAME, page());
  assert.ok(laid);
  return laid.spell;
};

test("what a spell keeps of its own is keyed by a spell the library has", () => {
  /** @type {unknown} */
  const book = JSON.parse(readFileSync("cookbook/spells.json", "utf8"));
  const { entries } = /** @type {{entries: Record<string, object>}} */ (book);
  assert.deepEqual(Object.keys(OWN_WORDS).filter((id) => !entries[`def.spell.${id}`]), []);
  for (const key of Object.values(OWN_WORDS).flat()) assert.match(key, REGISTER_KEY);
});

test("text in columns is read a box at a time, and a build that runs on is one", () => {
  const line = (/** @type {string} */ str, /** @type {number} */ x, /** @type {number} */ y) => ({ str, x, y, w: 50, h: 9 });
  const pages = [[line("A chart", 10, 20), line("One (1): a (5),", 10, 50), line("Two (2): c (6)", 210, 50), line("b (×2)", 210, 30)], [line("d (×3)", 10, 40), line("A note under them", 10, 99)]];
  const boxes = [{ page: 0, xMin: 0, xMax: 200, yMin: 40, yMax: 90 }, { page: 0, xMin: 200, xMax: 400, yMin: 0, yMax: 90 }, { page: 1, xMin: 0, xMax: 200, yMin: 0, yMax: 90 }];
  assert.deepEqual(buildsIn(Object.values(readParagraphs(pages, { bodyH: 9, boxes }))), [{ name: "One", text: "a (5), b (×2)" }, { name: "Two", text: "c (6) d (×3)" }]);
});

/** @typedef {[id: string, label: string, figure: number, times?: boolean]} Line */
const chart = (/** @type {Record<string, Line[]>} */ parts) => (/** @type {string} */ school, /** @type {string} */ part) =>
  (parts[`${school} ${part}`] ?? []).map(([id, label, figure, times = part !== "effect"]) => ({ id, label, figure, times, piece: "" }));
const charts2 = chart({
  "red effect": [["row1", "Hurls a pebble", 20], ["row2", "Hurls 2 pebbles", 20], ["row3", "Sings loudly", 4], ["row4", "Pebble is small", 0.5, true]],
  "red target": [["row9", "Goats of one herd", 1], ["row1", "1 goat", 2], ["row2", "1 goat or 1 cow", 2], ["row3", "All cows", 3]], "red range": [["row1", "30’", 2]], "blue effect": [["row1", "Paints a goat", 7]],
});
const reads = (/** @type {string} */ text) => readBuild(text, "red", { charts: charts2, schools: ["red", "blue"] });
/** Each half as its type and the rows it names, `=` before one that stands as its own words. */
const named = (/** @type {string} */ text) => {
  const build = reads(text);
  return "unread" in build ? `unread ${build.unread}` : build.halves.map(({ school, rows }) => `${school} ${rows.map(({ part, id, text: own, to }) => `${id ? `${part} ${id}` : `=${own.trim()}`}${to && `>${to}`}`).join(", ")}`).join("; ");
};

test("a clause names the one row its figure and its words agree with", () => {
  assert.equal(named("Red, hurl a pebble (20), target 1 goat (×2), total cost 40."), "red effect row1, target row1");
  assert.equal(named("Red, hurls 2 pebbles (20), range 30’ (×2), cost 40"), "red effect row2, range row1");
  assert.equal(named("Red, hurls a pebble (20), target 1 goat or 1 cow (×2), total 40"), "red effect row1, target row2");
  assert.equal(named("Red, hurls 2 pebbles (20), range arm (×1), of old (×1), cost 20"), "red effect row2, =range arm, =of old");
  const reach = reads("Red, hurls 2 pebbles (20), range arm (×1), of old (×1), cost 20");
  assert.deepEqual("unread" in reach ? [] : reach.halves[0]?.rows.map(({ part }) => part), ["effect", "range", "target"], "own words stand under the part they name");
  assert.match(named("Red, hurls 3 pebbles (20), total 20"), /^unread/u, "a figure of another row");
  assert.match(named("Red, throws stones (20), total 20"), /^unread/u);
  assert.match(named("Red, hurls a pebble (21), total 21"), /^unread/u);
});

test("a clause is never guessed from a word its rows share by chance, nor read as another part's row", () => {
  const cases = /** @type {[string, string][]} */ ([
    ["Red, they cannot hear a thing (20), total 20", "a word that only starts like one of a row's"],
    ["Red, hurls a pebble (20), range all cows (×3), total 60", "a range is never a target"],
    ["Red, hurls a pebble (20), extra 2 cows (×5), total 100", "a factor of its own is one the clause opens with"],
    ["Red, hurls a pebble (20), target 1 goat alone (×1), total 20", "a factor of one whose words are a row's"],
    ["Red, hurls a pebble (20), total 1,250. It has 20 pages.", "only the total closes a build"],
    ["Red, hurls a pebble (20, sings loudly (4), total 4", "a bracket left open swallows no clause"],
    ["Red, mice hurls zebras (20), total 20", "one word of several"],
    ["Red, hurls a pebble (20), all cows (×3), all cows (×3), total 180", "a clause printed twice"],
    ["Red, hurls a pebble (20), total 20.6", "a total is rounded by a share of it"],
    ["Of red goats, hurls a pebble (20), total 21", "an opening that is more than a type's name"],
    ["Red, cost 0", "no clause, no build"],
  ]);
  for (const [text, why] of cases) assert.match(named(text), /^unread/u, why);
  assert.equal(named("sings loudly, off key (4), total 4"), "red effect row3", "no type is named, so nothing is taken for one");
});

test("a build is read whole or not at all: its rows come to its printed total", () => {
  assert.equal(named("Red, hurls a pebble (20), total 41"), "unread 41");
  assert.equal(named("Red, hurls a pebble (20), no total"), "unread ");
  assert.equal(named("Red, hurls a pebble (20), in green (×1), × 3 of them (×3), total 60"), "red effect row1, =in green, =× 3 of them");
  assert.equal(named("Red, hurls a pebble (20), sings loudly (4), pebble is small (×0.5), total 22"), "red effect row1, effect row3, effect row4>effect2");
  assert.equal(named("Red, hurls a pebble (20), sings loudly (4), pebble is small (×0.5), total 12"), "red effect row1, effect row3, effect row4");
});

test("a build of two types is read a half at a time, each to its own total", () => {
  const text = "Red, hurls a pebble (20), all cows (×3), cost 60; and Blue, paints a goat (7), cost 7; total cost 67.";
  assert.deepEqual(halvesOf(text).map(({ clauses, totals }) => [clauses.length, totals]), [[2, [60]], [1, [7, 67]]]);
  assert.equal(named(text), "red effect row1, target row3; blue effect row1");
  for (const [one, other] of [["cost 60", "cost 80"], ["cost 7;", "cost 9;"], ["cost 67", "cost 7"]]) assert.match(named(text.replace(String(one), String(other))), /^unread/u, "each total is its own");
});

await testAsync("a build is laid on its spell: the figures are the build's, and what it cannot say is the page's", async () => {
  assert.equal(await withPrintedBuild(ID, NAME, page()), null, "no page, no build");
  registerTable({ id: "customSpells", tables: charts });
  assert.equal(await withPrintedBuild(ID, "No such spell", page()), null);
  assert.deepEqual([NAME, "Another", "A third"].map(printedBuildNames()), [true, true, false]);
  registerTable({ id: "customSpells", tables: { ...charts, ...printed({ total: 76 }) } });
  assert.deepEqual([await printedBuild(ID, NAME, page()), await withPrintedBuild(ID, NAME, page())], [{ unread: "76" }, null], "one that does not read");
  registerTable({ id: "customSpells", tables: charts });
  const spell = /** @type {SpellFlag & {build: import("../../scripts/magic/spell-cost.mjs").SpellBuild}} */ (await given());
  assert.equal(priceBuild(spell.build, 10).points, 75);
  assert.deepEqual(keys(spell), ["undone:register", "told:register", "missile:printed"]);
  const missile = spell.effects?.at(-1);
  assert.deepEqual([missile?.["roll"], missile?.["value"], missile?.["max"], missile?.["damage"]], ["1d3", { kind: "perLevel", base: 1, per: 1 }, { kind: "flat", flat: 4 }, ["arcane"]]);
  assert.deepEqual([missile?.["extraordinary"], missile?.["note"]], [true, "Its own words"]);
  assert.deepEqual([/** @type {{value?: number} | undefined} */ (spell["range"])?.value, spell.save?.category], [77, "death"], "the reverse keeps its save");
});

await testAsync("a touch whose reverse reaches further keeps its range, and a spell of the caster alone is so in every row", async () => {
  const far = { shape: "touchOrDistance", value: 99, unit: "feet" };
  const lay = async (/** @type {string} */ piece, /** @type {string} */ aimed) => {
    registerTable({ id: "customSpells", tables: { ...charts, blastRange: { row10: factor(1, piece) }, blastTargeting: { row2: factor(1, aimed, "1") }, ...printed({ target: `${aimed} 1 (×1)`, range: `${piece} (×1)`, total: 25 }) } });
    const laid = await withPrintedBuild(ID, NAME, { range: far, effects: [{ key: "ward", origin: REGISTER_ORIGIN, type: "modifier", appliesTo: "recipient" }] });
    registerTable({ id: "customSpells", tables: charts });
    return [laid?.spell["range"], laid?.spell.effects?.[0]?.["appliesTo"]];
  };
  assert.deepEqual(await lay("touch", "creatures"), [far, "recipient"]);
  assert.equal((await lay("self", "willing"))[1], "self");
});

test("a build keeps the page's choice and timing, adds what the page lacks, and never doubles or unseats what it has", () => {
  const read = [{ key: "heal", type: "heal", pick: "cure", controlEnd: "stays" }, { key: "cure", type: "conditionRemove", conditions: ["paralyzed"], pick: "cure" }, { key: "pit", type: "createObject" }];
  const made = rowsOver([
    { key: "_heal", type: "heal", roll: "1d3", pick: "_heal", controlEnd: "gone" }, { key: "_healOr", type: "conditionRemove", conditions: ["paralyzed"], pick: "_heal" },
    { key: "_pit", type: "wall" }, { key: "_new", type: "slay" }, { key: "_new1", type: "limitation" },
  ], read);
  assert.deepEqual(made, [{ key: "_heal", type: "heal", roll: "1d3", pick: "cure", controlEnd: "stays" }, { key: "_new", type: "slay" }]);
  assert.deepEqual(rowsOver([{ key: "_heal", type: "heal" }], read, { own: ["heal"] }), []);
  assert.deepEqual(rowsOver([{ key: "_say", type: "limitation" }], read, { told: new Set(["_say"]) }), [{ key: "_say", type: "limitation" }]);
  assert.deepEqual(rowsOver([{ key: "_aid", type: "capability", appliesTo: "target", saveEffect: "none" }], [{ key: "aid", type: "capability", appliesTo: "recipient" }]).map((row) => row["appliesTo"]), ["recipient"], "a willing creature stays one");
});

test("an effect of a hand's stands in for the build's only where it does the same to the same", () => {
  const built = { key: "effect1", type: "damage", appliesTo: "target", damage: ["cold"], roll: "2d4" };
  const stands = (/** @type {Row} */ own) => sameWork({ key: "mine", type: "damage", roll: "1", ...own }, built);
  assert.deepEqual([{}, { appliesTo: "target", damage: ["cold", "fire"] }, { key: "effect1", type: "heal" }].map(stands), [true, true, true]);
  assert.deepEqual([{ appliesTo: "self" }, { damage: ["fire"] }, { reversed: true }, { type: "heal" }].map(stands), [false, false, false, false]);
});

await testAsync("a repair writes the build's row again, holds one a hand edited or a press wrote, and leaves a deleted one off", async () => {
  const fresh = (await given()).effects ?? [];
  const stored = (/** @type {Row} */ more) => fresh.map((row) => (row["key"] === "missile" ? { ...row, roll: "9d9", ...more } : row));
  const roll = (/** @type {object[]} */ rows) => rows.filter((row) => Reflect.get(row, "key") === "missile").map((row) => /** @type {unknown} */ (Reflect.get(row, "roll")));
  assert.deepEqual(roll(mergeRowsByOrigin(stored({}), fresh).rows), ["1d3"]);
  for (const origin of ["", "build"]) {
    const { rows, kept } = mergeRowsByOrigin(stored({ origin }), fresh);
    assert.deepEqual([roll(rows), kept.length], [["9d9"], 1]);
  }
  assert.deepEqual(roll(mergeRowsByOrigin([], fresh, { retired: ["missile"] }).rows), []);
});

await testAsync("a press on the book's build writes its rows in place, and one taken out of it does not come back", async () => {
  const spell = /** @type {SpellFlag & {build: import("../../scripts/magic/spell-cost.mjs").SpellBuild}} */ (await given());
  const said = { parts: WRITTEN };
  const pressed = applyBuild(spell, composeSpell(spell.build), said).change;
  assert.deepEqual(keys(pressed), ["undone:register", "told:register", "missile:build"]);
  assert.equal("save" in pressed, false);
  const bare = applyBuild(spell, composeSpell({ ...spell.build, rows: [] }), said).change;
  assert.deepEqual([keys(bare), bare.retired], [["undone:register", "told:register"], ["missile"]]);
});

await testAsync("a spell the world holds takes its build once, a hand's changes stand, and one built by hand is passed over", async () => {
  const { initCookbook, loadCookbook } = await import("../../scripts/importer/importing/state.mjs");
  const { importSpells } = await import("../../scripts/importer/importing/variations.mjs");
  const { importSpellBuilds } = await import("../../scripts/importer/importing/spell-builds.mjs");
  const { default: SpellExtras } = await import("../../scripts/magic/spell-extras.mjs");
  Reflect.set(SpellExtras, "fromSource", (/** @type {object} */ data) => ({ toObject: () => data }));
  initCookbook({ sessionDocs: new Map([["rr", { doc: {} }]]) });
  assert.ok(await loadCookbook());
  registerTable({ id: "customSpells", tables: {} });
  await importSpells();
  registerTable({ id: "customSpells", tables: charts });
  const [doc] = shelf.contents;
  assert.ok(doc);
  const mine = () => /** @type {{spell: SpellFlag & {build?: {rows: Row[]}, target?: {count?: object}}, cookbook: {read?: {spell?: object}}}} */ (doc.flags?.["acks-extras"]);
  assert.equal(mine().spell.build, undefined, "no chart yet");
  const update = Reflect.get(doc, "update");
  /** @type {object[]} */
  const writes = [];
  Reflect.set(doc, "toObject", () => structuredClone({ name: "", type: doc.type, system: {}, flags: doc.flags }));
  Reflect.set(doc, "update", (/** @type {{flags: {"acks-extras": {spell: object, cookbook: {read: object}}}}} */ patch) => {
    writes.push(patch);
    const { spell, cookbook } = patch.flags["acks-extras"];
    Object.assign(mine().spell, spell);
    Object.assign(mine().cookbook, cookbook);
    return Promise.resolve(doc);
  });
  assert.ok(update);
  mine().spell.build = { rows: [{ key: "a" }] };
  assert.equal(await importSpellBuilds({ quiet: true }), 0, "built by hand");
  delete mine().spell.build;
  Reflect.set(mine().spell, "range", { shape: "distance", value: 5, unit: "feet" });
  mine().spell.effects = [{ key: "missile", origin: "", type: "damage", roll: "7d7" }];
  assert.equal(await importSpellBuilds({ quiet: true }), 1);
  assert.equal(/** @type {{value?: number} | undefined} */ (mine().spell["range"])?.value, 5, "a range a hand set");
  assert.deepEqual(mine().spell.effects?.map((row) => row["roll"]), ["7d7"], "an effect a hand set");
  assert.deepEqual(mine().spell.retired, ["effect1"], "and the build's own does not come back beside it");
  assert.deepEqual([mine().spell.build?.rows.length, Boolean(mine().spell.target?.count)], [7, true]);
  assert.equal(await importSpellBuilds({ quiet: true }), 0, "once");
  assert.equal(writes.length, 1);
});

await testAsync("a spell whose build does not read keeps the effects its page gives, and one that lost them takes them again", async () => {
  const { importSpellBuilds } = await import("../../scripts/importer/importing/spell-builds.mjs");
  const { forgetLibrary } = await import("../../scripts/importer/importing/target.mjs");
  const { initCookbook } = await import("../../scripts/importer/importing/state.mjs");
  const words = { str: "Nothing invented harms you.", transform: [9, 0, 0, 9, 20, 700], width: 120, height: 9, fontName: "f", hasEOL: false };
  const sheet = { view: [0, 0, 600, 800], rotate: 0, getViewport: () => ({ width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] }), getTextContent: () => Promise.resolve({ items: [words], styles: {} }) };
  initCookbook({ sessionDocs: new Map([["rr", { doc: { numPages: 1, getPage: () => Promise.resolve(sheet) } }]]) });
  Object.assign(entry.fields, { description: { op: "text", page: 1, paras: [{ box: { x0: 0, x1: 600, y0: 0, y1: 800 } }] }, effects: { op: "effects", specs: [{ key: "ward", type: "immunity", appliesTo: "recipient" }] } });
  registerTable({ id: "customSpells", tables: { ...charts, ...printed({ total: 99 }) } });
  const own = [{ key: "ward", origin: REGISTER_ORIGIN, type: "immunity" }];
  for (const effects of [own, []]) {
    const [doc] = shelf.contents;
    assert.ok(doc);
    const flags = { cookbook: { id: ID, book: "rr" }, spell: { effects: structuredClone(effects) } };
    Object.assign(doc, { flags: { "acks-extras": flags } });
    forgetLibrary();
    assert.equal(await importSpellBuilds({ quiet: true }), 0);
    assert.deepEqual(keys(flags.spell), ["ward:register"]);
  }
  registerTable({ id: "customSpells", tables: charts });
});

await testAsync("with the switch off no build is given, and the step does nothing", async () => {
  const { registerAutomations } = await import("../../scripts/lib/automations.mjs");
  const { importSpellBuilds } = await import("../../scripts/importer/importing/spell-builds.mjs");
  const { bindPrintedBuild } = await import("../../scripts/importer/transforms/printed-builds.mjs");
  const item = { name: NAME, system: {}, flags: { "acks-extras": { spell: page(), cookbook: {} } } };
  assert.ok((await bindPrintedBuild(ID, structuredClone(item))).change);
  Object.assign(game, { settings: { register: () => undefined, get: () => false } });
  registerAutomations();
  assert.deepEqual([(await bindPrintedBuild(ID, item)).change, await importSpellBuilds({ quiet: true })], [null, 0]);
});

console.log(`test-printed-builds: ${passed} cases passed.`);
