/**
 * The followers import: the raw class grid, troop pages and companion sentence
 * the extractions read with the spans their map states, the transform that
 * proves and reads each cell (`transforms/follower-cells.mjs`), and the four
 * engine tables `followers-binding.mjs` assembles from them for the follower roll.
 *
 * Every class, heading, stronghold, figure and span here is INVENTED, shaped
 * like a page without being any page's; no value is read off a book. The
 * extractions run through the real extractor on invented runs set at the
 * extractions' own column positions, so the geometry under test is the shipped
 * one, with invented spans in place of the shipped ones.
 */
import assert from "node:assert";
import { extractTable } from "../../scripts/importer/table-extract.mjs";
import * as services from "../../scripts/lib/services.mjs";
import { PRIORITY, getDoc, registerTable, resetTables } from "../../scripts/lib/tables.mjs";
import { TABLE_EXTRACTIONS } from "../../scripts/importer/table-extractions.mjs";
import { SIMPLE_BINDINGS } from "../../scripts/importer/tables-phases.mjs";
import {
  FOLLOWERS_DOC_ID, PRODUCES, TROOP_PAGES, applyFollowersImport, assembleCompanionLevel, assembleFollowerLoyalty,
  assembleFollowersByClass, assembleFollowersTables, assembleTroopTypeTables,
} from "../../scripts/importer/followers-binding.mjs";
import {
  bandProblems, companionProblems, grantsProblems, headingProblems, loyaltyProblems, readBand, readCompanionBands,
  readGained, readHeading, readLoyaltyMark, readStronghold, sealProblems, strongholdProblems,
} from "../../scripts/importer/transforms/follower-cells.mjs";

let pass = 0;
const check = (label, cond) => {
  assert.ok(cond, label);
  pass++;
};
const eq = (label, got, want) => {
  assert.deepStrictEqual(got, want, label);
  pass++;
};

/* ------------------------------ the Gained cell ------------------------------ */

const GAINED = "th 5d6 × 10 0 level troops st rd 1d6 1 – 3 level quillards";
const gained = {
  read: [{ dice: [1, 2], times: [2, 3], level: [3, 4], noun: [5, 6] }, { dice: [8, 9], level: [9, 11], noun: [12, 13], sameAs: "label" }],
  cover: [[0, 1], [4, 5], [6, 8], [11, 12]],
};
eq("a multiplied roll with its level, then a ranged companion roll", readGained(GAINED, gained), [{ kind: "troops", formula: "(5d6)*10", level: 0 }, { kind: "companions", formula: "1d6", levelDie: true }]);
eq("a flat add before the multiplier is bracketed with its dice", readGained("1d4+1 × 10 1 level hill mercs", { read: [{ dice: [0, 1], times: [1, 2], level: [2, 3], noun: [5, 6] }], cover: [[3, 5]] }), [{ kind: "troops", formula: "(1d4+1)*10", level: 1 }]);
eq("an apprentice's printed level is read", readGained("2d6 0th level apprentices", { read: [{ dice: [0, 1], level: [1, 2], noun: [4, 5] }], cover: [[2, 4]] }), [{ kind: "apprentices", formula: "2d6", level: 0 }]);
eq("a cell with no clause reads no grant", readGained("None", { read: [], cover: [[0, 1]] }), []);
const refused = (label, text, entry, check_ = grantsProblems) => check(label, check_(text, entry).length > 0);
refused("a token the spans do not state is a problem", `x ${GAINED}`, gained);
refused("a token in two spans is a problem", GAINED, { ...gained, cover: [[0, 2], ...gained.cover.slice(1)] });
refused("a noun that names no grant needs the row's own class stated", "2d6 1 level zorbs", { read: [{ dice: [0, 1], level: [1, 2], noun: [3, 4] }], cover: [[2, 3]] });
refused("a stated own-class noun may not be a grant noun", "2d6 1 level troops", { read: [{ dice: [0, 1], level: [1, 2], noun: [3, 4], sameAs: "label" }], cover: [[2, 3]] });
refused("a figure is no noun", "2d6 1 level 5", { read: [{ dice: [0, 1], level: [1, 2], noun: [3, 4], sameAs: "label" }], cover: [[2, 3]] });
refused("a dice span that holds a word is a problem", "troops 1 level quillards", { read: [{ dice: [0, 1], level: [1, 2], noun: [3, 4], sameAs: "label" }], cover: [[2, 3]] });
refused("clauses out of print order are a problem", "2d6 1 level quillards", { read: [{ dice: [1, 2], level: [0, 1], noun: [3, 4], sameAs: "label" }], cover: [[2, 3]] });
check("no entry is a problem and no grant", readGained(GAINED, undefined) === null && grantsProblems(GAINED, null).length === 1);

/* ------------------------------ the stronghold, loyalty and band cells ------------------------------ */

const keep = { name: [0, 2], value: [2, 3], cover: [[3, 4]] };
eq("a stronghold's name and value", readStronghold("Mossy Keep 9,000gp", keep), { stronghold: "Mossy Keep", value: 9000 });
check("a stronghold whose value is no figure does not read", readStronghold("Mossy Keep Nine gp", keep) === null && strongholdProblems("Mossy Keep Nine gp", keep).length > 0);
check("a stronghold with a figure in its name does not read", readStronghold("Mossy 5 9,000gp", keep) === null);
check("a stronghold cell with no entry does not read", readStronghold("Mossy Keep 9,000gp", undefined) === null);
const marks = { loyalty: [0, 5], cover: [[5, 8]] };
eq("a loyalty clause is its words and one figure", readLoyaltyMark("Followers +4 morale and loyalty See p. 1", marks), true);
eq("a cell stating no clause is not marked", readLoyaltyMark("None", { cover: [[0, 1]] }), false);
check("a loyalty span with a stray word does not read", readLoyaltyMark("Followers +4 morale or loyalty See p. 1", marks) === null);
check("a loyalty span with two figures does not read", loyaltyProblems("Followers 4 5 morale and loyalty See p. 1", { loyalty: [0, 6], cover: [[6, 9]] }).length > 0);
eq("a roll range", readBand("01-25", { min: [0, 1], max: [1, 2] }), { min: 1, max: 25 });
eq("a top that prints as 00 is a hundred", readBand("91-00", { min: [0, 1], max: [1, 2] }), { min: 91, max: 100 });
eq("a lone figure is a one-wide band", readBand("7", { min: [0, 1] }), { min: 7, max: 7 });
check("a heading is no band", readBand("Rumblers", { min: [0, 1] }) === null && bandProblems("01-25", { min: [0, 1] }).length > 0);
eq("a heading names its class rows", readHeading("Mossy Rovers Tarn Ghouls", { group: 3, names: [{ at: [0, 2], row: 3 }], cover: [[2, 4]] }), { group: 3, rows: [3] });
check("a heading name over a figure does not read", headingProblems("Rovers 5", { group: 1, names: [{ at: [0, 2], row: 1 }], cover: [] }).length > 0);
const window = "on 1-2, 4 level; on 3-5, 5 level; on 6, 7 more";
const bands = { bands: [{ min: [1, 2], max: [2, 3], level: [3, 4] }, { min: [6, 7], max: [7, 8], level: [8, 9] }, { min: [11, 12], level: [12, 13] }], cover: [[0, 1], [4, 6], [9, 11], [13, 14]] };
eq("bands as stated", readCompanionBands(window, bands), [{ min: 1, max: 2, level: 4 }, { min: 3, max: 5, level: 5 }, { min: 6, max: 6, level: 7 }]);
check("bands that leave a gap do not read", companionProblems("on 1-2, 4 level; on 4-6, 5 level", { bands: [{ min: [1, 2], max: [2, 3], level: [3, 4] }, { min: [6, 7], max: [7, 8], level: [8, 9] }], cover: [[0, 1], [4, 6], [9, 10]] }).length > 0);
check("a window that gained a token does not read", readCompanionBands(`x ${window}`, bands) === null);
check("rows that do not hold their places do not seal", sealProblems([{ spans: { row: 1, of: 2 } }]).length > 0 && sealProblems([{ spans: { row: 1, of: 1 } }]).length === 0 && sealProblems([{}]).length > 0 && sealProblems([]).length > 0);
check("a row whose label gained a token does not seal", sealProblems([{ label: "Two Words", spans: { row: 1, of: 1, label: 1 } }], { label: true }).length > 0);

/* ------------------------------ troop groups ------------------------------ */

const rowOf = (n, of, rest) => ({ row: n, of, ...rest });
const heading = (group, names, cover) => ({ heading: { group, names, cover } });
const band = (two = true) => ({ band: two ? { min: [0, 1], max: [1, 2] } : { min: [0, 1] } });
const pageA = [
  [{ label: "Quillards (North)" }, heading(1, [{ at: [0, 1], row: 1 }], [[1, 2]])],
  [{ label: "01-60", type: "Tossers (sling, club)" }, band()],
  [{ label: "61-100", type: "Pikemen (pike)" }, band()],
  [{ label: "Quillards (South)" }, heading(2, [{ at: [0, 1], row: 1 }], [[1, 2]])],
  [{ label: "01-100", type: "Pikemen (pike, shield)" }, band()],
  [{ label: "Mossy Rovers &", type: "Tarn Ghouls" }, heading(3, [{ at: [0, 2], row: 3 }], [[2, 4]])],
  [{ label: "01-50", type: "Ghoul Archers (bow)" }, band()],
  [{ label: "51-100", type: "Ghoul Reavers (axe)" }, band()],
  [{ label: "Empty Heading" }, heading(4, [], [[0, 2]])],
];
const pageB = [
  [{ label: "Rumblers & Quillards" }, heading(5, [{ at: [0, 1], row: 2 }, { at: [1, 2], row: 1 }], [])],
  [{ label: "01-30", type: "Clubmen" }, band()],
  [{ label: "31-100", type: "Spearmen" }, band()],
];
const page = (rows) => Object.fromEntries([...rows.map(([cells, spans], i) => [`row${i + 1}`, { ...cells, spans: rowOf(i + 1, rows.length, spans) }]), ["row99", { __missing: true }]]);
const troops = assembleTroopTypeTables({ troopTypesA: page(pageA), troopTypesB: page(pageB) });
eq("a group's bands are its own, ids are the ones stated and a heading with no bands is left out", Object.keys(troops.tables), ["troops1", "troops2", "troops3", "troops5"]);
eq("a heading split across the label and type cells is rejoined", troops.labels.troops3, "Mossy Rovers & Tarn Ghouls");
eq("a band keeps its edges and its cell", troops.tables.troops1[1], { min: 61, max: 100, type: "Pikemen (pike)" });
eq("a heading names the class rows it stands for", troops.links, { troops1: [1], troops2: [1], troops3: [3], troops5: [2, 1] });
eq("a heading with no bands is blank by place", troops.blank, ["troopTypesA troops4: left out"]);
const garbled = page(pageA);
garbled.row3.label = "x";
eq("a band that does not read leaves its group out and no other", Object.keys(assembleTroopTypeTables({ troopTypesA: garbled }).tables), ["troops2", "troops3"]);
const dropped = page(pageA);
delete dropped.row2;
eq("a page that lost a row is left out whole", assembleTroopTypeTables({ troopTypesA: dropped, troopTypesB: page(pageB) }), {
  tables: { troops5: troops.tables.troops5 }, labels: { troops5: "Rumblers & Quillards" }, links: { troops5: [2, 1] }, blank: ["troopTypesA: rows do not hold their stated places"],
});
eq("a band before any heading is blank by place", assembleTroopTypeTables({ troopTypesA: page([[{ label: "01-50", type: "Clubmen" }, band()]]) }).blank, ["troopTypesA row 1: a band before any heading"]);
eq("no page read, no table", assembleTroopTypeTables({}), { tables: {}, labels: {}, links: {}, blank: [] });

/* ------------------------------ class rows ------------------------------ */

const classRow = (n, label, stronghold, gainedText, special, spans) => ({ label, stronghold, gained: gainedText, special, spans: { row: n, of: 5, label: label.split(" ").length, ...spans } });
const SP = {
  keep: { name: [0, 2], value: [2, 3], cover: [[3, 4]] },
  cart: { name: [0, 1], value: [1, 2], cover: [[2, 3]] },
  none: { cover: [[0, 1]] },
};
const grid = {
  quillard: classRow(1, "Quillard", "Mossy Keep 9,000gp", GAINED, "None", { stronghold: SP.keep, gained, special: SP.none }),
  rumbler: classRow(2, "Rumbler", "Round Hut 3,000gp", "2d6 1 level rumblers", "Followers +4 morale and loyalty See p. 1", {
    stronghold: SP.keep, gained: { read: [{ dice: [0, 1], level: [1, 2], noun: [3, 4], sameAs: "label" }], cover: [[2, 3]] }, special: marks,
  }),
  mossyRover: classRow(3, "Mossy Rover", "Round Hut 3,000gp", "3d6 × 10 1 level hill mercs st 1d2 1 level mossy rovers", "Cost reduced Followers +2 morale and loyalty", {
    stronghold: SP.keep,
    gained: { read: [{ dice: [0, 1], times: [1, 2], level: [2, 3], noun: [5, 6] }, { dice: [7, 8], level: [8, 9], noun: [11, 12], sameAs: "label" }], cover: [[3, 5], [6, 7], [9, 11]] },
    special: { loyalty: [2, 7], cover: [[0, 2]] },
  }),
  tinker: classRow(4, "Tinker", "Cart 1,000gp", "2d6 0 level apprentices", "None", { stronghold: SP.cart, gained: { read: [{ dice: [0, 1], level: [1, 2], noun: [3, 4] }], cover: [[2, 3]] }, special: SP.none }),
  lost: classRow(5, "Lost", "Cart 1,000gp", "2d6 1 level zorbs", "None", { stronghold: SP.cart, gained: { read: [{ dice: [0, 1], level: [1, 2], noun: [3, 4] }], cover: [[2, 3]] }, special: SP.none }),
};
const classes = assembleFollowersByClass({ classGrid: grid }, troops.links);
eq("one row per class in print order", classes.rows.map((r) => r.class), ["quillard", "rumbler", "mossy rover", "tinker", "lost"]);
eq("a row holds its stronghold, its grants and the groups its troops roll on", classes.rows[0], {
  class: "quillard", stronghold: "Mossy Keep", value: 9000,
  grants: [{ kind: "troops", formula: "(5d6)*10", level: 0 }, { kind: "companions", formula: "1d6", levelDie: true }],
  troopTables: ["troops1", "troops2", "troops5"],
});
eq("a class with no troop grant links no group even where a heading names it", classes.rows[1].troopTables, []);
eq("a row with troops links the groups naming its ordinal", classes.rows[2].troopTables, ["troops3"]);
eq("a row with no troop grant links none", classes.rows[3].troopTables, []);
eq("a row whose clause did not read is blank by place and still stands", [classes.blank, classes.rows[4].grants, classes.rows[4].troopTables], [["class5 gained"], [], []]);
const noValue = assembleFollowersByClass({ classGrid: { ...grid, tinker: { ...grid.tinker, stronghold: "Cart" } } });
eq("a stronghold cell that does not read costs its name and value", [noValue.rows[3].stronghold, noValue.rows[3].value, noValue.blank.length], [null, null, 2]);
eq("a grid that lost a row reads no row", assembleFollowersByClass({ classGrid: { a: grid.quillard, b: grid.tinker } }), { rows: [], blank: ["classGrid: rows do not hold their stated places"] });
eq("a grid with no spans reads no row", assembleFollowersByClass({ classGrid: { a: { label: "Tinker", stronghold: "Cart 1,000gp", gained: "", special: "None" } } }).rows, []);

/* ------------------------------ loyalty and companion level ------------------------------ */

eq("the classes the clause marks", assembleFollowerLoyalty({ classGrid: grid }), { fanatic: { classes: ["rumbler", "mossy rover"] } });
const spare = (row, n) => ({ ...row, spans: { ...row.spans, row: n, of: 2 } });
eq("a grid with no clause marks none", assembleFollowerLoyalty({ classGrid: { tinker: spare(grid.tinker, 1), lost: spare(grid.lost, 2) } }), { fanatic: { classes: [] } });
eq("one special cell that does not read blanks the list", assembleFollowerLoyalty({ classGrid: { ...grid, tinker: { ...grid.tinker, special: "None More" } } }), null);
eq("no grid read, no table", assembleFollowerLoyalty({}), null);
const rolled = (text, spans = bands) => assembleCompanionLevel({ companionProse: { levelRoll: text, spans } });
eq("the bands the window states", rolled(window), { rows: [{ min: 1, max: 2, level: 4 }, { min: 3, max: 5, level: 5 }, { min: 6, max: 6, level: 7 }] });
eq("a window with no spans reads nothing", rolled(window, null), null);
eq("no sentence, no table", assembleCompanionLevel({}), null);

/* ------------------------------ each table on its own ------------------------------ */

const raw = { classGrid: grid, troopTypesA: page(pageA), troopTypesB: page(pageB), companionProse: { levelRoll: window, spans: bands } };
eq("every table assembles from a whole read", Object.keys(assembleFollowersTables(raw).engine).sort(), ["companionLevel", "followerLoyalty", "followersByClass", "troopTypeTables"]);
eq("the grid alone assembles the class rows and the loyalty classes, with no group links",
  Object.keys(assembleFollowersTables({ classGrid: grid }).engine).sort(), ["followerLoyalty", "followersByClass"]);
eq("the grid alone links nothing", assembleFollowersTables({ classGrid: grid }).engine.followersByClass.rows[0].troopTables, []);
eq("the troop pages alone assemble the groups", Object.keys(assembleFollowersTables({ troopTypesA: raw.troopTypesA }).engine), ["troopTypeTables"]);
eq("the sentence alone assembles the bands", Object.keys(assembleFollowersTables({ companionProse: raw.companionProse }).engine), ["companionLevel"]);
eq("nothing read, nothing assembled", assembleFollowersTables({}), { engine: {}, blank: [] });
const stored = JSON.parse(JSON.stringify({ classGrid: grid, companionProse: { levelRoll: window } }));
for (const row of Object.values(stored.classGrid)) delete row.spans;
eq("a read stored with no spans is blank by place and never throws", assembleFollowersTables(stored), { engine: {}, blank: ["classGrid: rows do not hold their stated places", "companionLevel"] });

/* ------------------------------ the extractions on invented runs ------------------------------ */

const extractions = TABLE_EXTRACTIONS.followers;
check("the extractions are the Revised Rulebook's, stamped by the merge", Object.values(extractions.tables).every((t) => t.book === "rr"));
check("the document's pages name the arrival and platoon page and the troop pages", /334-335; RR 336-337/.test(extractions.source.pages));
eq("every raw table the binding reads is an extraction", [...new Set(Object.values(PRODUCES[FOLLOWERS_DOC_ID]).flat())].filter((key) => !extractions.tables[key]), []);
eq("the troop pages are the extractions' own", TROOP_PAGES.every((key) => extractions.tables[key]?.shape === "gridRows"), true);
for (const id of ["classGrid", ...TROOP_PAGES]) {
  const stated = extractions.tables[id].rows.filter((spec) => spec.set?.spans);
  check(`${id}: the shipped specs state rows 1 to ${stated.length} of ${stated.length}`, stated.length > 0 && stated.every((spec, i) => spec.set.spans.row === i + 1 && spec.set.spans.of === stated.length));
}
check("the companion window states its bands", extractions.tables.companionProse.emit.merge.spans.bands.length > 0);
const withSpans = (table, list) => ({ ...table, rows: table.rows.map((spec, i) => ({ ...spec, set: { spans: list[i] } })) });

const run = (x, y, str, w = str.length * 4) => ({ x, y, str, w, h: 9 });
const gridRead = extractTable(
  [
    run(50, 210, "head"), run(145, 210, "head"), run(212, 210, "head Gained"), run(342, 210, "head"),
    run(49, 228, "Quillard"), run(145, 228, "Mossy Keep", 40), run(190, 228, "9,000gp", 28), run(212, 228, "2d6 1", 22), run(236, 228, "level quillards", 60), run(341, 228, "None"),
    run(248, 264, "th"), run(49, 270, "Rumbler"), run(145, 270, "Round Hut", 40), run(190, 270, "3,000gp", 28), run(212, 270, "5d6 × 10 0", 34), run(254, 270, "level troops", 50), run(341, 270, "None"),
    run(231, 276, "st"), run(247, 276, "rd"), run(212, 282, "1d6 1", 22), run(236, 282, "– 3", 14), run(253, 282, "level rumblers", 56),
  ],
  withSpans(extractions.tables.classGrid, [
    { ...grid.quillard.spans, of: 2, gained: { read: [{ dice: [0, 1], level: [1, 2], noun: [3, 4], sameAs: "label" }], cover: [[2, 3]] } },
    { ...grid.quillard.spans, row: 2, of: 2, label: 1 },
  ]),
);
eq("the grid extraction keys each row by its label and carries each row's stated spans", [Object.keys(gridRead), gridRead.rumbler.spans.row, gridRead.quillard.spans.of], [["quillard", "rumbler"], 2, 2]);
eq("the stronghold and Gained cells read through their spans", [readStronghold(gridRead.quillard.stronghold, gridRead.quillard.spans.stronghold), readGained(gridRead.rumbler.gained, gridRead.rumbler.spans.gained)],
  [{ stronghold: "Mossy Keep", value: 9000 }, [{ kind: "troops", formula: "(5d6)*10", level: 0 }, { kind: "companions", formula: "1d6", levelDie: true }]]);

const troopRead = extractTable(
  [
    run(45, 78, "Caption"), run(63, 105, "(1d100)"),
    run(49, 120, "Quillards (North)"),
    run(68, 129, "01-25"), run(114, 129, "Tossers (sling)"),
    run(66, 141, "26-100"), run(114, 141, "Pikemen (pike)"),
    run(10, 150, "n"),
  ],
  withSpans(extractions.tables.troopTypesA, [rowOf(1, 3, heading(1, [{ at: [0, 1], row: 1 }], [[1, 2]])), rowOf(2, 3, band()), rowOf(3, 3, band())]),
);
eq("a troop page reads a heading as a row with no cell and a band as a label and a type",
  assembleTroopTypeTables({ troopTypesA: troopRead }).tables, { troops1: [{ min: 1, max: 25, type: "Tossers (sling)" }, { min: 26, max: 100, type: "Pikemen (pike)" }] });
const secondRead = extractTable(
  [run(88, 84, "header"), run(76, 108, "Rumblers"), run(95, 120, "01-100"), run(141, 120, "Clubmen"), run(72, 327, "prose below the table")],
  withSpans(extractions.tables.troopTypesB, [rowOf(1, 2, heading(7, [{ at: [0, 1], row: 2 }], [])), rowOf(2, 2, band())]),
);
eq("the second page's origin is its own and the prose under the table is fenced off", assembleTroopTypeTables({ troopTypesA: {}, troopTypesB: secondRead }).tables, { troops7: [{ min: 1, max: 100, type: "Clubmen" }] });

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
const seen = { warn: [], error: [], debug: [], notice: [] };
const saved = { warn: console.warn, error: console.error, debug: console.debug, ui: globalThis.ui };
console.warn = (...args) => seen.warn.push(args);
console.error = (...args) => seen.error.push(args);
console.debug = (...args) => seen.debug.push(args);
globalThis.ui = { notifications: { warn: (message, options) => seen.notice.push([message, options]) } };
const done = await applyFollowersImport();
Object.assign(console, { warn: saved.warn, error: saved.error, debug: saved.debug });
globalThis.ui = saved.ui;
eq("every table is reported assembled", done.assembled.sort(), ["companionLevel", "followerLoyalty", "followersByClass", "troopTypeTables"]);
eq("what did not read is one debug line naming places and one notice kept off the console, and nothing is warned or errored",
  [seen.warn.length, seen.error.length, seen.debug.length, seen.debug[0][1], seen.notice.length, seen.notice[0][1], /2 read/.test(seen.notice[0][0])],
  [0, 0, 1, ["troopTypesA troops4: left out", "class5 gained"], 1, { console: false }, true]);
eq("one document is written, at the world layer", [written.length, written[0].doc.id, written[0].opts.priority], [1, FOLLOWERS_DOC_ID, PRIORITY.WORLD]);
check("the raw tables stay beside the engine ones", written[0].doc.tables.arrivalLevel.level === 9 && !!written[0].doc.tables.classGrid && !!written[0].doc.tables.followersByClass);
eq("a table cites the pages of the raw tables it was read from", [written[0].doc.cites.followersByClass, written[0].doc.cites.troopTypeTables, written[0].doc.cites.companionLevel, written[0].doc.cites.followerLoyalty], ["RR p.5-7", "RR p.6-7", "RR p.8", "RR p.5"]);
eq("the registry holds the assembled table", getDoc(FOLLOWERS_DOC_ID).tables.troopTypeTables.labels.troops1, "Quillards (North)");

services.resetServices();
resetTables();

console.log(`test-followers-binding: ${pass} checks passed`);
