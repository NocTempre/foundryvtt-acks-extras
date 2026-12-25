/**
 * Offline tests for the research, ritual and sacrifice readers
 * (`scripts/magic/research-tables.mjs`) and for the extractions the importer reads
 * them with (`scripts/importer/books/rr/table-extractions-research.mjs`). Foundry-free.
 * Every table, figure, label and page below is invented, in the shapes the
 * importer stores them, so this file carries no book content.
 *
 * Usage: node tools/test-research-tables.mjs
 */
import assert from "node:assert/strict";
import { judgeEdit } from "./judge-edit-mock.mjs";
import { passed as n, test as t } from "./suite.mjs";

const { PRIORITY, registerTable, resetTables } = await import("../scripts/lib/tables.mjs");
const R = await import("../scripts/magic/research-tables.mjs");
const { TABLE_EXTRACTIONS } = await import("../scripts/importer/table-extractions.mjs");
const { researchExtractions } = await import("../scripts/importer/books/rr/table-extractions-research.mjs");
const { extractTable } = await import("../scripts/importer/table-extract.mjs");
const RESEARCH = TABLE_EXTRACTIONS[R.RESEARCH_DOC_ID];

/* ----------------------------- invented tables ----------------------------- */

const TABLES = {
  researchLadder: {
    r0: { label: 3, rate: "7.5gp", throw: "17+", marked: false },
    r1: { label: 4, rate: "11gp", throw: "13+", marked: false },
    r2: { label: 5, rate: "300gp", throw: "9+", marked: false },
    r3: { label: 6, rate: "4,300gp", throw: "6+", marked: true },
    r4: { label: 7, rate: "9,500gp", throw: "2+", marked: true },
  },
  researchLadderNote: { otherProjectsRate: 1200, markedProjects: "6 4,300gp 6+ * 7 9,500gp 2+ * for glassblowing, spellmongering & tallow rites. u se 1200gp" },
  researchProse: { ancillaryFraction: "2/5 his research", autoFailBand: [2, 4], penalty: -2, penaltyMinimum: -1 },
  assistantProse: { managerLevel: 6, managerBase: 2, aidLevel: 2, spellLevel: 4, itemLevel: 8 },
  libraryProse: { minimum: 3000, step: 1500, bonusStep: 7000, bonusSize: 2, bonusCap: 5, share: 25 },
  sampleProse: { sampleBonus: 3 },
  workshopProse: {
    minimum: 3500,
    step: 1700,
    bonusStep: 6000,
    bonusSize: 1,
    bonusCap: 4,
    identifyLevel: 4,
    identifyMaterial: 900,
    identifyResearch: 800,
    identifyBonusStep: 8000,
    identifyBonusSize: 1,
    identifyBonusCap: 2,
  },
  ritualCostProse: {
    learnMaterial: "31,000gp for 5 level; 62,000gp for 6 level; th 124,000gp for 7 level th th research cost: 31,000gp for 5",
    learnResearch: "31,000gp for 5 level; 62,000gp for 6 th level; 124,000gp for 7 level magic research throw",
    castComponent: "41,000gp for 5 level; 82,000gp for th th 6 level; 164,000gp for 7 level. the special",
    castMaterial: "43,000gp for 5 level; 86,000gp for 6 level; 172,000gp for 7 level",
    castResearch: "47,000gp for 5 level; 94,000gp for 6 level; 188,000gp for 7 level",
    libraryMinimums: "13,000gp for 5 th th level spells; 14,900gp for 6 level spells; and 16,400gp for 7 level spells.",
    libraryBonusStep: 9000,
    libraryBonusSize: 1,
    libraryBonusCap: 2,
  },
  ritualWorkshopProse: { workshopMinimums: "12,000gp for 5 level spells; 13,000gp th th for 6 level spells; and 17,000gp for 7 level", bonusStep: 5000, bonusSize: 2, bonusCap: 6 },
  sacrificeTraits: {
    r0: { label: "Victim is lettered", multiplier: "+component Value" },
    r1: { label: "Victim is ringed", multiplier: "+component Value × 2" },
    r2: { label: "Victim is crowned", multiplier: "+component Value × 7" },
    r3: { label: "Victim is odd", multiplier: "see text" },
  },
  divineLifetime: { count: 3, unit: "week" },
  arcaneLifetime: { unit: "day" },
  powerOfSacrifice: { multiplier: 3 },
};

const CITES = Object.fromEntries(Object.keys(TABLES).map((id) => [id, `Invented p. ${id.length}`]));
const register = (tables = TABLES, priority = PRIORITY.WORLD) => registerTable({ id: R.RESEARCH_DOC_ID, source: { pages: "Invented 1-2" }, cites: CITES, tables }, { priority, source: "test" });

/* -------------------------------- parsers -------------------------------- */

t("figure reads a number, a separated number and a signed one, and nothing else", () => {
  assert.equal(R.figure(12), 12);
  assert.equal(R.figure("1,234"), 1234);
  assert.equal(R.figure("-2"), -2);
  assert.equal(R.figure("−2"), -2);
  assert.equal(R.figure("2.5"), 2.5);
  assert.equal(R.figure("two"), null);
  assert.equal(R.figure(undefined), null);
  assert.equal(R.figure(NaN), null);
});

t("parseGp reads a gold cell with a decimal, separators and a mark; anything else is null", () => {
  assert.equal(R.parseGp("7.5gp"), 7.5);
  assert.equal(R.parseGp("12,500gp*"), 12_500);
  assert.equal(R.parseGp("12,500 gp"), 12_500);
  assert.equal(R.parseGp("gp"), null);
  assert.equal(R.parseGp("12,500"), null);
});

t("parseThrow reads a target with or without the plus", () => {
  assert.equal(R.parseThrow("14+"), 14);
  assert.equal(R.parseThrow("14"), 14);
  assert.equal(R.parseThrow("x+"), null);
});

t("parseFraction reads a slashed fraction out of a window and refuses a zero denominator", () => {
  assert.deepEqual(R.parseFraction("2/5 his research"), { numerator: 2, denominator: 5, share: 0.4 });
  assert.equal(R.parseFraction("1/0"), null);
  assert.equal(R.parseFraction("half"), null);
});

t("parseLevelCosts reads cost and level pairs past stray marks and stops at the next label", () => {
  assert.deepEqual(R.parseLevelCosts(TABLES.ritualCostProse.learnMaterial), [
    { level: 5, gp: 31_000 },
    { level: 6, gp: 62_000 },
    { level: 7, gp: 124_000 },
  ]);
  assert.deepEqual(R.parseLevelCosts("90gp for 5 level; 91gp for 5 level"), [{ level: 5, gp: 90 }]);
  assert.equal(R.parseLevelCosts("none"), null);
  assert.equal(R.parseLevelCosts(""), null);
});

/* ------------------------------ nothing imported ------------------------------ */

t("with nothing registered every reader says so, every figure is null and nothing throws", () => {
  resetTables();
  const all = R.readResearchTables();
  assert.equal(all.ladder.present, false);
  assert.deepEqual(all.ladder.rungs, []);
  assert.equal(all.ladder.cite, null);
  assert.equal(all.prose.penalty, null);
  assert.equal(all.prose.autoFail, null);
  assert.equal(all.assistants.managerLevel, null);
  for (const f of Object.values(all.facilities)) {
    assert.equal(f.present, false);
    assert.equal(f.minimum, null);
    assert.equal(f.bonus.cap, null);
  }
  assert.equal(all.sample.bonus, null);
  assert.equal(all.ritualCosts.cast.material, null);
  assert.deepEqual(all.sacrifice.rows, []);
  assert.equal(all.divineLifetime.lifetime, null);
  assert.equal(all.powerOfSacrifice.multiplier, null);
  assert.equal(R.researchRateAt(all.ladder, 4, { full: true }), null);
  assert.equal(R.substitutionPenalty(all.prose, { level: 3, share: 0.5 }), null);
  assert.equal(R.assistantCapacity(all.assistants, { level: 9, intBonus: 1 }), null);
  assert.equal(R.facilityMinimum(all.facilities.library, 2), null);
  assert.equal(R.facilityBonus(all.facilities.library, { value: 55_000, required: 3000 }), null);
  assert.equal(R.sacrificeBonus(all.sacrifice, [0], 100), null);
});

t("an unknown facility kind has no reader", () => {
  assert.equal(R.readFacility("kitchen"), null);
});

/* --------------------------------- the ladder --------------------------------- */

t("the ladder reads every rung with its page, and an unparsable rung is left out", () => {
  resetTables();
  register({ ...TABLES, researchLadder: { ...TABLES.researchLadder, r5: { label: 8, rate: "lots", throw: "1+" }, r6: { __missing: true } } });
  const ladder = R.readLadder();
  assert.equal(ladder.present, true);
  assert.deepEqual(ladder.rungs.map((r) => r.level), [3, 4, 5, 6, 7]);
  assert.equal(ladder.rungs[0].rate, 7.5);
  assert.equal(ladder.rungs[3].rate, 4300);
  assert.equal(ladder.rungs[1].throw, 13);
  assert.equal(ladder.cite, CITES.researchLadder);
  assert.equal(ladder.byHand, false);
  assert.equal(ladder.otherProjectsRate, 1200);
  assert.deepEqual(ladder.rungs.map((r) => r.marked), [false, false, false, true, true], "each rung's mark is the importer's");
  assert.deepEqual(ladder.markedProjects, ["glassblowing", "spellmongering", "tallow rites"], "the footnote's projects are its sentence after the last mark, to its period");
});

t("the footnote's list is the sentence after the last mark glyph, and is null where the span holds none", () => {
  assert.deepEqual(R.parseMarkedProjects("a 1 * b 2 * for alpha, beta and gamma delta. tail"), ["alpha", "beta", "gamma delta"]);
  assert.deepEqual(R.parseMarkedProjects("x * for old. y * for new"), ["new"], "the last glyph opens the footnote");
  assert.deepEqual(R.parseMarkedProjects("x † for one or two."), ["one", "two"]);
  assert.equal(R.parseMarkedProjects("for alpha, beta. tail"), null);
  assert.equal(R.parseMarkedProjects("a * ."), null);
  assert.equal(R.parseMarkedProjects(undefined), null);
});

t("the footnote names a kind when a word of its list opens with the kind's name, and says nothing while the list is unread", () => {
  resetTables();
  register();
  const ladder = R.readLadder();
  assert.equal(R.footnoteNames(ladder, "spell"), true, "a kind is matched against the page's words");
  assert.equal(R.footnoteNames(ladder, "Spell"), true);
  assert.equal(R.footnoteNames(ladder, "glass"), true);
  assert.equal(R.footnoteNames(ladder, "tallow"), true);
  assert.equal(R.footnoteNames(ladder, "rites"), true, "any word of a phrase");
  assert.equal(R.footnoteNames(ladder, "ritual"), false);
  assert.equal(R.footnoteNames(ladder, "mong"), false, "a name opens a word and is not found inside one");
  assert.equal(R.footnoteNames(ladder, ""), null);
  assert.equal(R.footnoteNames({ markedProjects: null }, "spell"), null);
});

t("a marked rung reads the printed rate for a project the footnote names and the footnote's rate for any other; an unmarked rung its own", () => {
  resetTables();
  register();
  const ladder = R.readLadder();
  assert.deepEqual(R.researchRateAt(ladder, 6, { full: true }), { level: 6, throw: 6, cite: CITES.researchLadder, byHand: false, rate: 4300, reduced: false });
  assert.deepEqual(R.researchRateAt(ladder, 6, { named: true }), { level: 6, throw: 6, cite: CITES.researchLadder, byHand: false, rate: 4300, reduced: false });
  assert.equal(R.researchRateAt(ladder, 6, { named: false }).rate, 1200);
  assert.equal(R.researchRateAt(ladder, 6, { named: false }).reduced, true);
  for (const named of [true, false, null]) assert.equal(R.researchRateAt(ladder, 5, { named }).rate, 300, "an unmarked rung is its own rate, whatever the footnote names");
  assert.equal(R.researchRateAt(ladder, 5).reduced, false);
  assert.equal(R.researchRateAt(ladder, 6), null, "a marked rung with no word on the project is unread");
  assert.equal(R.researchRateAt(ladder, 2), null);
});

t("the rate takes the footnote's figure and never the lesser of two: a footnote rate above the rung's is the rate", () => {
  resetTables();
  register({ ...TABLES, researchLadderNote: { ...TABLES.researchLadderNote, otherProjectsRate: 99_999 } });
  assert.equal(R.researchRateAt(R.readLadder(), 6, { named: false }).rate, 99_999, "which rungs the page marks is read, and is no function of the figures");
});

t("without the other-projects rate a marked rung of an unnamed project is null, and an unmarked rung still answers", () => {
  resetTables();
  register({ ...TABLES, researchLadderNote: { markedProjects: TABLES.researchLadderNote.markedProjects } });
  const ladder = R.readLadder();
  assert.equal(ladder.otherProjectsRate, null);
  assert.equal(R.researchRateAt(ladder, 6, { named: false }), null);
  assert.equal(R.researchRateAt(ladder, 6, { named: true }).rate, 4300);
  assert.equal(R.researchRateAt(ladder, 5, { named: false }).rate, 300);
  assert.equal(R.researchRateAt(ladder, 6, { full: true }).rate, 4300);
});

t("a ladder with no marks read is unknown, never unmarked, and a rate that needs the mark is null", () => {
  resetTables();
  const bare = Object.fromEntries(Object.entries(TABLES.researchLadder).map(([k, { marked, ...row }]) => [k, row]));
  register({ ...TABLES, researchLadder: bare });
  const ladder = R.readLadder();
  assert.deepEqual(ladder.rungs.map((r) => r.marked), [null, null, null, null, null]);
  for (const named of [true, false, null]) assert.equal(R.researchRateAt(ladder, 5, { named }), null, "nothing says the rung is unmarked");
  assert.equal(R.researchRateAt(ladder, 5, { full: true }).rate, 300, "the throw still reads");
  resetTables();
  register({ ...TABLES, researchLadderNote: { otherProjectsRate: 1200 } });
  assert.equal(R.readLadder().markedProjects, null, "a list not read stays unread");
  assert.equal(R.footnoteNames(R.readLadder(), "spell"), null);
});

/* ----------------------------- the research rules ----------------------------- */

t("the prose figures read, with the ancillary share as a fraction", () => {
  resetTables();
  register();
  const p = R.readResearchProse();
  assert.deepEqual(p.ancillary, { numerator: 2, denominator: 5, share: 0.4 });
  assert.deepEqual(p.autoFail, { min: 2, max: 4 });
  assert.equal(p.penalty, -2);
  assert.equal(p.penaltyMinimum, -1);
  assert.equal(R.ancillaryRate(p, 50), 20);
  assert.equal(R.isAutoFail(p, 3), true);
  assert.equal(R.isAutoFail(p, 5), false);
  assert.equal(R.isAutoFail(p, 1), false);
  assert.equal(R.ancillaryRate(p, NaN), null);
});

t("the substitution penalty scales by share and level, rounds away from zero, and never falls under the minimum", () => {
  resetTables();
  register();
  const p = R.readResearchProse();
  assert.equal(R.substitutionPenalty(p, { level: 3, share: 1 }), -6);
  assert.equal(R.substitutionPenalty(p, { level: 3, share: 2 / 3 }), -4);
  // An uneven share takes the larger penalty: 2.4 is 3, and 2.5 is 3.
  assert.equal(R.substitutionPenalty(p, { level: 3, share: 0.4 }), -3);
  assert.equal(R.substitutionPenalty(p, { level: 5, share: 0.25 }), -3);
  assert.equal(R.substitutionPenalty(p, { level: 1, share: 0.1 }), -1);
  assert.equal(R.substitutionPenalty(p, { level: 3, share: 0 }), 0);
  assert.equal(R.substitutionPenalty(p, { level: 3, share: 1.5 }), null);
  assert.equal(R.substitutionPenalty({ ...p, penaltyMinimum: null }, { level: 3, share: 1 }), null);
});

t("an unparsable ancillary window is null and so is every rate derived from it", () => {
  resetTables();
  register({ ...TABLES, researchProse: { ...TABLES.researchProse, ancillaryFraction: "an eighth" } });
  const p = R.readResearchProse();
  assert.equal(p.ancillary, null);
  assert.equal(R.ancillaryRate(p, 50), null);
});

/* -------------------------------- assistants -------------------------------- */

t("assistants: nothing below the manager's level, else the base plus the Intellect bonus", () => {
  resetTables();
  register();
  const a = R.readAssistants();
  assert.equal(R.assistantCapacity(a, { level: 5, intBonus: 2 }), 0);
  assert.equal(R.assistantCapacity(a, { level: 6, intBonus: 0 }), 2);
  assert.equal(R.assistantCapacity(a, { level: 9, intBonus: 3 }), 5);
  assert.equal(R.assistantCapacity(a, { level: 9, intBonus: -1 }), 2);
  assert.equal(R.assistantMinimum(a, "aid"), 2);
  assert.equal(R.assistantMinimum(a, "spell"), 4);
  assert.equal(R.assistantMinimum(a, "item"), 8);
  assert.equal(R.assistantMinimum(a, "other"), null);
});

/* -------------------------------- facilities -------------------------------- */

t("a library and a workshop read their own minimum, step and bonus, and a bonus cap is not borrowed across kinds", () => {
  resetTables();
  register({ ...TABLES, workshopProse: { ...TABLES.workshopProse, bonusCap: undefined } });
  const lib = R.readFacility("library");
  const shop = R.readFacility("workshop");
  assert.deepEqual([lib.minimum, lib.step, lib.bonus], [3000, 1500, { step: 7000, size: 2, cap: 5 }]);
  assert.equal(lib.share, 0.25);
  assert.deepEqual([shop.minimum, shop.step, shop.bonus.cap], [3500, 1700, null]);
  assert.equal(shop.share, null);
  assert.equal(R.facilityBonus(shop, { value: 90_000, required: 3500 }), null);
  assert.equal(lib.cite, CITES.libraryProse);
});

t("a facility's minimum climbs by the step for each level after the first", () => {
  resetTables();
  register();
  const lib = R.readFacility("library");
  assert.equal(R.facilityMinimum(lib, 1), 3000);
  assert.equal(R.facilityMinimum(lib, 3), 6000);
  assert.equal(R.facilityMinimum(lib, 0), null);
  assert.equal(R.facilityMinimum(lib, 2.5), null);
});

t("a ritual facility lists its minimums by level and answers null for a level it does not list", () => {
  resetTables();
  register();
  const rl = R.readFacility("ritualLibrary");
  const rw = R.readFacility("ritualWorkshop");
  assert.equal(R.facilityMinimum(rl, 5), 13_000);
  assert.equal(R.facilityMinimum(rl, 7), 16_400);
  assert.equal(R.facilityMinimum(rl, 4), null);
  assert.equal(R.facilityMinimum(rw, 6), 13_000);
  assert.deepEqual(rw.bonus, { step: 5000, size: 2, cap: 6 });
  assert.deepEqual(rl.bonus, { step: 9000, size: 1, cap: 2 });
});

t("the bonus is the size for each whole step above the minimum, capped, divided among sharers, zero under the minimum", () => {
  resetTables();
  register();
  const lib = R.readFacility("library");
  assert.equal(R.facilityBonus(lib, { value: 3000, required: 3000 }), 0);
  assert.equal(R.facilityBonus(lib, { value: 9999, required: 3000 }), 0);
  assert.equal(R.facilityBonus(lib, { value: 10_000, required: 3000 }), 2);
  assert.equal(R.facilityBonus(lib, { value: 24_000, required: 3000 }), 5);
  assert.equal(R.facilityBonus(lib, { value: 100_000, required: 3000 }), 5);
  assert.equal(R.facilityBonus(lib, { value: 2000, required: 3000 }), 0);
  assert.equal(R.facilityBonus(lib, { value: 20_000, required: 3000, sharers: 2 }), 2);
  assert.equal(R.facilityBonus(lib, { value: 20_000, required: 3000, sharers: 0 }), null);
});

t("a library keeps its printed share of a research's spend", () => {
  resetTables();
  register();
  const lib = R.readFacility("library");
  assert.equal(R.librarySpendShare(lib, 2000), 500);
  assert.equal(R.librarySpendShare(R.readFacility("workshop"), 2000), null);
});

t("identification reads its level, its costs and its own library bonus, and the sample its bonus", () => {
  resetTables();
  register();
  const id = R.readIdentification();
  assert.deepEqual([id.minimumLevel, id.material, id.research], [4, 900, 800]);
  assert.deepEqual(id.library.bonus, { step: 8000, size: 1, cap: 2 });
  assert.equal(id.library.minimum, null);
  assert.equal(R.facilityBonus(id.library, { value: 30_000, required: 5000 }), 2);
  assert.equal(R.readSample().bonus, 3);
});

/* ------------------------------ ritual costs ------------------------------ */

t("ritual costs read by level for learning and casting, and a level not listed is null", () => {
  resetTables();
  register();
  const c = R.readRitualCosts();
  assert.equal(R.ritualCostAt(c.learn.material, 6), 62_000);
  assert.equal(R.ritualCostAt(c.learn.research, 7), 124_000);
  assert.equal(R.ritualCostAt(c.cast.component, 5), 41_000);
  assert.equal(R.ritualCostAt(c.cast.material, 7), 172_000);
  assert.equal(R.ritualCostAt(c.cast.research, 6), 94_000);
  assert.equal(R.ritualCostAt(c.cast.research, 9), null);
  assert.equal(R.ritualCostAt(null, 5), null);
});

/* ------------------------- sacrifice and divine power ------------------------- */

t("sacrifice traits read their labels and factors, a bare row counts once and a cell with neither is null", () => {
  resetTables();
  register();
  const s = R.readSacrificeTraits();
  assert.deepEqual(s.rows.map((r) => r.times), [1, 2, 7, null]);
  assert.equal(s.rows[1].label, "Victim is ringed");
  assert.equal(s.cite, CITES.sacrificeTraits);
});

t("the sacrifice bonus sums the applying rows' factors times the component value, and is null on an unread factor", () => {
  resetTables();
  register();
  const s = R.readSacrificeTraits();
  assert.equal(R.sacrificeBonus(s, [], 100), 0);
  assert.equal(R.sacrificeBonus(s, [0, 2], 100), 800);
  assert.equal(R.sacrificeBonus(s, [3], 100), null);
  assert.equal(R.sacrificeBonus(s, [9], 100), null);
  assert.equal(R.sacrificeBonus(s, [0], NaN), null);
});

t("the lifetimes and the power's multiplier read; an arcane lifetime has a unit and no count", () => {
  resetTables();
  register();
  assert.deepEqual(R.readDivineLifetime().lifetime, { count: 3, unit: "week" });
  assert.deepEqual(R.readArcaneLifetime().lifetime, { count: null, unit: "day" });
  assert.equal(R.readPowerOfSacrifice().multiplier, 3);
});

/* ---------------------------- override and layers ---------------------------- */

t("a Judge's override replaces the table, carries byHand and no page", () => {
  resetTables();
  register();
  judgeEdit({ id: R.RESEARCH_DOC_ID, tables: { researchProse: { ancillaryFraction: "1/9", autoFailBand: [1, 1], penalty: -5, penaltyMinimum: -2 } } });
  const p = R.readResearchProse();
  assert.equal(p.penalty, -5);
  assert.equal(p.byHand, true);
  assert.equal(p.cite, null);
  assert.equal(R.readAssistants().byHand, false);
  assert.equal(R.readAssistants().cite, CITES.assistantProse);
});

t("a lookup passed in stands in for the registry", () => {
  resetTables();
  const seen = [];
  const lookup = { table: (doc, id) => (seen.push([doc, id]), id === "sampleProse" ? { sampleBonus: 5 } : null), citeOf: () => "Elsewhere p. 1", isOverridden: () => false };
  const s = R.readSample(lookup);
  assert.equal(s.bonus, 5);
  assert.equal(s.cite, "Elsewhere p. 1");
  assert.deepEqual(seen, [[R.RESEARCH_DOC_ID, "sampleProse"]]);
  assert.equal(R.readResearchProse(lookup).present, false);
});

/* --------------------------------- extractions --------------------------------- */

t("every table of the document is an extraction, and the Rulebook folder's document is merged into TABLE_EXTRACTIONS under its own id", () => {
  assert.ok(RESEARCH, "the document is merged");
  assert.deepEqual(Object.keys(RESEARCH.tables), Object.keys(researchExtractions.magicResearch.tables));
  assert.equal(RESEARCH.source.pages, researchExtractions.magicResearch.pages);
  for (const id of Object.values(R.RESEARCH_TABLE_IDS)) assert.ok(RESEARCH.tables[id], `extraction ${id}`);
  for (const [id, extraction] of Object.entries(RESEARCH.tables)) {
    assert.equal(extraction.book, "rr", id);
    assert.ok(Number.isInteger(extraction.printedPage), id);
    assert.ok(extraction.locate, id);
    assert.ok(["gridRows", "proseValues"].includes(extraction.shape), id);
  }
});

t("the extractions hold no figure of their own: no anchor or locate carries a digit, and no row key carries one but its position", () => {
  for (const [id, extraction] of Object.entries(RESEARCH.tables)) {
    assert.doesNotMatch(extraction.locate, /\d/, `${id} locate`);
    for (const { find, findRe, key } of extraction.values ?? []) assert.doesNotMatch(find ?? findRe, /\d/, `${id}.${key} find`);
    for (const row of extraction.rows ?? []) assert.match(row.key, /^r\d+$/, `${id} row key`);
  }
});

t("the ladder extraction records each rung's footnote mark, and the note's list is read as a raw span before the anchor the rate uses", () => {
  assert.equal(RESEARCH.tables.researchLadder.markKey, "marked");
  const [rate, list] = RESEARCH.tables.researchLadderNote.values;
  assert.deepEqual([rate.key, list.key], ["otherProjectsRate", "markedProjects"]);
  assert.equal(list.find, rate.find, "one anchor; no word of the list is in the extraction");
  assert.deepEqual([list.before, list.take], [true, "window"]);
  assert.ok(list.span > rate.span, "the span reaches back over the footnote's sentence");
});

t("on invented page runs the note extraction reads the rate and the list, and the ladder extraction the marks, through to the readers", () => {
  const run = (str, x, y, h = 9) => ({ str, x, y, w: str.length * 4, h });
  const items = [
    run("6", 326, 405), run("620gp", 390, 405), run("6+", 490, 405),
    run("*", 416, 413, 5.2), run("7", 326, 416), run("700gp", 389, 416), run("5+", 490, 416),
    run("*", 416, 424, 5.2), run("8", 326, 427), run("810gp", 389, 427), run("4+", 490, 427),
    run("*", 302, 450, 8), run("For glassblowing, spellmongering, & tallow rites.", 311, 450, 8),
    run("u", 493, 450, 8), run("se 620gp for", 498, 450, 8), run("other projects.", 302, 458, 8),
  ];
  const ladderExtraction = RESEARCH.tables.researchLadder;
  const noteExtraction = RESEARCH.tables.researchLadderNote;
  const read = R.readLadder({
    table: (_doc, id) => (id === "researchLadder" ? extractTable(items, ladderExtraction) : id === "researchLadderNote" ? extractTable(items, noteExtraction) : null),
    citeOf: () => null,
    isOverridden: () => false,
  });
  assert.deepEqual(read.rungs.map((r) => [r.level, r.marked]), [[6, false], [7, true], [8, true]]);
  assert.equal(read.otherProjectsRate, 620);
  assert.deepEqual(read.markedProjects, ["glassblowing", "spellmongering", "tallow rites"]);
  assert.equal(R.researchRateAt(read, 7, { named: R.footnoteNames(read, "spell") }).rate, 700);
  assert.equal(R.researchRateAt(read, 7, { named: R.footnoteNames(read, "ritual") }).rate, 620);
});

t("every folio the extractions read is named in the document's source pages", () => {
  const named = new Set();
  for (const [, a, b] of RESEARCH.source.pages.matchAll(/(\d+)(?:-(\d+))?/g)) for (let p = Number(a); p <= Number(b ?? a); p++) named.add(p);
  for (const [id, extraction] of Object.entries(RESEARCH.tables)) assert.ok(named.has(extraction.printedPage), `${id} p${extraction.printedPage}`);
});

/* ------------------------------ an item's design ------------------------------ */

const D = await import("../scripts/magic/item-design.mjs");
const V = await import("../scripts/magic/item-design-view.mjs");
const { assembleItemDesign } = await import("../scripts/importer/transforms/item-design.mjs");
const DESIGN = {
  effects: [
    { id: "oneUse", kind: "oneUse", name: "Once", gp: 70, times: null, level: null },
    { id: "charged", kind: "charged", name: "Charge", gp: 70, times: null, level: null },
    { id: "rare", kind: "activated", name: "Seldom*", gp: 70, times: 3, level: null },
    { id: "often", kind: "activated", name: "Often", gp: 70, times: 11, level: null },
    { id: "bonus1", kind: "bonus", name: "One", gp: 900, times: null, level: 2 },
    { id: "bonus2", kind: "bonus", name: "Two", gp: 1300, times: null, level: 5 },
  ],
  implements: [{ id: "wand", least: 7, most: 9, casterLevel: 4 }],
  rarities: [{ id: "common", most: 1000, pages: 3, worth: 7 }, { id: "legendary", most: null, pages: 13, worth: 30 }],
  rules: { second: 0.6, third: 0.3, rest: 0.1, foe: 0.4, darts: 3, arrows: 13, drawbackPower: 0.4, drawbackItem: 0.7, consumed: 0.8, moderate: 0.9, challenging: 0.2, cursedBonus: 1, potionChoice: 4 },
};
const effect = (/** @type {string} */ type, /** @type {number} */ level, more = {}) => ({ id: `${type}${level}`, name: `${type} ${level}`, type, level, ...more });
/** @typedef {import("../scripts/magic/item-design.mjs").ItemDesign} ItemDesign */
const designed = (/** @type {object} */ design) => /** @type {ItemDesign} */ (D.cleanDesign(design));
const worked = (/** @type {object} */ design) => D.workDesign(designed(design), DESIGN);
const near = (/** @type {number | null} */ got, /** @type {number} */ want) => {
  assert.ok(Math.abs(Number(got) - want) < 1e-6, `${got} is not ${want}`);
};

t("effects of their own are added up, and those of one power are paid dearest first", () => {
  near(worked({ effects: [effect("rare", 2), effect("often", 1)] }).cost, 420 + 770);
  const one = worked({ effects: [effect("rare", 2, { power: "A" }), effect("often", 1, { power: "A" }), effect("rare", 1, { power: "A" }), effect("rare", 1, { power: "A", id: "fourth" })] });
  near(one.cost, 770 + 420 * 0.6 + 210 * 0.3 + 210 * 0.1);
  near(one.level, 2 + 0.6 + 0.3 + 0.1);
  near(worked({ effects: [effect("rare", 2, { share: 25 })] }).cost, 105);
});
t("charged effects share one set of charges, a recharge counting as one more of them", () => {
  near(worked({ charges: 8, effects: [effect("charged", 3), effect("charged", 2)] }).cost, (3 + 2 * 0.6) * 70 * 8);
  near(worked({ charges: 8, recharge: "moderate", effects: [effect("charged", 3)] }).cost, (3 + 2.7 * 0.6) * 70 * 8);
  const split = worked({ form: "wand", charges: 9, effects: [effect("charged", 4, { uses: 4 }), effect("charged", 1)] });
  near(split.level, 4);
  assert.deepEqual(split.warnings.map(({ key }) => key), ["cheapImplement"]);
  assert.deepEqual(worked({ form: "wand", charges: 6, effects: [effect("charged", 1)] }).warnings, [{ key: "fewCharges", data: { n: 7 } }]);
  near(worked({ breaksIn: 5, effects: [effect("charged", 1)] }).cost, 350);
  near(worked({ breaksIn: 5, breaksFirst: true, effects: [effect("charged", 1)] }).cost, 280);
});
t("one-use effects past the imported choice are a warning, and none is given where the figure is not imported", () => {
  const uses = (/** @type {number} */ count) => worked({ effects: Array.from({ length: count }, (_, i) => effect("oneUse", i + 1)) }).warnings;
  assert.deepEqual([uses(4), uses(5)], [[], [{ key: "oneUseChoice", data: { n: 4 } }]]);
  assert.deepEqual(D.workDesign(designed({ effects: [1, 2, 3, 4, 5].map((level) => effect("oneUse", level)) }), { ...DESIGN, rules: {} }).warnings, []);
});
t("a bonus climbs by its steps, and what the item is spent on is weighed against it", () => {
  near(worked({ bonus: 2 }).cost, 2200);
  near(worked({ bonus: 1, foe: 1, ammunition: "arrows" }).cost, (900 + 1300 * 0.4) / 13);
  assert.equal(worked({ bonus: 1, foe: 1 }).level, 5);
  near(worked({ bonus: 1, effects: [effect("oneUse", 5, { consumes: true })] }).cost, 900 + 350 * 0.8);
  near(worked({ bonus: 1, effects: [effect("oneUse", 20, { consumes: true })] }).cost, 900 * 0.8 + 1400);
  near(worked({ bonus: 1, charges: 1, cursed: true, effects: [effect("charged", 2)] }).cost, 140);
  assert.equal(worked({ bonus: 3 }).cost, null);
});
t("drawbacks are held to a part of their effect and of the item, and a set shares the cost", () => {
  const effects = [effect("often", 2)];
  near(worked({ effects, drawbacks: [{ id: "d", name: "", type: "often", level: 1, on: "often2" }] }).cost, 1540 - 616);
  near(worked({ effects, drawbacks: [{ id: "d", name: "", type: "often", level: 2, on: "" }] }).cost, 1540 * 0.3);
  near(worked({ effects, pieces: 4 }).cost, 385);
});
t("the rarity and the formula follow the cost, and a typed figure stands over the one worked out", () => {
  const { rarity, pages, worth } = worked({ effects: [effect("oneUse", 9)] });
  assert.deepEqual([rarity, pages], ["common", 9]);
  near(worth, 630 * 0.07);
  const typed = worked({ cost: 4000, effectLevel: 6.5, effects: [effect("oneUse", 1)] });
  assert.deepEqual([typed.cost, typed.level, typed.rarity], [4000, 6.5, "legendary"]);
  assert.deepEqual(V.projectPatch(designed({ cost: 4000, effectLevel: 6.5 }), DESIGN).costs, { material: 4000, component: 4000, research: 4000 });
  assert.equal(V.projectPatch(designed({ effectLevel: 6.5 }), DESIGN).level, 7);
  assert.equal("costs" in V.projectPatch(designed({}), DESIGN), false);
});
t("the window's model names the types without their footnote marks and draws with no table imported", () => {
  const at = { tables: DESIGN, loc: (/** @type {string} */ key) => key, gold: String, number: String, editable: true };
  assert.deepEqual(V.designView(designed({ effects: [effect("rare", 1)] }), at).effects[0].types.map(({ label }) => label), ["", "Once", "Charge", "Seldom", "Often"]);
  const bare = V.designView(designed({ effects: [effect("rare", 1)] }), { ...at, tables: { effects: [], implements: [], rarities: [], rules: {} } });
  assert.deepEqual([bare.blank, bare.effects[0].cost, bare.result.boxes[0].worked], [true, "null", ""]);
});
t("the Tome's figures stand over the Rulebook's, whose rows keep their ids", () => {
  const grid = (/** @type {number} */ count, /** @type {number} */ gp) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`row${i + 1}`, { label: `Row ${i + 1}`, gp, times: i }]));
  const assembled = (/** @type {Parameters<typeof assembleItemDesign>[0]} */ raw) => /** @type {Record<string, {rows: Record<string, string | number | null>[]}>} */ (assembleItemDesign(raw));
  const rulebook = assembled({ costGrid: grid(18, 11), effectProse: { second: 0.6, bonusLevel1: 4 } });
  assert.deepEqual(rulebook.effects.rows.map(({ id }) => id).filter((id) => String(id).startsWith("activated")), ["activated1", "activated3", "activated4", "activated6", "activated7", "activated8", "activated9"]);
  assert.equal(rulebook.effects.rows.find(({ id }) => id === "bonus1")?.level, 4);
  assert.equal(rulebook.rarities, undefined);
  const both = assembled({ costGrid: grid(18, 11), tomeCostGrid: grid(24, 13), effectProse: { second: 0.6, foe: 0.4 }, tomeEffectProse: { second: 0.7 }, tomeRarityProse: { commonGp: 5 } });
  assert.deepEqual([both.effects.rows.length, both.effects.rows[0].gp, both.rules.rows[0].second, both.rules.rows[0].foe], [24, 13, 0.7, 0.4]);
  assert.deepEqual(both.rarities.rows.map(({ most }) => most), [5, null, null, null, null]);
});

t("a design with no cost says what it wants and cannot be used, and one with a cost shows how it adds up", () => {
  const at = { tables: DESIGN, loc: (/** @type {string} */ key) => key, gold: String, number: String, editable: true };
  const seen = (/** @type {object} */ design, tables = DESIGN) => {
    const { usable, warnings, result } = V.designView(designed(design), { ...at, tables });
    return [usable, warnings.map(({ text }) => text).join(), result.sum];
  };
  assert.deepEqual(seen({ effects: [effect("charged", 2)] }), [false, "past.noCharges", ""]);
  assert.deepEqual(seen({ effects: [{ id: "new" }] }), [false, "past.noRow", ""]);
  assert.deepEqual(seen({ bonus: 3 }), [false, "past.noFigure", ""]);
  assert.deepEqual(seen({}), [false, "", ""]);
  assert.deepEqual(seen({ cost: 90, effects: [effect("charged", 2)] }), [true, "", ""]);
  assert.deepEqual(seen({ bonus: 1, effects: [effect("oneUse", 2)], drawbacks: [{ id: "d", type: "oneUse", level: 1, on: "" }] }), [true, "", "900 + 140 − 70"]);
});
const P = /** @type {Record<string, (...args: unknown[]) => Record<string, unknown>>} */ (/** @type {unknown} */ (await import("../scripts/magic/research-project.mjs")));
t("a substituted share that comes to whole points takes no point more, and days credited in thirds reach the whole", () => {
  const { share } = P.substitutedShare([{ fit: "substitute", value: { gp: 800 }, qty: 1 }], 1200);
  assert.equal(R.substitutionPenalty({ penalty: -2, penaltyMinimum: -1 }, { level: 3, share: Number(share) }), -4);
  const amounts = [1, 2, 3].map((day) => ({ day, by: "a", amount: 333.333333333 }));
  const at = { today: 9, tables: {}, levelOf: () => null };
  const base = P.cleanProject({ id: "p", kind: "item", researcher: "a", assistants: [], subject: {}, costs: { material: 1, component: 0, research: 1000 }, credited: amounts });
  assert.equal(P.progressOf(base, at).complete, true);
  assert.equal(P.progressOf({ ...base, credited: amounts.slice(1) }, at).complete, false);
});

resetTables();
console.log(`\n${n} tests passed`);
