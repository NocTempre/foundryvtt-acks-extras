/**
 * What each step of changing the weapons in hand costs: the consumer that reads
 * the imported `weaponSwitch` table, and the shape of the recipe that fills it.
 * Every table below is INVENTED, and the read of the real page is
 * `test-recipe-content`, shape only. What this pins: a step answers an
 * `ACCESS_COSTS` id or null, never a default; nothing imported answers null
 * everywhere; a Judge's override replaces the table whole and may carry the
 * `sheathe` step no import fills; anything that is not an id is no cost; the
 * source says the Judge, the page the import recorded, or the shipped reference.
 *
 * Run: npm test
 */
import assert from "node:assert";
import fs from "node:fs";

globalThis.acksExtras ??= {};
globalThis.game = {
  settings: { get: () => undefined },
  i18n: {
    has: () => false,
    localize: (x) => x,
    format: (k, d = {}) => (Object.keys(d).length ? `${k} ${JSON.stringify(d)}` : k),
  },
  modules: { get: () => ({ active: false }) },
  users: { activeGM: null },
};

const S = new URL("../scripts/", import.meta.url);
const { switchCost, switchCostSource, SWITCH_STEPS, SWITCH_TABLE } = await import(new URL("equipment/switch-costs.mjs", S));
const { RULEDATA_DOC } = await import(new URL("equipment/overlays/scavenged.mjs", S));
const { registerTable, unregisterTable, PRIORITY } = await import(new URL("lib/tables.mjs", S));
const { TABLE_RECIPES } = await import(new URL("importer/table-recipes.mjs", S));

let pass = 0;
const check = (label, cond) => {
  assert.ok(cond, label);
  pass++;
};

const put = (priority, doc) => registerTable({ id: RULEDATA_DOC, ...doc }, { priority, source: "test" });
const clear = () => unregisterTable(RULEDATA_DOC);
const costs = () => Object.fromEntries(SWITCH_STEPS.map((s) => [s, switchCost(s)]));

check("the table's steps are the ones the design names, the sheathe step among them", SWITCH_STEPS.join() === "sheatheDraw,sheathe,drop,pickUp,readyShield" && SWITCH_TABLE === "weaponSwitch");

// Nothing imported: every step blank, and the source is the reference this feature ships.
clear();
check("with no document registered every step answers null and nothing throws", SWITCH_STEPS.every((s) => switchCost(s) === null));
check("with nothing imported the source is the shipped page reference alone", JSON.stringify(switchCostSource()) === '{"cite":"ACKS-EQUIPMENT.weaponSwitch.cite"}');
put(PRIORITY.WORLD, { tables: { other: { x: 1 } } });
check("a document without the table answers null for every step", SWITCH_STEPS.every((s) => switchCost(s) === null));
clear();

// An import, both ways round so each step is seen answering each id.
const A = { sheatheDraw: "free", drop: "action", pickUp: "action", readyShield: "free" };
const B = { sheatheDraw: "action", drop: "free", pickUp: "free", readyShield: "action" };
for (const table of [A, B]) {
  put(PRIORITY.WORLD, { tables: { [SWITCH_TABLE]: table }, cites: { [SWITCH_TABLE]: "XX p. 7" } });
  check(`each read step answers the id the table holds (${JSON.stringify(table)})`, Object.entries(table).every(([step, id]) => switchCost(step) === id));
  check("a step no read fills answers null, and so does a step that is no entry of the table", switchCost("sheathe") === null && switchCost("draw") === null && switchCost("nonsense") === null);
  clear();
}
put(PRIORITY.WORLD, { tables: { [SWITCH_TABLE]: A }, cites: { [SWITCH_TABLE]: "XX p. 7" } });
check("the source names the page the import recorded", JSON.stringify(switchCostSource()) === '{"cite":"XX p. 7"}');
clear();
put(PRIORITY.WORLD, { tables: { [SWITCH_TABLE]: A }, source: { pages: "XX 8" } });
check("without a per-table cite the document's own pages stand", switchCostSource().cite === "XX 8");
clear();

// A Judge's override replaces the table whole, and may carry the step no import fills.
put(PRIORITY.WORLD, { tables: { [SWITCH_TABLE]: A }, cites: { [SWITCH_TABLE]: "XX p. 7" } });
put(PRIORITY.OVERRIDE, { tables: { [SWITCH_TABLE]: { sheathe: "free", sheatheDraw: "action" } } });
check("an override's sheathe step reads like any other", switchCost("sheathe") === "free" && switchCost("sheatheDraw") === "action");
check("an override replaces the table whole: a step it omits answers null, not the import's", switchCost("drop") === null && switchCost("pickUp") === null);
check("the source is the Judge's hand while an override holds the table", JSON.stringify(switchCostSource()) === '{"judge":true}');
clear();

// Whatever is not an id is no cost.
put(PRIORITY.OVERRIDE, { tables: { [SWITCH_TABLE]: { sheatheDraw: "none", drop: 1, pickUp: ["action"], readyShield: null, sheathe: "constructor" } } });
check("a value that is not an access-cost id answers null", Object.values(costs()).every((v) => v === null));
clear();

// The recipe: four reads on the page's own folio, each an action cost, none for the sheathe step.
const recipe = TABLE_RECIPES.equipment.tables[SWITCH_TABLE];
check("the recipe is a prose read on book rr at the movement-actions folio", recipe?.shape === "proseValues" && recipe.book === "rr" && recipe.printedPage === 294 && !!recipe.locate);
check("it reads the step keys the consumer asks for, none for sheathe", recipe.values.map((v) => v.key).join() === "sheatheDraw,pickUp,readyShield,drop");
check("every value takes an action cost", recipe.values.every((v) => v.take === "actionCost"));
check("the list entries are read from their list head and the parenthetical from its own clause", recipe.values.filter((v) => v.listHead).map((v) => v.key).join() === "sheatheDraw,pickUp,readyShield" && !recipe.values.find((v) => v.key === "drop").listHead);
check("the equipment document cites the folio", /\bRR [^;]*\b294\b/.test(TABLE_RECIPES.equipment.source.pages));

// The table is declared where the validate gate reads it from, as a literal.
const moduleSource = fs.readFileSync(new URL("equipment/module.mjs", S), "utf8");
check("module.mjs declares the table with expectTables", /expectTables\(RULEDATA_DOC, \["weaponSwitch"\]\)/.test(moduleSource));

console.log(`test-switch-costs: ${pass} checks passed.`);
