/**
 * Dividing adventure XP (RR ch. 6): full shares, henchman shares, and the
 * people and things that get nothing.
 */
import assert from "node:assert/strict";
import { divideXp, shareFor, SHARE_REASON } from "../scripts/formation/xp-shares.mjs";
import { advanceLimit, beforeBonus, typedGain } from "../scripts/formation/xp-limit.mjs";
import * as tables from "../scripts/lib/tables.mjs";

/* A character henchman's experience share is the sheet's own field; a monster
 * henchman's is the imported table's, else none. A treasure share is the
 * record's own figure, else the imported one. The figures here are invented. */
globalThis.acksExtras = { lib: { tables } };
const IMPORTED = 0.3;
const IMPORTED_TREASURE = 0.45;
const importShare = () => {
  tables.resetTables();
  tables.registerTable({
    id: "wages", source: { pages: "T 1" }, cites: { xpShare: "T 2", treasureShare: "T 3" },
    tables: { xpShare: { share: IMPORTED }, treasureShare: { share: IMPORTED_TREASURE } },
  }, { priority: tables.PRIORITY.WORLD });
};
importShare();

/* Minimal actor doubles — the module only ever asks for these fields. */
const pc = (name, share = 100, extra = {}) => ({
  name, type: "character", system: { details: { xp: { share } } },
  getFlag: () => null, ...extra,
});
/* A hireling in service: marked a retainer with an employer, the category its wage basis implies. */
const UNSHARED = new Set(["mercenary", "specialist"]);
const hireling = (name, terms, share = 100) => ({
  name, type: "character",
  system: {
    details: { xp: { share } },
    retainer: { enabled: true, managerid: "employer", category: UNSHARED.has(terms?.wageBasis) ? terms.wageBasis : "henchman" },
  },
  getFlag: (_m, k) => (k === "record" ? { terms } : null),
});
const beast = (name, type = "monster") => ({ name, type, getFlag: () => null });

/* --- who takes what ------------------------------------------------------ */
/* The system stores a full share as 100; everything here is fractions of one. */
assert.equal(shareFor(pc("Leader")).share, 1, "a sheet's 100 is one full share");
assert.equal(shareFor(pc("Halved", 50)).share, 0.5, "and 50 is half of one");
assert.equal(shareFor(pc("Leader")).reason, SHARE_REASON.full);

assert.equal(shareFor(hireling("Squire", { wageBasis: "level" }, 40)).share, 0.4,
  "a character henchman takes the share on its sheet");
assert.equal(shareFor(hireling("Squire", { wageBasis: "level" }, 40)).reason, SHARE_REASON.henchman);
assert.equal(shareFor(hireling("Favoured", { wageBasis: "level" }, 75)).share, 0.75);
assert.equal(shareFor(hireling("Squire", { wageBasis: "level" }, 40)).from, "sheet");
/* the sheet's field answers whether or not a share is imported */
assert.deepEqual(shareFor(hireling("Vague", { wageBasis: "level" })), { share: 1, reason: SHARE_REASON.henchman, from: "sheet" },
  "the sheet's own figure stands, the import is not consulted");
/* an old stored record term is left unread */
assert.equal(shareFor(hireling("Old", { xpShare: 0.4, wageBasis: "level" })).share, 1, "the record's xpShare is never read");
assert.deepEqual(shareFor(hireling("Barred", { wageBasis: "level" }, 0)), { share: 0, reason: SHARE_REASON.noShare },
  "a sheet's zero is its own share, not a missing one");

/* a monster henchman has no such field: the import, else none */
const monsterHenchman = (name) => ({ name, type: "monster", system: { retainer: { enabled: true, managerid: "employer" } }, getFlag: (_m, k) => (k === "record" ? { terms: { wageBasis: "hd" } } : null) });
assert.deepEqual(shareFor(monsterHenchman("Bear")), { share: IMPORTED, reason: SHARE_REASON.henchman, from: "imported" });
tables.resetTables();
assert.deepEqual(shareFor(monsterHenchman("Bear")), { share: 0, reason: SHARE_REASON.notImported }, "with nothing imported, none");
{
  const d0 = divideXp([pc("Leader"), monsterHenchman("Bear")], 1000);
  assert.deepEqual(d0.rows.map((r) => [r.name, r.xp]), [["Leader", 1000]], "the unimported monster henchman is paid nothing");
  assert.deepEqual(d0.excluded.map((r) => [r.name, r.reason]), [["Bear", SHARE_REASON.notImported]], "and is listed as not imported");
}
importShare();

/* --- mercenaries and specialists are paid in coin, not experience -------- */
for (const basis of UNSHARED) {
  const r = shareFor(hireling("Hired sword", { xpShare: 0.4, wageBasis: basis }));
  assert.equal(r.share, 0, `${basis} takes no share`);
  assert.equal(r.reason, SHARE_REASON.mercenary);
}

/* --- the sheet's hireling category decides while they serve -------------- */
/* A hireling enrolled on the system sheet carries a category and no record;
 * the wage engine's adoption later gives it a record with no wage basis. */
const enrolled = (name, category, terms = null) => ({
  name, type: "character",
  system: { details: { xp: { share: 100 } }, retainer: { enabled: true, managerid: "employer", category } },
  getFlag: (_m, k) => (k === "record" && terms ? { terms } : null),
});
for (const category of ["mercenary", "specialist"]) {
  for (const terms of [null, {}, { wageBasis: "level" }]) {
    const r = shareFor(enrolled("Hand-enrolled", category, terms));
    assert.equal(r.share, 0, `a ${category} by the sheet takes no share (record ${JSON.stringify(terms)})`);
    assert.equal(r.reason, SHARE_REASON.mercenary);
  }
}
assert.deepEqual(shareFor(enrolled("Sworn", "henchman")), { share: 1, reason: SHARE_REASON.henchman, from: "sheet" },
  "a henchman by the sheet with no record yet takes the sheet's own share");

/* dismissed is no longer a hireling at all: core's dismissal clears the employer and
 * leaves the mark on, the record stays, and the character takes a full share. */
const dismissed = (terms, retainer = { enabled: true, managerid: "", category: "henchman" }) => ({
  name: "Dismissed", type: "character", hasPlayerOwner: true,
  system: { details: { xp: { share: 100 } }, retainer },
  getFlag: (_m, k) => (k === "record" ? { terms } : null),
});
for (const terms of [{ wageBasis: "mercenary", xpShare: 0.4 }, { xpShare: 0.4 }, {}]) {
  assert.deepEqual(shareFor(dismissed(terms)), { share: 1, reason: SHARE_REASON.full }, `a dismissed character with record ${JSON.stringify(terms)} takes a full share`);
}
assert.equal(shareFor(dismissed({ xpShare: 0.4 }, { enabled: false, managerid: "", category: "henchman" })).reason, SHARE_REASON.full,
  "a record with the mark off is no hireling either");

/* --- an NPC's experience is not tracked --------------------------------- */
assert.deepEqual(shareFor(pc("Innkeeper", 100, { hasPlayerOwner: false })), { share: 0, reason: SHARE_REASON.npc },
  "a character no player owns and nobody hired takes no share");
assert.equal(shareFor(pc("Owned", 100, { hasPlayerOwner: true })).share, 1);
/* the Judge's right click: a character no player owns shares as a player's would, and nobody else changes */
{
  const lone = [pc("Innkeeper", 100, { hasPlayerOwner: false }), pc("Halved", 50, { hasPlayerOwner: false }), hireling("Guard", { wageBasis: "mercenary" }), beast("Mule", "acks-extras.animal")];
  assert.deepEqual(divideXp(lone, 900).rows, [], "as ruled, nobody shares");
  const passed = divideXp(lone, 900, { unowned: true });
  assert.deepEqual(passed.rows.map((r) => [r.name, r.xp]), [["Innkeeper", 600], ["Halved", 300]], "passed, each takes the share on its sheet");
  assert.deepEqual(passed.excluded.map((r) => [r.name, r.reason]), [["Guard", SHARE_REASON.mercenary], ["Mule", SHARE_REASON.notAPerson]], "and the hired and the animals still take none");
  // A right click counts them beside a henchman too, and never beside a player's character.
  const { xpSection } = await import("../scripts/formation/xp-app.mjs");
  const squire = hireling("Squire", { wageBasis: "level" }, 40);
  Object.assign(globalThis, { game: { i18n: { localize: String, format: String } } });
  const passes = (/** @type {unknown[]} */ ...people) => xpSection(/** @type {never[]} */ (people), 900, new Map()).unowned;
  assert.deepEqual([passes(lone[0]), passes(lone[0], squire), passes(lone[0], pc("Owned")), passes(squire)], [true, true, false, false]);
  // The Judge reads what the right click deals before pressing it; a player reads the rule alone.
  const { shownSection } = await import("../scripts/formation/xp-app.mjs");
  const seen = (/** @type {unknown[]} */ ...people) => shownSection(/** @type {never[]} */ (people), 900, new Map(), {});
  const said = (/** @type {ReturnType<typeof shownSection>} */ { rows, shared, passed: line }) => [rows.map((r) => r.xp), shared, line];
  Object.assign(globalThis, { game: { user: { isGM: true }, i18n: { localize: String, format: (/** @type {string} */ _key, /** @type {{gains: string}} */ { gains }) => gains } } });
  assert.deepEqual(said(seen(lone[0], lone[1])), [[600, 300], false, ""], "nobody shares: the rows are the right click's");
  assert.deepEqual(said(seen(lone[0], squire)), [[900], true, "Innkeeper 643, Squire 257"], "a henchman shares: a line says the other division");
  Object.assign(globalThis, { game: { user: { isGM: false }, i18n: { localize: String, format: String } } });
  assert.deepEqual(said(seen(lone[0], lone[1])), [[], false, ""]);
}

/* --- things that are not people ----------------------------------------- */
assert.equal(shareFor(beast("Wagon", "acks-extras.vehicle")).reason, SHARE_REASON.notAPerson);
assert.equal(shareFor(beast("Mule", "acks-extras.animal")).share, 0);
assert.equal(shareFor(beast("Summoned Bear")).share, 0, "a monster with no hireling record is not a member");
assert.equal(shareFor(null).share, 0);

/* a monster WITH a record is a monster henchman, and does share */
const bear = monsterHenchman("Bound Bear");
assert.equal(shareFor(bear).share, IMPORTED, "a monster henchman shares like any other");

/* --- the division ------------------------------------------------------- */
const party = [
  pc("Leader"), pc("Second"),
  hireling("Squire", { wageBasis: "level" }, 40),
  hireling("Mercs", { wageBasis: "mercenary" }, 40),
  beast("Baggage Wagon", "acks-extras.vehicle"),
];
let d = divideXp(party, 4800);
assert.equal(d.shares, 2.4, "two full shares and one partial");
assert.equal(d.perShare, 2000);
assert.deepEqual(d.rows.map((r) => [r.name, r.xp]), [["Leader", 2000], ["Second", 2000], ["Squire", 800]]);
assert.equal(d.awarded, 4800);
assert.deepEqual(d.excluded.map((r) => r.name), ["Mercs", "Baggage Wagon"],
  "and it says who was left out");

/* a monster henchman divides on the imported share */
d = divideXp([pc("Leader"), monsterHenchman("Bear")], 1300);
assert.deepEqual(d.rows.map((r) => [r.name, r.xp, r.from]), [["Leader", 1000, undefined], ["Bear", 300, "imported"]]);

/* --- the dead still count ------------------------------------------------ */
const fallen = pc("Vitellia");
d = divideXp([pc("Leader"), fallen], 1000);
assert.equal(d.rows.length, 2, "a character who died on the way out still returned");
assert.equal(d.rows[1].xp, 500);

/* --- a sheet's own share multiplier is respected ------------------------- */
d = divideXp([pc("Leader"), pc("Halfling", 50)], 3000);
assert.equal(d.shares, 1.5);
assert.equal(d.rows[0].xp, 2000);
assert.equal(d.rows[1].xp, 1000);

/* --- rounding is to the nearest point, per character (RR 10) ------------- */
for (const [total, each] of [[100, 33], [200, 67]]) {
  d = divideXp([pc("A"), pc("B"), pc("C")], total);
  assert.deepEqual(d.rows.map((r) => r.xp), [each, each, each]);
  assert.equal(d.awarded, each * 3, "the remainder is the Judge's rounding, not a debt");
}

/* --- nobody to pay ------------------------------------------------------- */
d = divideXp([beast("Cart", "acks-extras.vehicle")], 5000);
assert.equal(d.shares, 0);
assert.equal(d.rows.length, 0);
assert.equal(d.excluded.length, 1, "and the reason is still reported");

/* --- nothing to give ----------------------------------------------------- */
d = divideXp([pc("Leader")], 0);
assert.equal(d.rows[0].xp, 0);
assert.equal(divideXp([pc("Leader")], -100).rows[0].xp, 0, "a negative award is no award");

/* --- the treasure kind (RR ch. 4) ----------------------------------------- */
const treasure = { kind: "treasure" };
assert.deepEqual(shareFor(pc("Leader"), treasure), { share: 1, reason: SHARE_REASON.full }, "a player character takes one full share");
assert.equal(shareFor(pc("Halved", 50), treasure).share, 1, "and the system's xp share is not read");
assert.equal(shareFor(pc("Doubled", 200), treasure).share, 1, "up or down");
assert.equal(shareFor(pc("Halved", 50), { kind: "xp" }).share, 0.5, "the xp kind still reads it");
assert.equal(shareFor(pc("Halved", 50)).share, 0.5, "and so does the default");

assert.deepEqual(shareFor(hireling("Squire", { treasureShare: 0.25, xpShare: 0.4, wageBasis: "level" }), treasure),
  { share: 0.25, reason: SHARE_REASON.henchman, from: "record" }, "a henchman takes the record's treasure share, not the xp one");
assert.deepEqual(shareFor(hireling("Vague", { xpShare: 0.4, wageBasis: "level" }), treasure),
  { share: IMPORTED_TREASURE, reason: SHARE_REASON.henchman, from: "imported" }, "else the imported treasure share, not the xp one");
assert.deepEqual(shareFor(hireling("Barred", { treasureShare: 0, wageBasis: "level" }), treasure),
  { share: 0, reason: SHARE_REASON.noShare }, "a record's zero is its own");
assert.equal(shareFor(hireling("Vague", { treasureShare: 0.25, wageBasis: "level" })).share, 1, "the xp kind never reads the treasure share");
assert.deepEqual(shareFor(enrolled("Sworn", "henchman"), treasure), { share: IMPORTED_TREASURE, reason: SHARE_REASON.henchman, from: "imported" },
  "a henchman by the sheet with no record takes the imported one");
assert.deepEqual(shareFor(bear, treasure), { share: IMPORTED_TREASURE, reason: SHARE_REASON.henchman, from: "imported" }, "a monster henchman shares too");

/* nothing set and nothing imported: a blank share, never a number */
tables.resetTables();
for (const terms of [{ wageBasis: "level" }, { treasureShare: null, wageBasis: "level" }, { treasureShare: "x", wageBasis: "level" }]) {
  assert.deepEqual(shareFor(hireling("Vague", terms), treasure), { share: null, reason: SHARE_REASON.notImported },
    `${JSON.stringify(terms)}: a blank share that says not imported`);
}
assert.equal(shareFor(hireling("Squire", { treasureShare: 0.25, wageBasis: "level" }), treasure).share, 0.25, "a record's own figure still answers");
assert.equal(shareFor(monsterHenchman("Bear")).share, 0, "the xp kind keeps its zero for a monster henchman");
assert.equal(shareFor(pc("Leader"), treasure).share, 1, "a player character needs no import");
importShare();

/* left out as Deal XP leaves them out; the fallen still count */
for (const basis of UNSHARED) {
  assert.deepEqual(shareFor(hireling("Hired sword", { treasureShare: 0.4, wageBasis: basis }), treasure), { share: 0, reason: SHARE_REASON.mercenary });
}
assert.deepEqual(shareFor(enrolled("Hand-enrolled", "mercenary"), treasure), { share: 0, reason: SHARE_REASON.mercenary });
assert.deepEqual(shareFor(pc("Innkeeper", 100, { hasPlayerOwner: false }), treasure), { share: 0, reason: SHARE_REASON.npc });
assert.equal(shareFor(beast("Wagon", "acks-extras.vehicle"), treasure).reason, SHARE_REASON.notAPerson);
assert.equal(shareFor(beast("Summoned Bear"), treasure).reason, SHARE_REASON.notAPerson);
assert.deepEqual(shareFor(null, treasure), { share: 0, reason: SHARE_REASON.notAPerson });
assert.equal(shareFor(pc("Vitellia", 100, { system: { details: { xp: { share: 100 } }, hp: { value: 0 } } }), treasure).share, 1, "a fallen character still takes a share");

/* --- one adventure, one new level ----------------------------------------- */
const rungs = [0, 0, 700, 1500];
const ladder = { system: { levelRow: (/** @type {number} */ n) => ({ xp: rungs[n] }) } };
const pupil = /** @type {Actor} */ (/** @type {unknown} */ ({ name: "Pupil", type: "character", system: { details: { level: 1, xp: { share: 100, value: 200 } } }, getFlag: () => null }));
assert.equal(advanceLimit(pupil, ladder), 1299, "one short of the second level above");
assert.equal(advanceLimit({ type: "character", system: { details: { level: 2 } } }, ladder), null, "no second level left, no limit");
const dealt = (/** @type {number|null} */ typed) => JSON.stringify(divideXp([pupil], 5000, { bonusOf: () => ({ bonus: 7, source: "tweaks" }), limitOf: () => 1299, typedOf: () => typed }).rows);
assert.match(dealt(null), /"worked":5350,"xp":1299,"held":true/u, "held at the limit");
assert.match(dealt(typedGain("4,000")), /"xp":4000,"held":false,"typed":true/u, "unless a hand says otherwise");
assert.equal(typedGain(" "), null, "a blank field is no figure");
assert.ok(Math.floor(beforeBonus({ xp: 1299, bonus: 7 }) * 1.07) <= 1299, "the system's own percentage never carries a held gain past it");

console.log("test-xp-shares: OK (full, own terms, imported share, not imported, mercenaries, sheet category, non-persons, dead, rounding, treasure kind)");
