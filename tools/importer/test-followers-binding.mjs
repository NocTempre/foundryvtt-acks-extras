/**
 * The followers import: the raw class grid, troop pages and companion sentence
 * the extractions read, and the four engine tables `followers-binding.mjs`
 * assembles from them for the follower roll.
 *
 * Every class, heading, stronghold and figure here is INVENTED, shaped like a
 * page without being any page's; no value is read off a book. The extractions run
 * through the real extractor on invented runs set at the extractions' own column
 * positions, so the geometry under test is the shipped one.
 */
import assert from "node:assert";
import { extractTable } from "../../scripts/importer/table-extract.mjs";
import * as services from "../../scripts/lib/services.mjs";
import { PRIORITY, getDoc, registerTable, resetTables } from "../../scripts/lib/tables.mjs";
import { TABLE_EXTRACTIONS } from "../../scripts/importer/table-extractions.mjs";
import { SIMPLE_BINDINGS } from "../../scripts/importer/tables-phases.mjs";
import {
  FOLLOWERS_DOC_ID, PRODUCES, TROOP_PAGES, applyFollowersImport, assembleCompanionLevel, assembleFollowerLoyalty,
  assembleFollowersByClass, assembleFollowersTables, assembleTroopTypeTables, linkedGroups, parseBand, parseGained,
  parseStronghold, plain, pluralForms,
} from "../../scripts/importer/followers-binding.mjs";

let pass = 0;
const check = (label, cond) => {
  assert.ok(cond, label);
  pass++;
};
const eq = (label, got, want) => {
  assert.deepStrictEqual(got, want, label);
  pass++;
};

/* ------------------------------ typography ------------------------------ */

eq("an ordinal glued to its figure is dropped", plain("5d6 × 10 0th level"), "5d6 × 10 0 level");
eq("an ordinal that is a run of its own is dropped wherever it landed", plain("st 2d6 1 level zorbs rd th"), "2d6 1 level zorbs");
eq("dashes fold to a hyphen and spacing collapses", plain("1 – 3  level"), "1 - 3 level");
eq("plural forms of a word", [...pluralForms("quillard")], ["quillard", "quillards", "quillardes"]);
check("a word ending in f takes ves", pluralForms("larkwife").has("larkwives") && pluralForms("leaf").has("leaves"));
check("a consonant and y takes ies, a vowel and y does not", pluralForms("zenny").has("zennies") && !pluralForms("tray").has("traies"));

/* ------------------------------ the Gained cell ------------------------------ */

eq(
  "a multiplied roll with its level, then a ranged companion roll",
  parseGained("5d6 × 10 0th level troops st rd 1d6 1 – 3 level quillards", "Quillard"),
  { grants: [{ kind: "troops", formula: "(5d6)*10", level: 0 }, { kind: "companions", formula: "1d6", levelDie: true }], unread: [] },
);
eq(
  "a flat add before the multiplier is bracketed with its dice",
  parseGained("1d4+1 × 10 1 level hill mercs", "Quillard").grants,
  [{ kind: "troops", formula: "(1d4+1)*10", level: 1 }],
);
eq("a single level is the grant's level and a plain roll is not bracketed", parseGained("2d6 1 level quillards", "Quillard").grants, [{ kind: "companions", formula: "2d6", level: 1 }]);
eq("a suffix that opens the cell is ignored", parseGained("st 2d6 1 level quillards", "Quillard").grants, [{ kind: "companions", formula: "2d6", level: 1 }]);
eq("a suffix between the clauses is ignored", parseGained("th 2d6 0 level apprentices st rd 1d6 1 -3 level quillards", "Quillard").grants.map((g) => g.kind), ["apprentices", "companions"]);
eq("an apprentice's printed level is read", parseGained("2d6 0th level apprentices", "Quillard").grants, [{ kind: "apprentices", formula: "2d6", level: 0 }]);
eq("a clause of an unknown noun is reported and yields no grant", parseGained("2d6 1 level zorbs", "Quillard"), { grants: [], unread: ["2d6 1 level zorbs"] });
eq("an unknown noun costs only its own clause", parseGained("2d6 1 level zorbs 1d6 2 level quillards", "Quillard").grants, [{ kind: "companions", formula: "1d6", level: 2 }]);
eq("text that is no clause is reported", parseGained("nothing printed", "Quillard"), { grants: [], unread: ["nothing printed"] });
eq("an empty cell reads nothing and reports nothing", parseGained("", "Quillard"), { grants: [], unread: [] });
for (const [label, noun] of [["Brindle Wolfer", "wolfers"], ["Larkwife", "larkwives"], ["Zenny", "zennies"], ["Bramblish", "bramblishes"], ["Quillard", "quillard"]]) {
  eq(`a companion is the class word, plural folded (${noun})`, parseGained(`1d6 1 level ${noun}`, label).grants.map((g) => g.kind), ["companions"]);
}
eq("a companion is the label's last word, an adjective before it is free", parseGained("1d6 1 level tall quillards", "Marrow Quillard").grants.map((g) => g.kind), ["companions"]);
eq("another class's word is no companion", parseGained("1d6 1 level rumblers", "Quillard").grants, []);

/* ------------------------------ the stronghold cell ------------------------------ */

eq("a stronghold's name and value", parseStronghold("Mossy Keep 9,000gp"), { stronghold: "Mossy Keep", value: 9000 });
eq("a cell with no figure is a name only", parseStronghold("Mossy Keep"), { stronghold: "Mossy Keep", value: null });
eq("no cell, nothing", parseStronghold(undefined), { stronghold: null, value: null });

/* ------------------------------ troop groups ------------------------------ */

eq("a roll range", parseBand("01-25"), { min: 1, max: 25 });
eq("a range written with an en dash", parseBand("86–100"), { min: 86, max: 100 });
eq("a top that prints as 00 is a hundred", parseBand("91-00"), { min: 91, max: 100 });
eq("a lone figure is a one-wide band", parseBand("7"), { min: 7, max: 7 });
eq("a heading is no band", parseBand("Rumblers & Quillards"), null);

const pageA = {
  row1: { label: "Quillards (North)" },
  row2: { label: "01-60", type: "Tossers (sling, club)" },
  row3: { label: "61-100", type: "Pikemen (pike)" },
  row4: { label: "Quillards (South)" },
  row5: { label: "01-100", type: "Pikemen (pike, shield)" },
  row6: { label: "Mossy Rovers &", type: "Tarn Ghouls" },
  row7: { label: "01-50", type: "Ghoul Archers (bow)" },
  row8: { label: "51-100", type: "Ghoul Reavers (axe)" },
  row9: { label: "Empty Heading" },
};
const pageB = {
  row1: { label: "Rumblers & Quillards" },
  row2: { label: "01-30", type: "Clubmen" },
  row3: { label: "31-100", type: "Spearmen" },
  row4: { label: "__missing", __missing: true },
};
const troops = assembleTroopTypeTables({ troopTypesA: pageA, troopTypesB: pageB });
eq("a group's bands are its own, ids run in print order across both pages and a heading with no bands keeps its place",
  Object.keys(troops.tables), ["troops1", "troops2", "troops3", "troops5"]);
eq("a heading split across the label and type cells is rejoined", troops.labels.troops3, "Mossy Rovers & Tarn Ghouls");
eq("a band keeps its edges and its cell", troops.tables.troops1[1], { min: 61, max: 100, type: "Pikemen (pike)" });
eq("a heading with no bands is reported", troops.unread, ["troops4: a heading with no bands"]);
eq("a band before any heading is reported", assembleTroopTypeTables({ troopTypesA: { row1: { label: "01-50", type: "Clubmen" } } }).unread, ["troopTypesA: a band before any heading"]);
eq("no page read, no table", assembleTroopTypeTables({}), { tables: {}, labels: {}, unread: [] });

/* ------------------------------ links ------------------------------ */

const labels = troops.labels;
eq("one class names three groups", linkedGroups("Quillard", labels), ["troops1", "troops2", "troops5"]);
eq("a class named in the middle of a heading links it", linkedGroups("Rumbler", labels), ["troops5"]);
eq("a multi-word label links through its last word's plural", linkedGroups("Mossy Rover", labels), ["troops3"]);
eq("a label that is part of a word links nothing", linkedGroups("Quill", labels), []);
eq("a label inside a longer word links nothing", linkedGroups("Ghoul", { troopsX: "Ghoulsmiths (north)" }), []);
eq("a label with no heading links nothing", linkedGroups("Zorb", labels), []);

/* ------------------------------ class rows ------------------------------ */

const grid = {
  quillard: { label: "Quillard", stronghold: "Mossy Keep 9,000gp", gained: "th 5d6 × 10 0 level troops st rd 1d6 1 – 3 level quillards", special: "None" },
  rumbler: { label: "Rumbler", stronghold: "Round Hut 3,000gp", gained: "2d6 1 level rumblers", special: "Followers +4 morale and loyalty See p. 1" },
  mossyRover: { label: "Mossy Rover", stronghold: "Round Hut 3,000gp", gained: "3d6 × 10 1 level hill mercs st 1d2 1 level mossy rovers", special: "Cost reduced Followers +2 morale and loyalty" },
  tinker: { label: "Tinker", stronghold: "Cart 1,000gp", gained: "2d6 0 level apprentices", special: "None" },
  lost: { label: "Lost", stronghold: "Cart 1,000gp", gained: "2d6 1 level zorbs", special: "None" },
};
const classes = assembleFollowersByClass({ classGrid: grid }, labels);
eq("one row per class in print order", classes.rows.map((r) => r.class), ["quillard", "rumbler", "mossy rover", "tinker", "lost"]);
eq("a row holds its stronghold, its grants and the groups its troops roll on", classes.rows[0], {
  class: "quillard", stronghold: "Mossy Keep", value: 9000,
  grants: [{ kind: "troops", formula: "(5d6)*10", level: 0 }, { kind: "companions", formula: "1d6", levelDie: true }],
  troopTables: ["troops1", "troops2", "troops5"],
});
eq("a class with no troop grant links no group even where a heading names it", classes.rows[1].troopTables, []);
eq("a row with troops links the groups its label names", classes.rows[2].troopTables, ["troops3"]);
eq("a row with no troop grant links none", classes.rows[3].troopTables, []);
eq("a row whose clause did not read is reported with its class", classes.unread, ["lost: 2d6 1 level zorbs"]);
eq("a row whose grants did not read still stands", classes.rows[4].grants, []);

/* ------------------------------ loyalty ------------------------------ */

eq("the classes the clause marks, whatever its figure", assembleFollowerLoyalty({ classGrid: grid }), { fanatic: { classes: ["rumbler", "mossy rover"] } });
eq("a grid with no clause marks none", assembleFollowerLoyalty({ classGrid: { a: { label: "Tinker", special: "None" } } }), { fanatic: { classes: [] } });
eq("no grid read, no table", assembleFollowerLoyalty({}), null);

/* ------------------------------ companion level ------------------------------ */

const rolled = (text) => assembleCompanionLevel({ companionProse: { levelRoll: text } });
eq("bands as printed, their suffixes set apart on their own runs", rolled("for each. on st nd rd 1-2, 4 level; on 3-5, 5 level; on 6, 7 . more words"), {
  rows: [{ min: 1, max: 2, level: 4 }, { min: 3, max: 5, level: 5 }, { min: 6, max: 6, level: 7 }],
});
eq("a band that leaves a gap ends the table", rolled("on 1-2, 4 level; on 4-6, 5 level"), { rows: [{ min: 1, max: 2, level: 4 }] });
eq("bands that do not open on 1 read nothing", rolled("on 2-3, 4 level"), null);
eq("no bands, no table", rolled("a sentence with no figures"), null);
eq("no sentence, no table", assembleCompanionLevel({}), null);

/* ------------------------------ each table on its own ------------------------------ */

const raw = { classGrid: grid, troopTypesA: pageA, troopTypesB: pageB, companionProse: { levelRoll: "on 1-3, 2 level; on 4-6, 3 level" } };
eq("every table assembles from a whole read", Object.keys(assembleFollowersTables(raw).engine).sort(), ["companionLevel", "followerLoyalty", "followersByClass", "troopTypeTables"]);
eq("the grid alone assembles the class rows and the loyalty classes, with no group links",
  Object.keys(assembleFollowersTables({ classGrid: grid }).engine).sort(), ["followerLoyalty", "followersByClass"]);
eq("the grid alone links nothing", assembleFollowersTables({ classGrid: grid }).engine.followersByClass.rows[0].troopTables, []);
eq("the troop pages alone assemble the groups", Object.keys(assembleFollowersTables({ troopTypesA: pageA }).engine), ["troopTypeTables"]);
eq("the sentence alone assembles the bands", Object.keys(assembleFollowersTables({ companionProse: raw.companionProse }).engine), ["companionLevel"]);
eq("nothing read, nothing assembled", assembleFollowersTables({}), { engine: {}, unread: [] });

/* ------------------------------ the extractions on invented runs ------------------------------ */

const extractions = TABLE_EXTRACTIONS.followers;
check("the extractions are the Revised Rulebook's, stamped by the merge", Object.values(extractions.tables).every((t) => t.book === "rr"));
check("the document's pages name the arrival and platoon page and the troop pages", /334-335; RR 336-337/.test(extractions.source.pages));
eq("every raw table the binding reads is an extraction", [...new Set(Object.values(PRODUCES[FOLLOWERS_DOC_ID]).flat())].filter((key) => !extractions.tables[key]), []);
eq("the troop pages are the extractions' own", TROOP_PAGES.every((key) => extractions.tables[key]?.shape === "gridRows"), true);

const run = (x, y, str, w = str.length * 4) => ({ x, y, str, w, h: 9 });
const gridRead = extractTable(
  [
    run(50, 210, "head"), run(145, 210, "head"), run(212, 210, "head Gained"), run(342, 210, "head"),
    run(49, 228, "Quillard"), run(145, 228, "Mossy Keep", 40), run(190, 228, "9,000gp", 28), run(212, 228, "2d6 1", 22), run(236, 228, "level quillards", 60), run(341, 228, "None"),
    run(248, 264, "th"), run(49, 270, "Rumbler"), run(145, 270, "Round Hut", 40), run(190, 270, "3,000gp", 28), run(212, 270, "5d6 × 10 0", 34), run(254, 270, "level troops", 50), run(341, 270, "None"),
    run(231, 276, "st"), run(247, 276, "rd"), run(212, 282, "1d6 1", 22), run(236, 282, "– 3", 14), run(253, 282, "level rumblers", 56),
  ],
  extractions.tables.classGrid,
);
eq("the grid extraction keys each row by its label and reads three cells", Object.keys(gridRead), ["quillard", "rumbler"]);
eq("the stronghold cell holds the name and the value from its lines", parseStronghold(gridRead.quillard.stronghold), { stronghold: "Mossy Keep", value: 9000 });
eq("the Gained cell reads through the parser", parseGained(gridRead.rumbler.gained, "Rumbler").grants, [{ kind: "troops", formula: "(5d6)*10", level: 0 }, { kind: "companions", formula: "1d6", levelDie: true }]);

const troopRead = extractTable(
  [
    run(45, 78, "Caption"), run(63, 105, "(1d100)"),
    run(49, 120, "Quillards (North)"),
    run(68, 129, "01-25"), run(114, 129, "Tossers (sling)"),
    run(66, 141, "26-100"), run(114, 141, "Pikemen (pike)"),
    run(10, 150, "n"),
  ],
  extractions.tables.troopTypesA,
);
eq("a troop page reads a heading as a row with no cell and a band as a label and a type",
  assembleTroopTypeTables({ troopTypesA: troopRead }).tables, { troops1: [{ min: 1, max: 25, type: "Tossers (sling)" }, { min: 26, max: 100, type: "Pikemen (pike)" }] });
const secondRead = extractTable(
  [run(88, 84, "header"), run(76, 108, "Rumblers"), run(95, 120, "01-100"), run(141, 120, "Clubmen"), run(72, 327, "prose below the table")],
  extractions.tables.troopTypesB,
);
eq("the second page's origin is its own and the prose under the table is fenced off", assembleTroopTypeTables({ troopTypesA: {}, troopTypesB: secondRead }).tables, { troops1: [{ min: 1, max: 100, type: "Clubmen" }] });

/* ------------------------------ wiring ------------------------------ */

check("the binding is registered under the raw document's id", SIMPLE_BINDINGS.some((b) => b.id === FOLLOWERS_DOC_ID));
eq("the four engine tables are the binding's products", Object.keys(PRODUCES[FOLLOWERS_DOC_ID]), ["followersByClass", "troopTypeTables", "companionLevel", "followerLoyalty"]);

const written = [];
services.register("ruledata-import", {
  async importDoc(doc, opts) {
    written.push({ doc, opts });
    registerTable(doc, { priority: opts.priority });
  },
});
check("no raw document, nothing assembled", (await applyFollowersImport()).assembled.length === 0);

registerTable(
  { id: FOLLOWERS_DOC_ID, cites: { classGrid: "RR p.5", troopTypesA: "RR p.6", troopTypesB: "RR p.7", companionProse: "RR p.8" }, tables: { ...raw, arrivalLevel: { level: 9 } } },
  { priority: PRIORITY.WORLD },
);
const warned = [];
const warn = console.warn;
console.warn = (...args) => warned.push(args);
const done = await applyFollowersImport();
console.warn = warn;
eq("every table is reported assembled", done.assembled.sort(), ["companionLevel", "followerLoyalty", "followersByClass", "troopTypeTables"]);
eq("what the grammar did not fit is warned once, with its place", [warned.length, warned[0][1]], [1, ["troops4: a heading with no bands", "lost: 2d6 1 level zorbs"]]);
eq("one document is written, at the world layer", [written.length, written[0].doc.id, written[0].opts.priority], [1, FOLLOWERS_DOC_ID, PRIORITY.WORLD]);
check("the raw tables stay beside the engine ones", written[0].doc.tables.arrivalLevel.level === 9 && !!written[0].doc.tables.classGrid && !!written[0].doc.tables.followersByClass);
eq("a table cites the pages of the raw tables it was read from", [written[0].doc.cites.followersByClass, written[0].doc.cites.troopTypeTables, written[0].doc.cites.companionLevel, written[0].doc.cites.followerLoyalty], ["RR p.5-7", "RR p.6-7", "RR p.8", "RR p.5"]);
eq("the registry holds the assembled table", getDoc(FOLLOWERS_DOC_ID).tables.troopTypeTables.labels.troops1, "Quillards (North)");

services.resetServices();
resetTables();

console.log(`test-followers-binding: ${pass} checks passed`);
