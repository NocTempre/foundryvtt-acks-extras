/**
 * A class built from a stage 2 recipe, and the pieces beside it.
 *
 * A class whose progression is a stored table set takes its levels, ladders,
 * requirements, cleave rule and proficiency gains from a transform's recipe
 * (`catClassRecipe`), and its experience is priced from its class-creation
 * build against the world's builder tables (`buildXp`). A class that states its
 * proficiency schedule in sentences states it by spans (`reads.gains`). The class repair keeps what a Judge typed into an
 * unread cell (`REPAIR.class` `fillUnread`).
 *
 * Every paragraph and number here is invented; the build's allocation is the
 * shipped register row's, read from `register/cat/`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bindClass, buildXp } from "../../scripts/importer/importing.mjs";
import { REPAIR, refreshPlan } from "../../scripts/importer/refresh.mjs";
import { isUnset } from "../../scripts/lib/util.mjs";
import { holds as ok, passed as pass } from "../suite.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const rows = JSON.parse(fs.readFileSync(path.join(HERE, "..", "..", "register", "cat", "p13-p23-classes.json"), "utf8"));
const spec = rows[0].class;

/* --- the experience priced from the class's build ---------------------------------------- */

// Invented tables in the shape `assembleBuilderTables` emits; the allocation is the shipped row's.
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
const price = buildXp(spec.build, RACE_COST, TABLES, 9, "fighter");
const EXPECTED = [0, 1406, 2812, 5624, 11_248, 22_496, 29_000, 36_000, 43_000];
ok(
  "every level is priced: the allocation's costs and its rung's printed cost at 2nd, doubling to the imported level, then the chassis's flat step with the smoothed level rounded",
  JSON.stringify(price?.xp) === JSON.stringify(EXPECTED),
  JSON.stringify(price?.xp),
);
ok("the price records what it came from", price.base === 1406 && price.raceCost === RACE_COST, JSON.stringify(price));
ok("no tables in the world, no price", buildXp(spec.build, RACE_COST, null, 9, "fighter") === null);
ok("a race cost that is not read prices nothing", buildXp(spec.build, null, TABLES, 9, "fighter") === null);
const noDivine = { ...TABLES, magicTypes: { arcane: TABLES.magicTypes.arcane } };
ok("a category the tables cannot price leaves every level unread", buildXp(spec.build, RACE_COST, noDivine, 9, "fighter") === null);
ok("a thief or crusader chassis takes their shared step", buildXp(spec.build, RACE_COST, TABLES, 9, "thief").xp[8] === 37_000);
{
  const { xpFlatAfter: _gone, ...budget } = TABLES.budget;
  ok("a world that imported no level for the flat step prices nothing", buildXp(spec.build, RACE_COST, { ...TABLES, budget }, 9, "thief") === null);
}

// A weapon narrowing charges only from the imported fighting value, and a row
// whose price or whose threshold is not imported charges at no fighting value.
const withTradeoffs = (patch) => ({ ...TABLES, tradeoffs: TABLES.tradeoffs.map((row) => ({ ...row, ...patch })) });
const base2nd = (tables) => buildXp(spec.build, RACE_COST, tables, 9, "fighter").base;
const charged = base2nd(TABLES);
const narrowing = 5 * spec.build.tradeoffs.filter((key) => TABLES.tradeoffs.some((row) => row.key === key)).length;
ok("the build elects priced weapon narrowings", narrowing > 0);
ok("a weapon narrowing is not charged below the imported fighting value", base2nd(withTradeoffs({ xpDeltaMinFighting: 99 })) === charged - narrowing);
ok("a threshold not imported charges nothing", base2nd(withTradeoffs({ xpDeltaMinFighting: null })) === charged - narrowing && base2nd(withTradeoffs({ xpDeltaMinFighting: undefined })) === charged - narrowing);
ok("a price not imported charges nothing", base2nd(withTradeoffs({ xpDelta: null })) === charged - narrowing);

/* --- the whole class, from a recipe ------------------------------------------------------ */

const entry = {
  kind: "kind.class",
  name: "Invented Warden",
  book: "cat",
  cite: "CAT p.1",
  meta: { key: "inventedWarden", chassis: { saves: "fighter", attack: "fighter" } },
  build: spec.build,
};
const fields = { hitDie: "1d10", maximumLevel: 9 };
/** The facts a transform hands the binder for an invented class: nine levels, one ladder, five proficiency gains. */
const recipeFor = (priced) => ({
  levels: Array.from({ length: 9 }, (_, i) => ({ level: i + 1, xp: priced ? priced.xp[i] : null, title: "", hd: i < 7 ? `${i + 1}d10` : `7d10+${(i - 6) * 3}` })),
  ladders: [{ key: "damageBonus", values: [[2, 2], [4, 4], [5, 6], [8, 8]].map(([atLevel, value]) => ({ atLevel, value, text: `+${value}` })) }],
  slotRows: [],
  requirements: [],
  keyAttributes: [],
  cleaves: { kind: "perLevel", base: 1, per: 1 },
  gains: [[1, "class"], [1, "general"], [2, "class"], [4, "general"], [7, "class"], [8, "general"]].map(([atLevel, kind]) => ({ atLevel, kind })),
  skills: [],
  priced,
});
const built = bindClass(entry, { fields }, "def.class.inventedWarden", { recipe: recipeFor(null) }).system;
ok("the class is no stub", built.levels.length === 9, String(built.levels.length));
ok("it cleaves once per level", built.cleaves?.kind === "perLevel" && built.cleaves.base === 1 && built.cleaves.per === 1, JSON.stringify(built.cleaves));
ok("its ladder is on the class", built.ladders.some((l) => l.key === "damageBonus" && l.values.length === 4));
ok("attack and saves are the chassis's, not rows of its own", built.saveChassis === "fighter" && built.attackChassis === "fighter" && !built.saves.length && !built.attack.length);
ok("its proficiency gains are awards", built.awards.filter((a) => a.kind === "choice").length === 6, String(built.awards.length));
const bookless = bindClass(entry, null, "def.class.inventedWarden").system;
ok("bookless, the class stays a stub", bookless.levels.length === 0 && !bookless.ladders.length);

// A row that withholds its printed name carries a neutral label; the heading op
// reads the words off the Judge's page and the binder names the class with them.
const node = { fields };
const headed = (title, caps) => ({ fields: { ...fields, name: { ok: true, title, ...(caps ? { caps: true } : {}) } } });
ok("a class is named by the heading's read name", bindClass(entry, headed("Quillfen Keeper"), "def.class.inventedWarden").name === "Quillfen Keeper");
ok("a name the page sets in capitals is set as a title", bindClass(entry, headed("QUILLFEN KEEPER", true), "def.class.inventedWarden").name === "Quillfen Keeper");
ok("no name read, the entry's own label stands", bindClass(entry, node, "def.class.inventedWarden").name === entry.name && bindClass(entry, null, "def.class.inventedWarden").name === entry.name);
ok("the key stays the entry's own", bindClass(entry, headed("Quillfen Keeper"), "def.class.inventedWarden").system.key === bindClass(entry, node, "def.class.inventedWarden").system.key);

const pricedClass = bindClass(entry, node, "def.class.inventedWarden", { recipe: recipeFor(price) });
/** @typedef {{enabled: boolean, fighting: {value: number}, race: {value: number}, magic: object[], tradeoffs: string[]}} Built */
const { builder, race } = /** @type {{builder: Built, race: string}} */ (pricedClass.system);
ok("the build that priced it stands in the class builder, with its race", builder.enabled && builder.fighting.value === 2 && builder.race.value === 2 && builder.magic.length === 2 && builder.tradeoffs.length === 7 && race === "def.race.catgirl", JSON.stringify(builder));
globalThis.foundry = { data: { operators: { ForcedDeletion: class { gone = true; } } } };
const recorded = { type: "acks-extras.class", system: { levels: [], builder: { notes: "Typed." } }, flags: { "acks-extras": { xpBuild: { base: 9 } } } };
const repairedPrice = /** @type {{system: {builder: Built}, flags: Record<string, {xpBuild?: unknown}>}} */ (refreshPlan(recorded, pricedClass, REPAIR.class).update);
ok("the repair fills the builder of a held class, leaves its note and takes the old record off", repairedPrice.system.builder.race.value === 2 && !("notes" in repairedPrice.system.builder) && isUnset(repairedPrice.flags["acks-extras"]?.xpBuild), JSON.stringify(repairedPrice.flags));

/* --- the repair keeps what a Judge typed into an unread cell ----------------------------- */

const held = {
  type: "acks-extras.class",
  system: {
    levels: [
      { level: 1, xp: 0, title: "Typed One", hd: "1d4" },
      { level: 2, xp: 1234, title: "", hd: "2d4" },
    ],
  },
};
const fresh = { type: "acks-extras.class", system: { levels: recipeFor(null).levels } };
const plan = refreshPlan(held, fresh, REPAIR.class);
const out = plan.update.system.levels;
ok("the repair writes the build's dice", out[0].hd === "1d10" && out[1].hd === "2d10" && out.length === 9);
ok("a typed experience and title stay where the build read none", out[0].xp === 0 && out[0].title === "Typed One" && out[1].xp === 1234, JSON.stringify(out.slice(0, 2)));
ok("a level the Judge never typed stays unread", out[2].xp === null && out[2].title === "");
const read = refreshPlan(held, { type: "acks-extras.class", system: { levels: [{ level: 2, xp: 99, title: "Read", hd: "2d4" }] } }, REPAIR.class);
ok("a figure the build does read replaces the typed one", read.update.system.levels[0].xp === 99 && read.update.system.levels[0].title === "Read");
ok("planning leaves the stored rows as they were", held.system.levels[1].xp === 1234 && held.system.levels.length === 2);

/* --- a held stub is repaired into the shape a fresh import gives --------------------------- */

const stubHeld = { type: "acks-extras.class", name: "Held Stub", system: { levels: [], ladders: [], cleaves: {}, awards: [], saveChassis: "", attackChassis: "" } };
const refilled = refreshPlan(stubHeld, bindClass(entry, node, "def.class.inventedWarden", { recipe: recipeFor(null) }), REPAIR.class);
const refilledSystem = refilled.update.system;
ok("a stub takes the build's rows whole, one per level", refilled.refused === undefined && JSON.stringify(refilledSystem.levels) === JSON.stringify(built.levels) && refilledSystem.levels.length === 9);
ok("and its ladder, cleave and chassis", refilledSystem.ladders.length === 1 && refilledSystem.ladders[0].key === "damageBonus" && refilledSystem.cleaves.kind === "perLevel" && refilledSystem.saveChassis === "fighter" && refilledSystem.attackChassis === "fighter");
ok("and its proficiency gains as awards", refilledSystem.awards.filter((a) => a.kind === "choice").length === 6);
ok("and the build's name", refilled.update.name === "Invented Warden");

// A Judge's typed figure gives way to the build's price where the build prices the level; the typed title stays where the build reads none.
const typedHeld = {
  type: "acks-extras.class",
  system: { levels: [{ level: 1, xp: 0, title: "", hd: "1d4" }, { level: 2, xp: 4321, title: "Typed", hd: "2d4" }] },
};
const pricedRepair = refreshPlan(typedHeld, pricedClass, REPAIR.class).update.system.levels;
ok("a priced class takes its price back over a typed figure, keeps the typed title, and takes the build's dice", pricedRepair[1].xp === 1406 && pricedRepair[1].title === "Typed" && pricedRepair[1].hd === "2d10", JSON.stringify(pricedRepair[1]));

console.log(`test-class-prose-levels: ${pass} checks passed.`);
