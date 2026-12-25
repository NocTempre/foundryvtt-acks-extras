/**
 * The conditions binding: raw prose windows → the signed figures
 * `lib/conditions.mjs` reads.
 *
 * Every sentence and every figure below is INVENTED — nothing here is the
 * book's wording or the book's numbers (RR 294-303, 507-515). What this pins is the
 * reading: a mark before a number decides its sign, a number with no mark takes
 * its direction from the window's own wording and is dropped when the window
 * gives none, shares become fractions strictly inside (0, 1), the one printed
 * heading serves both conditions it names, an unread window leaves its slot
 * absent rather than zero, and the assembler can emit nothing outside the
 * contract `CONDITION_SLOTS` declares.
 */
import {
  assembleConditionTables, parseFigure, parseFactor, parseDie, parseEdge, rawKey, CONDITIONS_DOC_ID,
  SHARED_HEADING, FACTOR_SLOTS, DIE_SLOTS, EDGE_SLOTS,
} from "../../scripts/importer/conditions-binding.mjs";
import { PRODUCES, assembleConditions } from "../../scripts/importer/transforms/missed-days.mjs";
import { CONDITION_SLOTS, CONDITIONS_DOC, CONDITIONS_TABLE } from "../../scripts/lib/conditions.mjs";
import { TABLE_EXTRACTIONS } from "../../scripts/importer/table-extractions.mjs";
import { holds as check, passed as pass, same as eq } from "../suite.mjs";

const near = (label, got, want) => check(label, typeof got === "number" && Math.abs(got - want) < 1e-9);

/** The assembled rows for one raw table of invented windows. */
const rows = (windows) => assembleConditionTables({ invented: windows }).modifiers ?? {};

/* --------------------------------- signs ---------------------------------- */

eq("a plus mark is a bonus", parseFigure("+9 bonus to the throw"), 9);
eq("a minus mark is a penalty", parseFigure("-7 penalty to the throw"), -7);
eq("a typographic minus is a minus", parseFigure("−6 penalty to the throw"), -6);
eq("an en dash before the figure is a minus", parseFigure("–5 penalty to the throw"), -5);
eq("a mark decides the sign over the wording", parseFigure("-4 bonus, strangely"), -4);
eq("an unmarked figure under a reduction is negative", parseFigure("reduced by 5."), -5);
eq("an unmarked figure under a penalty is negative", parseFigure("a penalty of 8 applies"), -8);
eq("an unmarked figure under a bonus is positive", parseFigure("a bonus of 6 applies"), 6);
eq("an unmarked figure under no wording is unread", parseFigure("the figure is 3 here"), null);
eq("the first figure in the window is the one read", parseFigure("+2 bonus, or a +9 bonus when it flanks"), 2);
eq("no figure is unread", parseFigure("a penalty applies"), null);
eq("an empty or missing window is unread", [parseFigure(""), parseFigure(null), parseFigure(undefined)], [null, null, null]);
eq("a fraction is not read as a figure", parseFigure("1/4 of the usual bonus"), null);

/* -------------------------------- fractions -------------------------------- */

near("a written fraction is its quotient", parseFactor("1/4 the usual rate"), 0.25);
near("a spaced fraction is its quotient", parseFactor("2 / 5 its rate"), 0.4);
near("half is a half", parseFactor("half the usual rate"), 0.5);
near("one-half is a half", parseFactor("one-half the usual rate"), 0.5);
near("one third is a third", parseFactor("one third the usual rate"), 1 / 3);
near("two-thirds is two thirds", parseFactor("two-thirds of the usual rate"), 2 / 3);
eq("halves is not half", parseFactor("it halves its rate"), null);
eq("a share of one or more is refused", [parseFactor("3/2 the rate"), parseFactor("2/2 the rate")], [null, null]);
eq("a share of nothing is refused", parseFactor("0/5 the rate"), null);
eq("no share is unread", [parseFactor("the usual rate"), parseFactor(""), parseFactor(null)], [null, null, null]);

/* ------------------------- a die and a band's top ------------------------- */

eq("the number after the d of a stated die is its size", parseDie("roll 1d9 for it"), 9);
eq("a die is read from a window that carries more", parseDie("roll 1d9; a 3-5 means it fails"), 9);
eq("a die with no count and a spaced one are read", [parseDie("a d7 is rolled"), parseDie("roll 1 d5")], [7, 5]);
eq("more than one die is no single die", [parseDie("roll 2d9"), parseDie("roll 3d4 now")], [null, null]);
eq("a die of one side or none is refused", [parseDie("roll 1d1"), parseDie("roll 1d0")], [null, null]);
eq("a figure with no die is unread", [parseDie("it fails on a 3"), parseDie(""), parseDie(null), parseDie(undefined)], [null, null, null, null]);
eq("a mark before a die is not a sign", parseDie("-1d8"), 8);

eq("a range's top is the band's edge", parseEdge("on a 2-4, it fails"), 4);
eq("every dash of a range reads", [parseEdge("a 1−3 result"), parseEdge("a 1–5 result"), parseEdge("a 2 — 6 result")], [3, 5, 6]);
eq("a lone number is the edge", parseEdge("on a 3, it fails"), 3);
eq("a stated die is no part of the band", [parseEdge("d9 thrown; a 2-4 band"), parseEdge("1d9 thrown, a 3 only")], [4, 3]);
eq("a range written downward is refused", parseEdge("a 5-2 result"), null);
eq("no number is unread", [parseEdge("it fails"), parseEdge(""), parseEdge(null), parseEdge(undefined)], [null, null, null, null]);

const failing = rows({
  [rawKey("disfavored", "failDie")]: "roll 1d9 for it",
  [rawKey("disfavored", "failEdge")]: "d9 thrown; a 2-4 means it fails",
  [rawKey("forgetful", "failDie")]: "roll 2d9 for it",
  [rawKey("forgetful", "failEdge")]: "d11 thrown; a 1-5 means it fails",
});
eq("a disfavored caster's die and band assemble apart from the signed figures", failing.disfavored, { failDie: 9, failEdge: 4 });
eq("a window whose die is not one die leaves that slot absent, not zero", failing.forgetful, { failEdge: 5 });
eq("the two slot sets are disjoint from the factors", [...DIE_SLOTS, ...EDGE_SLOTS].filter((s) => FACTOR_SLOTS.has(s)), []);

eq(
  "the days that may be missed join the row their condition has",
  assembleConditions({ forgetfulProse: { [rawKey("forgetful", "failDie")]: "roll 1d9 for it" }, studyMissedProse: { [rawKey("forgetful", "missedDays")]: 2, [rawKey("forgetful", "missedWithin")]: 9 } }).modifiers?.forgetful,
  { failDie: 9, missedDays: 2, missedWithin: 9 },
);

/* ------------------------------- assembly -------------------------------- */

const some = Object.keys(CONDITION_SLOTS)[0];
const [firstSlot] = CONDITION_SLOTS[some];

eq("nothing raw assembles nothing", assembleConditionTables({}), {});
eq("an absent argument assembles nothing", assembleConditionTables(), {});
eq("non-table raw entries are ignored", assembleConditionTables({ a: null, b: 5, c: "text" }), {});

const one = rows({ [rawKey(some, firstSlot)]: FACTOR_SLOTS.has(firstSlot) ? "1/7 of it" : "+3 bonus" });
eq("one window assembles one condition and one slot", Object.keys(one), [some]);
eq("and only that slot", Object.keys(one[some]), [firstSlot]);

// Every slot of the contract, each fed an invented window of the kind it reads.
const everything = {};
for (const [condition, slots] of Object.entries(CONDITION_SLOTS)) {
  if (SHARED_HEADING[condition]) continue;
  for (const slot of slots) everything[rawKey(condition, slot)] = FACTOR_SLOTS.has(slot) ? "1/6 its rate" : DIE_SLOTS.has(slot) ? "roll 1d9 for it" : EDGE_SLOTS.has(slot) ? "on a 2-4 it fails" : "-3 penalty";
}
const full = rows(everything);
eq("every condition the contract names assembles", Object.keys(full).sort(), Object.keys(CONDITION_SLOTS).sort());
for (const [condition, slots] of Object.entries(CONDITION_SLOTS)) {
  eq(`${condition}: exactly the contract's slots`, Object.keys(full[condition]).sort(), [...slots].sort());
}
for (const [condition, row] of Object.entries(full)) {
  for (const [slot, figure] of Object.entries(row)) {
    check(`${condition}.${slot}: a finite number`, Number.isFinite(figure));
    if (FACTOR_SLOTS.has(slot)) check(`${condition}.${slot}: a share inside (0, 1)`, figure > 0 && figure < 1);
    if (DIE_SLOTS.has(slot) || EDGE_SLOTS.has(slot)) check(`${condition}.${slot}: a whole number of at least one`, Number.isInteger(figure) && figure >= 1);
  }
}

// Nothing is emitted that the contract does not declare, even when the raw
// reads carry keys of their own.
// The windows whose figure core's condition effect applies are no longer read: a raw read still carrying one
// emits nothing for it.
const retiredWindow = "+13 bonus";
const retired = Object.fromEntries([
  ["berserk", "ac"], ["blinded", "attack"], ["charging", "attack"], ["disordered", "ac"],
  ["infuriated", "ac"], ["infuriated", "attack"], ["prone", "attack"],
].map(([condition, slot]) => [rawKey(condition, slot), retiredWindow]));
const stray = rows({ ...everything, ...retired, strayAll: "+4 bonus", [rawKey(some, "notASlot")]: "+4 bonus", beholdingAll: "+4 bonus" });
eq("a key outside the contract emits nothing", Object.keys(stray).sort(), Object.keys(CONDITION_SLOTS).sort());
for (const [condition, row] of Object.entries(stray)) {
  for (const slot of Object.keys(row)) check(`${condition}.${slot} is in CONDITION_SLOTS`, CONDITION_SLOTS[condition]?.includes(slot));
}

/* ------------------------- the shared heading ------------------------- */

const [shared, source] = Object.entries(SHARED_HEADING)[0];
const both = rows({ [rawKey(source, "all")]: "+5 bonus to the roll" });
eq("the shared row is emitted under both keys", [both[source], both[shared]], [{ all: 5 }, { all: 5 }]);
check("the two rows are separate objects", both[source] !== both[shared]);
eq("the borrower's own windows are never read", rows({ [rawKey(shared, "all")]: "+5 bonus" })[shared], undefined);

/* -------------------------- absent is not zero -------------------------- */

const partial = rows({
  [rawKey("blinded", "surprise")]: "-2 penalty",
  [rawKey("blinded", "proficiency")]: "the figure is simply 9 here",
  [rawKey("blinded", "speedFactor")]: "no share is printed",
});
eq("a window that yields nothing leaves its slot absent", partial.blinded, { surprise: -2 });
check("an absent slot is not a zero", !("proficiency" in partial.blinded) && !("speedFactor" in partial.blinded));
eq("a condition with no readable window is omitted", rows({ [rawKey("hungry", "all")]: "nothing numeric" }).hungry, undefined);
eq("only unreadable windows assemble nothing at all", assembleConditionTables({ t: { [rawKey("hungry", "all")]: "nothing numeric" } }), {});
eq("a non-string window is skipped", rows({ [rawKey("hungry", "all")]: 4 }).hungry, undefined);

/* ----------- AC and the attacker's side keep the figure's sign ----------- */

const signs = rows({
  [rawKey("faltering", "all")]: "reduced by 6.",
  [rawKey("berserk", "attack")]: "-17 penalty on the thrown throw",
  [rawKey("vulnerable", "against")]: "gain a +8 bonus",
  [rawKey("hidden", "against")]: "-5 penalty",
  [rawKey("restrained", "perCause")]: "-3 penalty for each",
  [rawKey("defending", "melee")]: ", whoever it shelters gains a +6 ac against",
  [rawKey("cover-waist-high", "blast")]: " +7. if the",
  [rawKey("cover-chest-high", "against")]: " -9 if the",
});
eq("a figure reduced by a number is that number negated", signs.faltering.all, -6);
eq("a penalty is signed as written", signs.berserk.attack, -17);
eq("a bonus to attackers is positive", signs.vulnerable.against, 8);
eq("a penalty on attackers is negative", signs.hidden.against, -5);
eq("a per-cause penalty is negative", signs.restrained.perCause, -3);
eq("a bonus to AC against one kind of attack is positive", signs.defending.melee, 6);
eq("a marked figure with no wording of its own keeps its mark", [signs["cover-waist-high"].blast, signs["cover-chest-high"].against], [7, -9]);

/* ----------------------- the extractions and the map ----------------------- */

check("the document id is the lib's", CONDITIONS_DOC_ID === CONDITIONS_DOC);
const extraction = TABLE_EXTRACTIONS[CONDITIONS_DOC_ID];
check("an extraction document exists", Boolean(extraction));
const produced = PRODUCES[CONDITIONS_DOC_ID][CONDITIONS_TABLE];
eq("the producer map names the one engine table", Object.keys(PRODUCES[CONDITIONS_DOC_ID]), [CONDITIONS_TABLE]);
eq("every raw table named is an extraction", produced.filter((id) => !(id in extraction.tables)), []);
// Tables nothing assembles: `lib/escape.mjs` reads them as stored.
const READ_AS_STORED = new Set(["escape"]);
eq("every extraction table is named by the map or read as stored", Object.keys(extraction.tables).filter((id) => !produced.includes(id) && !READ_AS_STORED.has(id)), []);

const windowKeys = new Set(Object.entries(extraction.tables).filter(([id]) => !READ_AS_STORED.has(id)).flatMap(([, t]) => t.values.map((v) => v.key)));
const wanted = Object.entries(CONDITION_SLOTS).flatMap(([c, slots]) => slots.map((s) => rawKey(SHARED_HEADING[c] ?? c, s)));
eq("every slot the assembler reads has a window in an extraction", [...new Set(wanted)].filter((k) => !windowKeys.has(k)), []);
eq("every window an extraction takes is read by the assembler", [...windowKeys].filter((k) => !wanted.includes(k)), []);
eq(
  "the Defend extraction reads one window for each slot of the one Defend row",
  extraction.tables.defendProse.values.map((v) => v.key).sort(),
  CONDITION_SLOTS.defending.map((slot) => rawKey("defending", slot)).sort(),
);
eq(
  "the shield's windows assemble under Defend, as invented figures",
  rows({
    [rawKey("defending", "melee")]: "+61 ac against",
    [rawKey("defending", "thrown")]: "+23 ac against",
    [rawKey("defending", "missile")]: "+37 ac against",
    [rawKey("defending", "blast")]: "+41 bonus",
  }).defending,
  { melee: 61, thrown: 23, missile: 37, blast: 41 },
);

for (const [id, table] of Object.entries(extraction.tables).filter(([id]) => !READ_AS_STORED.has(id))) {
  check(`${id}: a prose-values table on a cited page`, table.shape === "proseValues" && table.printedPage > 0 && Boolean(table.locate));
  for (const v of table.values) {
    const anchor = String(v.find ?? v.findRe);
    check(`${id}.${v.key}: takes a window, or a word of its own table`, v.take === "window" || Boolean(v.words));
    check(`${id}.${v.key}: anchor is a short label`, anchor.length > 0 && anchor.length < 60);
    check(`${id}.${v.key}: anchor carries no figure`, !/\d/.test(anchor));
  }
}

console.log(`test-conditions-binding: ${pass} checks passed.`);
