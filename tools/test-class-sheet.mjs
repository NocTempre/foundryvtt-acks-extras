/**
 * What the class binder builds from a transform's recipe, and what the constructor
 * sheet makes of an experience column a Judge has typed over, with no Foundry.
 *
 * `bindClass` is run on an invented stage 2 recipe: a class whose experience and
 * titles are unread, the same class priced from its build, and a stub. What this
 * pins is the document it builds: the rows and their dice, the ladder merged
 * from the recipe, the choice awards the proficiency gains make, the unread
 * experience left null, the priced experience written with the build's own
 * record, whose base is the figure standing at 2nd level (the sheet names the
 * build only while that holds), and a class with no fields holding no rows.
 * The two cases that stand on the sheet's context and the experience cell's
 * template line need an imported class's `xpBuild` record, which only the
 * importer writes and a seat cannot set up: the tooltip's no-magic wording, and
 * the tooltip leaving once a Judge types over the priced 2nd level. Every name
 * and number is invented; the build's allocation is the shipped register row's.
 * The sheet's notices, the tooltip a priced class carries and the chassis
 * selects are `tools/e2e/classes/class-sheet.spec.mjs`'s.
 */
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Handlebars from "handlebars";

let pass = 0;
const test = async (name, fn) => {
  try {
    await fn();
    pass++;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
};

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
    return {};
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
    ux: { TextEditor: { implementation: { enrichHTML: async (html) => html } } },
  },
};

const { default: ClassSheet } = await import("../scripts/classes/class-sheet.mjs");
const { default: ClassData } = await import("../scripts/classes/class-data.mjs");
const { bindClass, buildXp } = await import("../scripts/importer/importing.mjs");

/* --- the template line under test ------------------------------------------------------------- */

const hb = Handlebars.create();
hb.registerHelper("localize", (key, options) => format(key, options?.hash));
const xpLine = fs.readFileSync(path.join(ROOT, "templates", "classes", "class-sheet.hbs"), "utf8").split("\n").find((l) => l.includes('name="system.levels.{{index}}.xp"'));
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
  budget: { smoothing: { level: 7, nearest: 1000 }, postEight: { fighter: 7000, crusaderThief: 5000, mage: 9000 }, xpFlatAfter: 6 },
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
const withLevels = (fn) => (system) => ({ ...system, levels: system.levels.map(fn) });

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
  assert.equal(read.flags?.["acks-extras"]?.xpBuild, undefined, "an unpriced class records no build");
});

await test("a class priced from its build holds every figure and the record whose base is the figure at 2nd level", () => {
  const { levels } = priced.system;
  assert.ok(levels.every((r) => r.xp != null), "every level is priced");
  const build = priced.flags["acks-extras"].xpBuild;
  assert.equal(levels.find((r) => r.level === 2).xp, build.base, "the sheet names the build only while 2nd level still holds its base");
  assert.equal(build.raceCost, RACE_COST);
});

await test("a class with no fields holds no rows and no ladder", () => {
  assert.equal(stub.system.levels.length, 0);
  assert.deepEqual(stub.system.ladders, []);
});

await test("a build with no magic says none in the tooltip", async () => {
  const doc = document(priced);
  doc.flags["acks-extras"].xpBuild.magic = "";
  const { context } = await open(doc);
  assert.ok(context.xpTip.includes(`magic ${localize("ACKS-CLASSES.sheet.xpBuildNoMagic")},`));
});

await test("a Judge's figure typed over the priced 2nd level takes the tooltip away, and one beyond it leaves it standing", async () => {
  const { context: whole, cells: tipped } = await open(document(priced));
  assert.equal(tipsOf(tipped).length, 9, "every experience cell carries the tooltip");
  assert.ok(tipsOf(tipped).every((t) => t === whole.xpTip));
  const typed = await open(document(priced, withLevels((r) => (r.level === 2 ? { ...r, xp: 4321 } : r))));
  assert.equal(typed.context.xpTip, "");
  assert.deepEqual(tipsOf(typed.cells), []);
  const beyond = await open(document(priced, withLevels((r) => (r.level === 5 ? { ...r, xp: 4321 } : r))));
  assert.notEqual(beyond.context.xpTip, "", "a figure typed beyond 2nd level leaves the price's own recorded base standing");
});

console.log(`test-class-sheet: ${pass} checks passed.`);
