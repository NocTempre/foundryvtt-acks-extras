/**
 * What the class binder builds from a transform's recipe, and what the constructor
 * sheet makes of an experience column a Judge has typed over, with no Foundry.
 *
 * `bindClass` is run on an invented stage 2 recipe: a class whose experience and
 * titles are unread, the same class priced from its build, and a stub. What this
 * pins is the document it builds: the rows and their dice, the ladder merged
 * from the recipe, the choice awards the proficiency gains make, the unread
 * experience left null, the priced experience written with the build it came
 * from, and a class with no fields holding no rows. The words on the experience
 * cells are read from that build and the race's ladder: they need a class whose
 * price holds, which a seat sets up only by importing. Every name
 * and number is invented; the build's allocation is the shipped register row's.
 * The sheet's notices, the tooltip a priced class carries and the chassis
 * selects are `tools/e2e/classes/class-sheet.spec.mjs`'s.
 */
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Handlebars from "handlebars";
import { passed as pass, testAsync as test } from "./suite.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const LANG = JSON.parse(fs.readFileSync(path.join(ROOT, "lang", "en.json"), "utf8"));
const localize = (key) => LANG[key] ?? key;
const format = (key, data = {}) => localize(key).replaceAll(/\{(\w+)\}/g, (_, name) => String(data[name] ?? ""));

/* --- the Foundry the sheet reads, as little of it as the context needs ------------------------ */

class ItemSheetV2 {
  constructor(options = {}) {
    this.document = options.document;
  }

  get item() {
    return this.document;
  }

  get isEditable() {
    return true;
  }

  async _prepareContext() {
    const { TABS } = /** @type {{TABS?: {primary: {tabs: {id: string}[]}}}} */ (/** @type {unknown} */ (this.constructor));
    return { tabs: Object.fromEntries((TABS?.primary.tabs ?? []).map(({ id }) => [id, { id }])) };
  }
}
globalThis.game = { items: [], packs: [], i18n: { localize, format } };
globalThis.fromUuidSync = () => null;
globalThis.foundry = {
  abstract: { TypeDataModel: class {} },
  data: { fields: {}, operators: { ForcedDeletion: class {} } },
  utils: {
    deepClone: (o) => structuredClone(o),
    getProperty: (o, p) => p.split(".").reduce((a, k) => (a == null ? a : a[k]), o),
    setProperty: (o, p, v) => {
      const ks = p.split(".");
      const last = ks.pop();
      ks.reduce((a, k) => (a[k] ??= {}), o)[last] = v;
      return true;
    },
  },
  applications: {
    api: { HandlebarsApplicationMixin: (Base) => class extends Base {} },
    sheets: { ItemSheetV2 },
    ux: { DragDrop: { implementation: class { bind() { return null; } } }, TextEditor: { implementation: { enrichHTML: async (html) => html } } },
  },
};

const { default: ClassSheet } = await import("../scripts/classes/class-sheet.mjs");
const { default: ClassData } = await import("../scripts/classes/class-data.mjs");
const { pricedWords } = await import("../scripts/classes/builder-panel.mjs");
const { baseXpCost } = await import("../scripts/classes/builder-logic.mjs");
const { racialDieSteps } = await import("../scripts/classes/builder-powers.mjs");
const { bindClass, buildXp } = await import("../scripts/importer/importing.mjs");

/* --- the template line under test ------------------------------------------------------------- */

const hb = Handlebars.create();
hb.registerHelper("localize", (key, options) => format(key, options?.hash));
const xpLine = fs.readFileSync(path.join(ROOT, "templates", "classes", "class-progression.hbs"), "utf8").split("\n").find((l) => l.includes('name="system.levels.{{index}}.xp"'));
assert.ok(xpLine, "the sheet has an experience cell per level");
const renderXpCells = hb.compile(`{{#each levels}}${xpLine}\n{{/each}}`);
const decode = (s) => s.replaceAll("&#x27;", "'").replaceAll("&#x3D;", "=").replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
/** The text of the tooltips the experience cells carry, one per cell that has one. */
const tipsOf = (html) => [...html.matchAll(/data-tooltip-text="([^"]*)"/g)].map((m) => decode(m[1]));

/* --- the classes the binder builds from an invented recipe ------------------------------------- */

const rows = JSON.parse(fs.readFileSync(path.join(ROOT, "register", "cat", "p13-p23-classes.json"), "utf8"));
const spec = rows[0].class;
const entry = {
  kind: "kind.class",
  name: "Sheet Warden",
  book: "cat",
  cite: "CAT p.1",
  meta: { key: "sheetWarden", chassis: { saves: "fighter", attack: "fighter" } },
  build: spec.build,
};
const fields = { hitDie: "1d10", maximumLevel: 9 };
// Invented: a weapon narrowing charges from this fighting value (the fixture's is higher).
const MIN_FIGHTING = 1;
const TABLES = {
  budget: { smoothing: { level: 7, nearest: 1000 }, postEight: { fighter: 7000, crusaderThief: 5000, mage: 9000 }, xpFlatAfter: 6, xpGrowth: 2 },
  hd: [{ value: 0, cost: 10 }, { value: 1, cost: 20 }],
  fighting: [{ value: 2, sub: "", cost: 200 }],
  thievery: [{ value: 0, cost: 0 }],
  magicTypes: { arcane: { values: [{ value: 1, cost: 30 }] }, divine: { values: [{ value: 1, cost: 40 }] } },
  tradeoffs: ["weapons.unrestrictedBroad", "weapons.broadNarrow", "weapons.narrowRestricted"].map((key) => ({ key, xpDelta: 5, xpDeltaMinFighting: MIN_FIGHTING })),
};
const RACE_COST = 1111;
const priceOf = buildXp(spec.build, RACE_COST, TABLES, 9, "fighter");
/** The facts a transform hands the binder for an invented class: nine levels, one ladder, five proficiency gains, none of its experience or titles read unless `price`. */
const recipeFor = (price) => ({
  levels: Array.from({ length: 9 }, (_, i) => ({ level: i + 1, xp: price ? price.xp[i] : null, title: "", hd: i < 7 ? `${i + 1}d10` : `7d10+${(i - 6) * 3}` })),
  ladders: [{ key: "damageBonus", values: [[2, 2], [4, 4], [5, 6], [8, 8]].map(([atLevel, value]) => ({ atLevel, value, text: `+${value}` })) }],
  slotRows: [],
  requirements: [],
  keyAttributes: [],
  cleaves: { kind: "perLevel", base: 1, per: 1 },
  gains: [[1, "class"], [1, "general"], [2, "class"], [4, "general"], [7, "class"], [8, "general"]].map(([atLevel, kind]) => ({ atLevel, kind })),
  skills: [],
  priced: price,
});
const read = bindClass(entry, { fields }, "def.class.sheetWarden", { recipe: recipeFor(null) });
const priced = bindClass(entry, { fields }, "def.class.sheetWarden", { recipe: recipeFor(priceOf) });
const plain = bindClass({ ...entry, build: undefined }, { fields }, "def.class.sheetWarden", { recipe: recipeFor(null) });
const stub = bindClass(entry, null, "def.class.sheetWarden");

/** A class document the sheet can open: the built system on the real data model's prototype, and the built flags. */
const document = (built, mutate = (system) => system) => {
  const system = Object.assign(Object.create(ClassData.prototype), mutate(structuredClone(built.system)));
  const flags = structuredClone(built.flags ?? {});
  return { name: built.name, system, flags, getFlag: (scope, key) => flags[scope]?.[key], effects: [], _source: {}, isOwner: true };
};
/** The sheet's context for `doc`, and the experience cells of the template line that reads it. */
const open = async (doc) => {
  const context = await new ClassSheet({ document: doc })._prepareContext({});
  return { context, cells: renderXpCells(context) };
};

await test("a class whose experience is unread has its rows, its dice, its ladder and its choice awards, and no experience figure past the page's", () => {
  const { levels, ladders, awards } = read.system;
  assert.equal(levels.length, 9);
  assert.equal(levels[0].hd, "1d10");
  assert.equal(levels[8].hd, "7d10+6");
  assert.ok(levels.filter((r) => r.level > 1).every((r) => r.xp == null), "no experience past 1st level is read");
  assert.ok(levels.every((r) => r.title === ""), "no title is read");
  assert.equal(ladders.length, 1);
  assert.equal(ladders[0].key, "damageBonus");
  assert.deepEqual(ladders[0].values.map((r) => r.value), [2, 4, 6, 8]);
  assert.equal(awards.filter((a) => a.kind === "choice").length, 6);
  assert.equal(read.system.builder.enabled, true, "a class says its build whether or not the world can price it");
  assert.equal(plain.system.builder, undefined, "a class whose row states no build leaves the builder alone");
});

/** The race the build names, with an invented cost on the rung the class stands on. */
const RACE = { values: [{ value: 2, xpCost: RACE_COST }] };
/** @typedef {import("../scripts/classes/builder-powers.mjs").Builder & {magic: object[]}} Built */
const { builder: BUILT } = /** @type {{builder: Built}} */ (priced.system);
const BASE = /** @type {number} */ (priceOf?.base);
/** The words on the experience cells of a class whose 2nd level holds a figure. */
const wordsAt = (/** @type {number} */ second, { builder = BUILT, race = RACE, tables = TABLES } = {}) => pricedWords(builder, race, tables, second);

await test("a class priced from its build holds every figure, its build and its race, and the builder's own price is the figure at 2nd level", () => {
  const { levels, race } = priced.system;
  assert.ok(levels.every((r) => r.xp != null), "every level is priced");
  assert.equal(race, "def.race.catgirl");
  assert.deepEqual([BUILT.hdValue, BUILT.fighting?.value, BUILT.thievery?.value, BUILT.race?.value], [0, 2, 0, 2]);
  assert.deepEqual([BUILT.magic, BUILT.tradeoffs], [spec.build.magic, spec.build.tradeoffs]);
  assert.equal(baseXpCost(BUILT, TABLES, RACE), levels.find((r) => r.level === 2).xp);
});

await test("a class with no fields holds no rows and no ladder", () => {
  assert.equal(stub.system.levels.length, 0);
  assert.deepEqual(stub.system.ladders, []);
});

await test("the words on the experience cells name the race's cost, and say none for a build with no magic", () => {
  assert.ok(wordsAt(BASE).includes(`${RACE_COST} XP`));
  const builder = { ...BUILT, magic: [] };
  assert.ok(wordsAt(/** @type {number} */ (baseXpCost(builder, TABLES, RACE)), { builder }).includes(`magic ${localize("ACKS-CLASSES.sheet.xpBuildNoMagic")},`));
});

await test("they stand on every experience cell, leave once 2nd level is typed over, and are blank where a part of the price is missing", async () => {
  const xpTip = wordsAt(BASE);
  assert.ok("progression" in ClassSheet.PARTS, "a page that waits for the builder's tables is a part of its own");
  const { context } = await open(document(priced));
  assert.deepEqual(tipsOf(renderXpCells({ ...context, xpTip })), Array.from({ length: 9 }, () => xpTip));
  assert.deepEqual(tipsOf(renderXpCells({ ...context, xpTip: "" })), []);
  assert.equal(wordsAt(4321), "");
  assert.equal(wordsAt(BASE, { race: null }), "");
  assert.equal(wordsAt(BASE, { tables: null }), "");
  assert.equal(wordsAt(BASE, { tables: { ...TABLES, hd: [] } }), "");
});

await test("a rung moves the hit die beside the race's own steps, for a build that reaches it alone", () => {
  const race = { hitDieSteps: -1, values: [{ value: 0 }, { value: 4, hitDieSteps: 2 }] };
  const stepsAt = (value) => racialDieSteps({ race: { value } }, race);
  assert.deepEqual([stepsAt(-1), stepsAt(3), stepsAt(4)], [0, -1, 1]);
});

/* --- the inventories of a class, a race and a magic type ---------------------------------------- */

/** @type {(from: object, key: string) => unknown} */
const getAt = (from, key) => key.split(".").reduce((/** @type {unknown} */ held, part) => /** @type {Record<string, unknown> | undefined} */ (held)?.[part], from);
/** @type {(into: object, key: string, value: unknown) => void} */
const setAt = (into, key, value) => {
  const cut = key.lastIndexOf(".");
  Object.assign(/** @type {object} */ (getAt(into, key.slice(0, cut))), { [key.slice(cut + 1)]: value });
};
const { classLists } = await import("../scripts/classes/class-lists.mjs");
const { inOrder, listSockets, listViews } = await import("../scripts/classes/ref-sockets.mjs");
/** @typedef {{uuid: string, name: string, type: string, flags?: Record<string, Record<string, unknown>>}} Dropped */
/**
 * A sheet whose document keeps what is written on it, and its lists as drawn from it.
 * @param {Record<string, unknown>} system
 */
const inventorySheet = async (system) => {
  /** @type {(key: string) => unknown} */
  const at = (key) => getAt({ system }, `system.${key}`);
  /** @type {import("../scripts/classes/ref-sockets.mjs").RefSheet} */
  const sheet = {
    isEditable: true,
    submit: () => Promise.resolve(),
    item: {
      toObject: () => ({ system: structuredClone(system) }),
      update: (changes) => {
        for (const [key, value] of Object.entries(changes)) setAt({ system }, key, value);
        return Promise.resolve();
      },
    },
  };
  const lists = inOrder(await classLists(system, { ladders: () => [], needs: () => [], lists: () => [], rowOf: () => null }), sheet);
  const sockets = listSockets(lists, sheet);
  /** @type {(key: string, doc: Dropped, row?: number) => Promise<unknown>} */
  const drop = (key, doc, row = -1) => Promise.resolve(sockets[key]?.write(doc.uuid, doc, row));
  return { at, drop, sockets, views: listViews(lists, sheet) };
};
/** @type {(id: string, extra?: Partial<Dropped>) => Dropped} */
const dropped = (id, extra = {}) => ({ uuid: `Item.${id}`, name: `Ability ${id}`, type: "ability", ...extra });
const EMPTY = { classProfs: [], powers: [], skills: [] };

await test("a list takes its own kind once, and refuses another", async () => {
  const { at, drop, sockets } = await inventorySheet({ inventory: { ...EMPTY } });
  assert.ok(sockets.powers?.takes(dropped("a")));
  assert.ok(!sockets.powers?.takes(dropped("a", { type: "weapon" })));
  assert.deepEqual(["ability", "spell", "weapon"].map((type) => sockets.awards?.takes(dropped("a", { type }))), [true, true, false]);
  await drop("powers", dropped("a"));
  await drop("powers", dropped("a"));
  assert.deepEqual(at("inventory.powers"), ["uuid:Item.a"]);
  await drop("skills", dropped("b"));
  assert.deepEqual(at("inventory.skills"), [{ ref: "uuid:Item.b", ladderKey: "" }]);
});

await test("an ability dropped on a printed name takes its place, and one dropped beside it leaves the name standing", async () => {
  const { at, drop, views } = await inventorySheet({ inventory: { ...EMPTY }, unresolvedProfs: ["Reed Sense", "Quick Hands"] });
  assert.deepEqual(views.classProfs?.rows.map((r) => [r.name, r.missing]), [["Quick Hands", true], ["Reed Sense", true]]);
  await drop("classProfs", dropped("a"), 1);
  assert.deepEqual([at("inventory.classProfs"), at("unresolvedProfs")], [["uuid:Item.a"], ["Quick Hands"]]);
  await drop("classProfs", dropped("b"));
  assert.deepEqual([at("inventory.classProfs"), at("unresolvedProfs")], [["uuid:Item.a", "uuid:Item.b"], ["Quick Hands"]]);
});

await test("an award no ability answers keeps its level and note when one is dropped on it", async () => {
  const award = { kind: "fixed", ref: "", name: "Reed Sense", atLevel: 3, note: "Once a day.", needs: "" };
  const offer = { kind: "choice", ref: "", name: "", atLevel: 5, note: "", needs: "", choice: { from: "custom", refs: [] } };
  const { at, drop, views } = await inventorySheet({ awards: [offer, award] });
  assert.equal(views.awards?.rows.length, 1, "an offer is no row of the ladder");
  await drop("awards", dropped("a"), 0);
  assert.deepEqual(at("awards.1"), { ...award, ref: "uuid:Item.a", name: "Ability a" });
  await drop("offer-0", dropped("b"));
  assert.deepEqual(at("awards.0.choice.refs"), ["uuid:Item.b"]);
});

await test("a spell taken off a list takes the level stated beside it", async () => {
  const { at, sockets } = await inventorySheet({ casting: [{ key: "reed", label: "", spellList: ["Item.s", "Item.t"], spellLevels: [{ ref: "Item.s", level: 2 }, { ref: "Item.t", level: 1 }] }] });
  await sockets["spells-0"]?.remove?.(1);
  assert.deepEqual(at("casting.0"), { key: "reed", label: "", spellList: ["Item.t"], spellLevels: [{ ref: "Item.t", level: 1 }] });
});

await test("a custom power arrives at its own price, and a blank one stays blank", async () => {
  const { at, drop } = await inventorySheet({ builder: { powers: [], thievery: { skills: [], unlocks: [] } } });
  await drop("builderPowers", dropped("a", { flags: { "acks-extras": { extras: { powerValue: 0.5 } } } }));
  await drop("builderPowers", dropped("b"));
  const row = { atLevel: 1, note: "" };
  assert.deepEqual(at("builder.powers"), [{ ref: "uuid:Item.a", name: "Ability a", cost: 0.5, ...row }, { ref: "uuid:Item.b", name: "Ability b", cost: null, ...row }]);
});

await test("an award and a custom power may stand twice, and a printed name already listed is only cleared", async () => {
  const twice = await inventorySheet({ awards: [{ kind: "fixed", ref: "uuid:Item.a", name: "Ability a", atLevel: 2, note: "Once.", needs: "" }], builder: { powers: [{ ref: "uuid:Item.a", name: "Ability a", cost: 1, atLevel: 1, note: "" }] } });
  await twice.drop("awards", dropped("a"));
  await twice.drop("builderPowers", dropped("a"));
  assert.deepEqual([twice.at("awards.length"), twice.at("awards.0.note"), twice.at("awards.1.atLevel"), twice.at("builder.powers.length")], [2, "Once.", 2, 2]);
  const { at, drop, views } = await inventorySheet({ inventory: { ...EMPTY, classProfs: ["uuid:Item.a"] }, unresolvedProfs: ["Reed Sense"] });
  const row = views.classProfs?.rows.findIndex((r) => r.name === "Reed Sense");
  await drop("classProfs", dropped("a"), row);
  assert.deepEqual([at("inventory.classProfs"), at("unresolvedProfs")], [["uuid:Item.a"], []]);
});

await test("a library's own ability stands on a class without a second name, a racial trait beside its text", async () => {
  const cookbook = { flags: { "acks-extras": { cookbook: { id: "def.power.reed" } } } };
  const { at, drop, sockets } = await inventorySheet({ inventory: { ...EMPTY }, awards: [], racialTraits: [{ name: "Reed Sense", ref: "", html: "<p>Own.</p>" }] });
  await drop("awards", dropped("a", cookbook));
  await drop("racialTraits", dropped("a", cookbook), 0);
  await drop("racialTraits", dropped("b"));
  assert.deepEqual([at("awards.0.ref"), at("awards.0.name")], ["def.power.reed", ""]);
  assert.deepEqual(at("racialTraits"), [{ name: "", ref: "def.power.reed", html: "<p>Own.</p>" }, { name: "Ability b", ref: "uuid:Item.b", html: "" }]);
  assert.deepEqual(["awards", "racialTraits", "classProfs", "powers"].map((key) => Boolean(sockets[key]?.make)), [true, true, true, false]);
});

await test("a spell list stands by level then name, and a cross takes the row it is drawn on", async () => {
  const { at, sockets, views } = await inventorySheet({ casting: [{ key: "reed", label: "", spellList: ["Item.c", "Item.b", "Item.a"], spellLevels: [{ ref: "Item.c", level: 1 }, { ref: "Item.a", level: 2 }] }] });
  assert.deepEqual(views["spells-0"]?.rows.map((r) => r.name), ["Item.c", "Item.a", "Item.b"]);
  await sockets["spells-0"]?.remove?.(1);
  assert.deepEqual(at("casting.0.spellList"), ["Item.c", "Item.b"]);
});

/* --- a starting template's window --------------------------------------------------------------- */

const { TextEditor } = /** @type {{ TextEditor: { implementation: { getDragEventData: () => object } } }} */ (/** @type {unknown} */ (globalThis.foundry.applications.ux));
const { default: StartingTemplateSheet } = await import("../scripts/classes/starting-template-sheet.mjs");
/** @type {(id: string, type: string, places: string[], system?: object) => Dropped & {system: object, toObject: () => object}} A library document that says where it is worn. */
const good = (id, type, places, system = {}) => {
  const doc = { uuid: `Item.${id}`, id, name: id, img: "i.svg", type, system, flags: { "acks-extras": { gear: { slots: places } } } };
  return { ...doc, toObject: () => structuredClone(doc) };
};
const LIBRARY = [
  good("reed-coat", "item", ["body"]), good("reed-hat", "item", ["head"]), good("hook", "weapon", ["mainHand", "offHand"], { melee: true }), good("shell", "money", []),
  good("sense", "ability", []), good("ember", "spell", []), good("tongue", "language", []),
];
/** @typedef {{ uuid: string, at: string }} Worn */
/** @typedef {{ worn?: Worn[], waiting?: object[] }} KitFlag */
/** @typedef {{ uuid: string, name: string, system: { itemList: { name: string, quantity: number }[] }, flags: { "acks-extras": { startingTemplate: KitFlag } }, update?: (changes: object) => Promise<object> }} KitDoc */
/** @typedef {{ key: string, empty: boolean, rows: { name: string }[] }} KitPlace */
/** @typedef {{ kit: { places: KitPlace[], abilities: { missing: boolean, dropAt: string }[], gear: { name: string }[] } }} KitContext */
/** @typedef {{ submit: () => Promise<void>, dropped: (event: object) => Promise<void>, _prepareContext: (options: object) => Promise<KitContext> }} KitSheet */
const Kit = /** @type {{ new (options: object): KitSheet, DEFAULT_OPTIONS: { actions: Record<string, (this: KitSheet, event: object, target: object) => Promise<void>> } }} */ (/** @type {unknown} */ (StartingTemplateSheet));
/** The window over a template of the test's own, with every library document at hand, and what it says. */
const kitWindow = (/** @type {KitFlag} */ flag = {}, /** @type {KitDoc["system"]["itemList"]} */ itemList = []) => {
  /** @type {KitDoc} */
  const doc = { uuid: "Item.kit", name: "Kit", system: { itemList }, flags: { "acks-extras": { startingTemplate: flag } } };
  doc.update = (/** @type {object} */ changes) => {
    for (const [key, value] of Object.entries(changes)) setAt(doc, key, value);
    return Promise.resolve(doc);
  };
  const find = (/** @type {string} */ uuid) => Promise.resolve(LIBRARY.find((one) => one.uuid === uuid) ?? null);
  Object.assign(globalThis, { fromUuid: find, getDocumentClass: () => class { system = { encumbrance: { max6: 120 } }; } });
  Object.assign(globalThis.foundry.utils, { fromUuid: find, parseUuid: () => ({}) });
  const said = /** @type {string[]} */ ([]);
  Object.assign(globalThis, { ui: { notifications: { warn: (/** @type {string} */ line) => said.push(line), info: (/** @type {string} */ line) => said.push(line) } } });
  const sheet = new Kit({ document: doc });
  sheet.submit = () => Promise.resolve();
  const act = (/** @type {string} */ action, /** @type {Record<string, string>} */ row) => Kit.DEFAULT_OPTIONS.actions[action].call(sheet, {}, { dataset: row, closest: () => ({ dataset: row }) });
  const drop = async (/** @type {string} */ id, /** @type {string} */ zone, /** @type {object} */ own = {}) => {
    TextEditor.implementation.getDragEventData = () => ({ uuid: `Item.${id}`, ...own });
    await sheet.dropped({ target: { closest: () => ({ dataset: { drop: zone } }) } });
  };
  const held = () => ({ list: doc.system.itemList.map((row) => [row.name, row.quantity]), worn: doc.flags["acks-extras"].startingTemplate.worn });
  return { doc, sheet, act, drop, held, said };
};

await test("what is dropped on a template joins it where it was let go, and a place refuses what is not worn there", async () => {
  const { drop, held, said } = kitWindow();
  await drop("reed-coat", "slot:body");
  await drop("reed-hat", "any");
  await drop("sense", "slot:head");
  await drop("shell", "loose");
  await drop("shell", "loose");
  assert.deepEqual(held(), { list: [["reed-coat", 1], ["reed-hat", 1], ["sense", 1], ["shell", 2]], worn: [{ uuid: "Item.reed-coat", at: "body" }] });
  assert.deepEqual(said, []);
  await drop("reed-hat", "slot:body", { kit: "Item.kit" });
  await drop("tongue", "any");
  assert.equal(said.length, 2, "a hat on the body and a language are both refused, each with a line");
  assert.equal(held().list.length, 4);
});

await test("a row of the window moves between its places and the carried list, and is never counted again", async () => {
  const { act, drop, held } = kitWindow();
  await drop("reed-hat", "any");
  await act("kitWear", { itemId: "Item.reed-hat" });
  assert.deepEqual(held().worn, [{ uuid: "Item.reed-hat", at: "head" }]);
  await drop("reed-hat", "loose", { kit: "Item.kit", at: "head" });
  assert.deepEqual(held(), { list: [["reed-hat", 1]], worn: [] });
  await drop("reed-hat", "any", { kit: "Item.kit" });
  assert.deepEqual(held().list, [["reed-hat", 1]]);
  await act("kitRemove", { itemId: "Item.reed-hat" });
  assert.deepEqual(held().list, []);
});

await test("a printed name is filled by the drop on it, or crossed off, and the window shows every place", async () => {
  const waiting = [{ kind: "ability", name: "Reed Sense", qty: 2 }, { kind: "gear", name: "Eel spear", qty: 1 }];
  const { act, doc, drop, held, sheet } = kitWindow({ waiting, worn: [{ uuid: "Item.reed-coat", at: "body" }] }, /** @type {KitDoc["system"]["itemList"]} */ ([{ uuid: "Item.reed-coat", name: "reed-coat", type: "item", quantity: 1 }]));
  const { kit } = await sheet._prepareContext({});
  assert.deepEqual(kit.places.filter((place) => !place.empty).map((place) => [place.key, place.rows[0].name]), [["body", "reed-coat"]]);
  assert.ok(kit.places.length > 8, "an empty place is still drawn");
  assert.deepEqual([kit.abilities[0].missing, kit.abilities[0].dropAt, kit.gear.map((row) => row.name)], [true, "waiting:0", ["Eel spear"]]);
  await drop("sense", "waiting:0");
  assert.deepEqual(held().list, [["reed-coat", 1], ["sense", 2]]);
  await act("kitDrop", { itemId: "", waiting: "0" });
  assert.deepEqual(doc.flags["acks-extras"].startingTemplate.waiting, []);
});

console.log(`test-class-sheet: ${pass} checks passed.`);
