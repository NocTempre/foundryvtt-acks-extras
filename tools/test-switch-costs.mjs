/**
 * What each step of changing the weapons in hand costs: the consumer that reads
 * the imported `weaponSwitch` table, and the shape of the extraction that fills it.
 * Every table below is INVENTED, and the read of the real page is
 * `test-extraction-content`, shape only. What this pins: a step answers an
 * `ACCESS_COSTS` id or null, never a default; nothing imported answers null
 * everywhere; a Judge's override replaces the table whole and may carry the
 * `sheathe` step no import fills; anything that is not an id is no cost; the
 * source says the Judge, the page the import recorded, or the shipped reference.
 * `switchWaivers` reads an ability's `swapWaiver` rows: a flag is true only for a
 * row whose `waived` the import read as true, never by the ability's name, and the
 * importer's own materializer is the path the rows are built through.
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
const { switchCost, switchCostSource, switchWaivers, waiverEntitlement, WAIVER_ABILITY_ID, SWAP_WAIVER_TARGET, WAIVER_KINDS, SWITCH_STEPS, SWITCH_TABLE } = await import("../scripts/equipment/switch-costs.mjs");
const { CONSUMED_TARGETS } = await import("../scripts/lib/typed-modifiers.mjs");
const { LOCATABLE_FIELDS, materializeEffects } = await import("../scripts/importer/executor.mjs");
const { RULEDATA_DOC } = await import("../scripts/equipment/overlays/scavenged.mjs");
const { gearRulesTableFigure } = await import("../scripts/equipment/gear-rules-figure.mjs");
const { registerTable, unregisterTable, PRIORITY } = await import("../scripts/lib/tables.mjs");
const { TABLE_EXTRACTIONS } = await import("../scripts/importer/table-extractions.mjs");

let pass = 0;
const check = (label, cond) => {
  assert.ok(cond, label);
  pass++;
};

/** A character carrying the gear stamp the tables hold now, as the figure keeper stores it. */
const gearHolder = () => ({ type: "character", flags: { "acks-extras": { gearRules: gearRulesTableFigure() } } });
const put = (priority, doc) => registerTable({ id: RULEDATA_DOC, ...doc }, { priority, source: "test" });
const clear = () => unregisterTable(RULEDATA_DOC);
const costs = () => Object.fromEntries(SWITCH_STEPS.map((s) => [s, switchCost(s, gearHolder())]));

check("the table's steps are the ones the design names, the sheathe step among them", SWITCH_STEPS.join() === "sheatheDraw,sheathe,drop,pickUp,readyShield" && SWITCH_TABLE === "weaponSwitch");

// Nothing imported: every step blank, and the source is the reference this feature ships.
clear();
check("with no document registered every step answers null and nothing throws", SWITCH_STEPS.every((s) => switchCost(s, gearHolder()) === null));
check("with nothing imported the source is the shipped page reference alone", JSON.stringify(switchCostSource(gearHolder())) === '{"cite":"ACKS-EQUIPMENT.weaponSwitch.cite"}');
put(PRIORITY.WORLD, { tables: { other: { x: 1 } } });
check("a document without the table answers null for every step", SWITCH_STEPS.every((s) => switchCost(s, gearHolder()) === null));
clear();

// An import, both ways round so each step is seen answering each id.
const A = { sheatheDraw: "free", drop: "action", pickUp: "action", readyShield: "free" };
const B = { sheatheDraw: "action", drop: "free", pickUp: "free", readyShield: "action" };
for (const table of [A, B]) {
  put(PRIORITY.WORLD, { tables: { [SWITCH_TABLE]: table }, cites: { [SWITCH_TABLE]: "XX p. 7" } });
  check(`each read step answers the id the table holds (${JSON.stringify(table)})`, Object.entries(table).every(([step, id]) => switchCost(step, gearHolder()) === id));
  check("a step no read fills answers null, and so does a step that is no entry of the table", switchCost("sheathe", gearHolder()) === null && switchCost("draw", gearHolder()) === null && switchCost("nonsense", gearHolder()) === null);
  clear();
}
put(PRIORITY.WORLD, { tables: { [SWITCH_TABLE]: A }, cites: { [SWITCH_TABLE]: "XX p. 7" } });
check("the source names the page the import recorded", JSON.stringify(switchCostSource(gearHolder())) === '{"cite":"XX p. 7"}');
clear();
put(PRIORITY.WORLD, { tables: { [SWITCH_TABLE]: A }, source: { pages: "XX 8" } });
check("without a per-table cite the document's own pages stand", switchCostSource(gearHolder()).cite === "XX 8");
clear();

// A Judge's override replaces the table whole, and may carry the step no import fills.
put(PRIORITY.WORLD, { tables: { [SWITCH_TABLE]: A }, cites: { [SWITCH_TABLE]: "XX p. 7" } });
put(PRIORITY.OVERRIDE, { tables: { [SWITCH_TABLE]: { sheathe: "free", sheatheDraw: "action" } } });
check("an override's sheathe step reads like any other", switchCost("sheathe", gearHolder()) === "free" && switchCost("sheatheDraw", gearHolder()) === "action");
check("an override replaces the table whole: a step it omits answers null, not the import's", switchCost("drop", gearHolder()) === null && switchCost("pickUp", gearHolder()) === null);
check("the source is the Judge's hand while an override holds the table", JSON.stringify(switchCostSource(gearHolder())) === '{"judge":true}');
clear();

// Whatever is not an id is no cost.
put(PRIORITY.OVERRIDE, { tables: { [SWITCH_TABLE]: { sheatheDraw: "none", drop: 1, pickUp: ["action"], readyShield: null, sheathe: "constructor" } } });
check("a value that is not an access-cost id answers null", Object.values(costs()).every((v) => v === null));
clear();

// The extraction: four reads on the page's own folio, each an action cost, none for the sheathe step.
const extraction = TABLE_EXTRACTIONS.equipment.tables[SWITCH_TABLE];
check("the extraction is a prose read on book rr at the movement-actions folio", extraction?.shape === "proseValues" && extraction.book === "rr" && extraction.printedPage === 294 && Boolean(extraction.locate));
check("it reads the step keys the consumer asks for, none for sheathe", extraction.values.map((v) => v.key).join() === "sheatheDraw,pickUp,readyShield,drop");
check("every value takes an action cost", extraction.values.every((v) => v.take === "actionCost"));
check("the list entries are read from their list head and the parenthetical from its own clause", extraction.values.filter((v) => v.listHead).map((v) => v.key).join() === "sheatheDraw,pickUp,readyShield" && !extraction.values.find((v) => v.key === "drop").listHead);
check("the equipment document cites the folio", /\bRR [^;]*\b294\b/.test(TABLE_EXTRACTIONS.equipment.source.pages));

// The waiver of a step's action: an ability's own `swapWaiver` rows, read as the import wrote them.
// Invented abilities, invented sentences, an invented pattern.
const ability = (name, effects, { cite = "XX 5", id } = {}) => ({
  id: name,
  name,
  type: "ability",
  system: {},
  flags: { "acks-extras": { cookbook: { id: id ?? `invented.${name}`, cite }, extras: { effects } } },
});
const waiverRow = (waives, over = {}) => ({ type: "modifier", target: "swapWaiver", waives, waived: true, ...over });
const holder = (...items) => ({ items });
const flat = (w) => JSON.stringify([w.weapon, w.shield]);

check("an actor with no abilities, or none at all, is waived of nothing", flat(switchWaivers(holder())) === "[false,false]" && flat(switchWaivers(null)) === "[false,false]" && flat(switchWaivers({})) === "[false,false]");
check("the answer names no source where nothing waives", switchWaivers(holder()).sources.weapon.length === 0 && switchWaivers(holder()).sources.shield.length === 0);

const both = holder(ability("Stand In", [waiverRow("weapon"), waiverRow("shield")]));
check("an ability carrying a read row of each kind waives both", flat(switchWaivers(both)) === "[true,true]");
check("the sources name the ability and its page, under each kind", JSON.stringify(switchWaivers(both).sources) === JSON.stringify({ weapon: [{ name: "Stand In", cite: "XX 5" }], shield: [{ name: "Stand In", cite: "XX 5" }] }));
check("a row of one kind waives that kind alone", flat(switchWaivers(holder(ability("A", [waiverRow("weapon")])))) === "[true,false]" && flat(switchWaivers(holder(ability("A", [waiverRow("shield")])))) === "[false,true]");

// An entitled character whose row was never read gets no waiver: the name is not a row.
check("an ability with no swapWaiver row waives nothing, whatever it is named", flat(switchWaivers(holder(ability("Fighting Style Specialization", [])))) === "[false,false]");
check("a row whose `waived` was never read as true waives nothing", flat(switchWaivers(holder(ability("A", [waiverRow("weapon", { waived: undefined }), waiverRow("shield", { waived: "true" }), waiverRow("shield", { waived: false })])))) === "[false,false]");
check("a row naming no known kind waives nothing", flat(switchWaivers(holder(ability("A", [waiverRow("both"), waiverRow(undefined), waiverRow("constructor")])))) === "[false,false]");
check("a row under a gate or a condition is not read, so a waiver is never applied on a guess", flat(switchWaivers(holder(ability("A", [waiverRow("weapon", { gate: { kind: "specializedStyle", style: "single" } }), waiverRow("shield", { condition: "while mounted" })])))) === "[false,false]");
check("a row of another target is no waiver", flat(switchWaivers(holder(ability("A", [{ type: "modifier", target: "initiative", waives: "weapon", waived: true }])))) === "[false,false]");
check("an item that is no ability is not read", flat(switchWaivers(holder({ ...ability("A", [waiverRow("weapon")]), type: "weapon" }))) === "[false,false]");

// Entitlement: the stamped ability held, and a kind unread wherever no row of it is applied.
const stamped = (effects) => holder(ability("Held", effects, { id: WAIVER_ABILITY_ID }));
const unreadOf = (actor) => JSON.stringify([waiverEntitlement(actor).weapon.unread, waiverEntitlement(actor).shield.unread]);
check("an actor without the stamped ability is entitled to nothing and reads nothing as unread", !waiverEntitlement(holder()).weapon.entitled && unreadOf(holder()) === "[false,false]" && unreadOf(null) === "[false,false]");
check("the stamped ability with no row is unread for both kinds", waiverEntitlement(stamped([])).weapon.entitled && unreadOf(stamped([])) === "[true,true]");
check("a row read as waived settles its kind, and only its kind", unreadOf(stamped([waiverRow("weapon")])) === "[false,true]" && unreadOf(stamped([waiverRow("weapon"), waiverRow("shield")])) === "[false,false]");
check("a row present and not read as waived is unread, like a missing row", unreadOf(stamped([waiverRow("weapon", { waived: undefined }), waiverRow("shield", { waived: false })])) === "[true,true]" && unreadOf(stamped([waiverRow("shield", { waived: "true" })])) === "[true,true]");
check("a row under a gate or a condition is unread, as switchWaivers does not apply it", unreadOf(stamped([waiverRow("weapon", { gate: { kind: "invented" } }), waiverRow("shield", { condition: "invented text" })])) === "[true,true]");

// Two abilities each waive a kind: both are named. Two copies of one definition count once.
const pair = holder(ability("First", [waiverRow("weapon")], { cite: "XX 1" }), ability("Second", [waiverRow("weapon"), waiverRow("shield")], { cite: "XX 2" }));
check("each ability that waives a kind is named under it, in order", JSON.stringify(switchWaivers(pair).sources) === JSON.stringify({ weapon: [{ name: "First", cite: "XX 1" }, { name: "Second", cite: "XX 2" }], shield: [{ name: "Second", cite: "XX 2" }] }));
const twins = holder(ability("Twin", [waiverRow("weapon")], { id: "invented.twin" }), { ...ability("Twin (pick)", [waiverRow("weapon")], { id: "invented.twin" }) });
check("two copies of one definition name it once", switchWaivers(twins).sources.weapon.length === 1);
check("an ability with no page names it with a blank cite", switchWaivers(holder(ability("Bare", [waiverRow("shield")], { cite: "" }))).sources.shield[0].cite === "");

// The real path: the importer's own materializer writes the row the consumer reads. Invented sentence and pattern.
const spec = (waives, pattern) => ({ type: "modifier", target: "swapWaiver", waives, from: { into: "waived", pattern } });
const prose = [{ text: "He stows the lantern or lifts the buckler at no cost." }];
const importedBoth = ability("Imported", materializeEffects([spec("weapon", "stows\\s*the\\s*lantern"), spec("shield", "lifts\\s*the\\s*buckler")], prose));
check("rows materialized from a page that states each waive each kind", flat(switchWaivers(holder(importedBoth))) === "[true,true]");
const importedOne = ability("Imported", materializeEffects([spec("weapon", "stows\\s*the\\s*lantern"), spec("shield", "swings\\s*the\\s*banner")], prose));
check("a page that states one leaves the other kind unwaived", flat(switchWaivers(holder(importedOne))) === "[true,false]");
const importedNone = ability("Imported", materializeEffects([spec("weapon", "stows\\s*the\\s*lantern")], []));
check("a bookless import writes no row and waives nothing", importedNone.flags["acks-extras"].extras.effects.length === 0 && flat(switchWaivers(holder(importedNone))) === "[false,false]");

check("the waiver target is the one the typed-modifier library hands the equipment feature", SWAP_WAIVER_TARGET === "swapWaiver" && CONSUMED_TARGETS[SWAP_WAIVER_TARGET] === "equipment");
check("the kinds are the two the rows name", WAIVER_KINDS.join() === "weapon,shield");
check("the importer may locate the flag", LOCATABLE_FIELDS.waived === "flag");

// The abilities bridge sets no domain for it: nothing reads a name-keyed grant.
const bridgeSource = fs.readFileSync(new URL("equipment/abilities-bridge.mjs", S), "utf8");
check("the abilities bridge no longer adds the free-swap domain by name", !bridgeSource.includes("FREE_SWAP"));

// The table is declared where the validate gate reads it from, as a literal.
const moduleSource = fs.readFileSync(new URL("equipment/module.mjs", S), "utf8");
check("module.mjs declares the table with expectTables", moduleSource.includes('expectTables(RULEDATA_DOC, ["weaponSwitch"])'));

console.log(`test-switch-costs: ${pass} checks passed.`);
