/**
 * A person a page prints in full, read into the official sheet's boxes
 * (`character-binding.mjs`). Every line and name here is invented: no PDFs, no
 * Foundry. The suite reads the boxes through the sheet import's own plan
 * (`buildPlan`), so a box this binding fills is one the sheet import reads.
 */
import assert from "node:assert/strict";
import { parseStatline, parseWriteup } from "../../scripts/importer/executor.mjs";
import { stripBookText } from "../../scripts/importer/prose.mjs";
import { buildPlan } from "../../scripts/character-sheet/pdf/plan.mjs";
import { sheetValuesFromStatline, ownThrow, asPrintedBlock, playerOwned, classBehindQualifier, alternativesHeld, ownedChoice, AS_PRINTED_CLASS, ALIGN_WORD } from "../../scripts/importer/character-binding.mjs";
import { equipmentOf, keysOf } from "../../scripts/importer/transforms/person-equipment.mjs";
import { passed as n, testAsync as t } from "../suite.mjs";

const LINE
  = "Lampwright 5; Str 14, Int 9, Wis 10, Dex 12, Con 13, Cha 11; MV 90’, AC 6 (scale +1 & buckler), HD 5, hp 23, #AT 1, Dmg 1d8+2 (glaive) or 1d6 (sling or glaive), Save L5, ML +3, AL L, XP 300; Proficiencies: Kiln Lore, Ropecraft 2, Steady Hand (glaive); Equipment: oilskin coat, 3 candles, 12gp, 1,200sp";

/** @type {(plan: {gear: {place: string, qty: number, name: string}[]}) => string[]} */
const gearOf = (plan) => plan.gear.map(({ place, qty, name }) => `${place} ${qty} ${name}`);

/* ---------------- the boxes ---------------- */

await t("the class, level, alignment, scores and hit points go to their boxes", () => {
  const plan = buildPlan(sheetValuesFromStatline(parseStatline(LINE)).values);
  assert.deepEqual([plan.className, plan.level, plan.alignment, plan.hp.value, plan.hp.max, plan.move.exploration], ["Lampwright", 5, "Lawful", 23, 23, 90]);
  assert.deepEqual(plan.scores, { str: 14, int: 9, wis: 10, dex: 12, con: 13, cha: 11 });
  assert.equal(plan.ac.shield, 6, "the printed AC is the total, the box the sheet keeps it in");
});

await t("the throw is the person's own, without the bonus its weapon carries", () => {
  assert.deepEqual(["flail +2 9+", "flail 9+"].map((text) => ownThrow({ text, throw: 9 })), [{ "attack.0": "11" }, {}]);
});

await t("the line's XP and save code are not written", () => {
  const plan = buildPlan(sheetValuesFromStatline(parseStatline(LINE)).values);
  assert.equal(plan.xp, null, "the line's XP is what defeating the person is worth");
  assert.ok(Object.values(plan.saves).every((v) => v === null), "the class derives the saves");
});

await t("proficiencies keep their pick and rank", () => {
  const plan = buildPlan(sheetValuesFromStatline(parseStatline(LINE)).values);
  assert.deepEqual(plan.abilities.map(({ name, selection, rank }) => [name, selection, rank]), [["Kiln Lore", null, 1], ["Ropecraft", null, 2], ["Steady Hand", "glaive", 1]]);
});

await t("the armour and the equipment are worn, and the coin goes to the coin boxes", () => {
  const plan = buildPlan(sheetValuesFromStatline(parseStatline(LINE)).values);
  assert.deepEqual(gearOf(plan), ["worn 1 scale +1", "worn 1 buckler", "worn 1 oilskin coat", "worn 3 candles"]);
  assert.deepEqual([plan.coins.gp.count, plan.coins.sp.count, plan.coins.cp.count], [12, 1200, null]);
});

await t("every weapon the damage brackets name goes to the weapons table, once", () => {
  const plan = buildPlan(sheetValuesFromStatline(parseStatline(LINE)).values);
  assert.deepEqual(plan.weapons.map((w) => w.name), ["glaive", "sling"]);
  assert.ok(plan.weapons.every((w) => w.damage === null), "the printed damage carries the bonuses, so it is not a weapon's dice");
});

await t("morale is handed back, not boxed", () => {
  assert.equal(sheetValuesFromStatline(parseStatline(LINE)).morale, 3);
  assert.equal(sheetValuesFromStatline(parseStatline("MV 90’, AC 4, HD 2, hp 9, #AT 1, D 1d6, ML N/A")).morale, null);
});

await t("a caster's slots and repertoire land by level", () => {
  const line = "Lampwright 4; Str 9, Int 15, Wis 11, Dex 12, Con 10, Cha 8; MV 90’, AC 0, HD 4, hp 9, #AT 1, D 1d4; Spells: 2 1st, 1 2nd; Repertoire: 1st-glimmer, brass hand, 2ndfog lamp; 3rd-ember wheel";
  const plan = buildPlan(sheetValuesFromStatline(parseStatline(line)).values);
  assert.equal(plan.spells.perDay[1], 2);
  assert.equal(plan.spells.perDay[2], 1);
  assert.deepEqual(plan.spells.known, [
    { level: 1, name: "glimmer" },
    { level: 1, name: "brass hand" },
    { level: 2, name: "fog lamp" },
    { level: 3, name: "ember wheel" },
  ]);
});

await t("a line with no class and a normal person's save is a 0th-level person: no class box, level 0", () => {
  const { values } = sheetValuesFromStatline(parseStatline("MV 120’, AC 0, HD 1-1, hp 3, #AT 1, Dmg 1d4 (knife), Save NM, ML -1, AL N, XP 5"));
  assert.equal(values.class, undefined);
  assert.equal(values.level, "0");
  assert.equal(values["weapon.0.name"], "knife");
});

/* ---------------- renaming ---------------- */

await t("every class, proficiency and spell name passes through rename, by kind", () => {
  const seen = [];
  const rename = (kind, name) => {
    seen.push(kind);
    return `${kind}:${name}`;
  };
  const line = "Lampwright 4; MV 90’, AC 0, HD 4, hp 9, #AT 1, D 1d4; Repertoire: 1st-glimmer; Proficiencies: Ropecraft 2, Steady Hand (glaive)";
  const plan = buildPlan(sheetValuesFromStatline(parseStatline(line), { rename }).values);
  assert.equal(plan.className, "class:Lampwright");
  assert.deepEqual(plan.abilities.map(({ name, selection, rank }) => [name, selection, rank]), [
    ["proficiency:Ropecraft", null, 2],
    ["proficiency:Steady Hand", "glaive", 1],
  ]);
  assert.deepEqual(plan.spells.known, [{ level: 1, name: "spell:glimmer" }]);
  assert.deepEqual([...new Set(seen)].sort(), ["class", "proficiency", "spell"]);
});

/* ---------------- a spellbook in the equipment ---------------- */

const BOOK_LINE = "Lampwright 3; MV 90’, AC 0, HD 3, hp 9, #AT 1, D 1d4; Repertoire: 1st-glimmerward; Equipment: oilskin coat, Tallow spellbook (with Glimmerward, Fogstep, Tallow Sight), 3 candles";
const LEVELS = { "glimmerward": 1, "fogstep": 1, "tallow sight": 2 };
const bookOpts = {
  bookSpells: (piece) => (/spellbook \(with (.+)\)$/i.exec(piece)?.[1] ?? "").split(/,\s*/).filter(Boolean),
  spellLevel: (name) => LEVELS[name.toLowerCase()] ?? null,
};

await t("a book's spells land at their levels, after what the repertoire named", () => {
  const { values, unplaced } = sheetValuesFromStatline(parseStatline(BOOK_LINE), bookOpts);
  assert.equal(values["spell.1.0"], "glimmerward");
  assert.equal(values["spell.1.1"], "Fogstep", "the next free row of its level");
  assert.equal(values["spell.2.0"], "Tallow Sight");
  assert.deepEqual(unplaced, []);
});

await t("a spell the repertoire already placed is not written twice", () => {
  const { values } = sheetValuesFromStatline(parseStatline(BOOK_LINE), bookOpts);
  assert.equal(Object.values(values).filter((v) => /^glimmerward$/i.test(v)).length, 1);
});

await t("a spell with no level is handed back, never placed", () => {
  const { values, unplaced } = sheetValuesFromStatline(parseStatline(BOOK_LINE), { ...bookOpts, spellLevel: (n) => (/fog/i.test(n) ? null : LEVELS[n.toLowerCase()] ?? null) });
  assert.deepEqual(unplaced, [{ kind: "spell", name: "Fogstep" }]);
  assert.ok(!Object.values(values).includes("Fogstep"));
});

await t("a book's names go through rename, and the piece stays whole in the gear", () => {
  const rename = (kind, name) => (kind === "spell" ? `lib ${name}` : name);
  const { values } = sheetValuesFromStatline(parseStatline(BOOK_LINE), { ...bookOpts, rename, spellLevel: () => 3 });
  assert.equal(values["spell.1.0"], "lib glimmerward", "the repertoire's, renamed");
  assert.deepEqual([values["spell.3.0"], values["spell.3.1"], values["spell.3.2"]], ["lib Fogstep", "lib Tallow Sight", undefined], "its name matches the renamed repertoire spell, so it is not placed again");
  assert.ok(values["gear.worn.list"].split("\n").includes("Tallow spellbook (with Glimmerward, Fogstep, Tallow Sight)"));
});

await t("a thing stated in a bag goes in it with its count, the coin to its boxes, and a bag the sheet lacks is refused", () => {
  const text = "Equipment: rucksack with 2 jars of wax and 30sp, pouch with pair of keys (to Loft 2 and Cellar 3)";
  const stated = (/** @type {string} */ bag) => equipmentOf({ entry: { equipment: { spans: [[11, 19], [25, 38, "backpack"], [43, 47], [49, 54], [60, 97, bag]] } }, sl: { text } });
  const plan = buildPlan(sheetValuesFromStatline({ equipment: text }, { equipment: stated("pouch") }).values);
  assert.deepEqual(gearOf(plan), ["worn 1 rucksack", "worn 1 pouch", "backpack 2 jars of wax", "pouch 1 pair of keys (to Loft 2 and Cellar 3)"]);
  assert.deepEqual([plan.coins.sp.count, stated("boot")], [30, null]);
  assert.deepEqual([keysOf({ equipment: { spans: [], keys: [4, 9] } }, stated("pouch")), keysOf({ equipment: { spans: [], keys: [4] } }, null), keysOf({}, stated("pouch"))], [["pair of keys (to Loft 2 and Cellar 3)"], [], []], "the pieces an entry marks as keys, and none where the list does not read");
});

await t("each equipment piece is asked once", () => {
  const asked = [];
  sheetValuesFromStatline(parseStatline(BOOK_LINE), { bookSpells: (p) => (asked.push(p), []) });
  assert.deepEqual(asked, ["oilskin coat", "Tallow spellbook (with Glimmerward, Fogstep, Tallow Sight)", "3 candles"]);
});

await t("with the options left off the output is what it was", () => {
  const base = sheetValuesFromStatline(parseStatline(BOOK_LINE));
  assert.deepEqual(sheetValuesFromStatline(parseStatline(BOOK_LINE), { bookSpells: () => [], spellLevel: () => 1 }), base);
  assert.equal(Object.keys(base.values).filter((k) => k.startsWith("spell.")).length, 1);
});

/* ---------------- what the sheet has no row for ---------------- */

await t("names past the sheet's last row are handed back, never dropped", () => {
  const profs = Array.from({ length: 22 }, (_, i) => `Craft ${String.fromCharCode(65 + i)}`).join(", ");
  const { values, unplaced } = sheetValuesFromStatline(parseStatline(`MV 90’, AC 0, HD 4, hp 9, #AT 1, D 1d4; Proficiencies: ${profs}`));
  assert.equal(Object.keys(values).filter((k) => /Prof\.\d+\.name$/.test(k)).length, 20);
  assert.deepEqual(unplaced.map((u) => u.kind), ["proficiency", "proficiency"]);
});

/* ---------------- the block ---------------- */

const WORDS = { heading: "As printed", differs: (d) => `${d.sheet} / ${d.inForce}` };

await t("the block carries the line, the differences and the rows", () => {
  const html = asPrintedBlock(
    { id: "zz.npc1", statline: "AC 6 <scale>", differences: [{ label: "Attack throw", sheet: "9+", inForce: "8+" }], rows: [{ label: "Spell", text: "ember wheel" }] },
    WORDS,
  );
  assert.ok(html.startsWith(`<div data-acks-entry="zz.npc1" class="${AS_PRINTED_CLASS}">`));
  assert.ok(html.includes("<p>AC 6 &lt;scale&gt;</p>"), "the line is text, never markup");
  assert.ok(html.includes("<p><strong>Attack throw:</strong> 9+ / 8+</p>"));
  assert.ok(html.includes("<p><strong>Spell:</strong> ember wheel</p>"));
});

await t("the block holds one line for the printed line, then one per difference and one per row", () => {
  const html = asPrintedBlock(
    {
      id: "zz.npc2",
      statline: "AC 6",
      differences: [{ label: "Attack throw", sheet: "9+", inForce: "8+" }, { label: "Saving throw", sheet: "7+", inForce: "6+" }],
      rows: [{ label: "Spell", text: "ember wheel" }, { label: "Class", text: "Lampwright" }, { label: "Proficiency", text: "Kiln Lore" }],
    },
    WORDS,
  );
  assert.equal((html.match(/<p>/g) ?? []).length, 1 + 2 + 3);
  assert.equal((html.match(new RegExp(AS_PRINTED_CLASS, "g")) ?? []).length, 1, "one stamped block");
});

await t("an alignment letter reads as the system's word", () => {
  assert.deepEqual(Object.entries(ALIGN_WORD), [["L", "Lawful"], ["N", "Neutral"], ["C", "Chaotic"]]);
  const plan = buildPlan(sheetValuesFromStatline(parseStatline("Lampwright 1; MV 90’, AC 0, HD 1, hp 4, #AT 1, D 1d4, ML 0, AL C")).values);
  assert.equal(plan.alignment, "Chaotic");
});

await t("the block is the import's own writing, which a rebuild strips", () => {
  const html = `<p>The Judge's note.</p>${asPrintedBlock({ id: "zz.npc1", statline: "AC 6" }, WORDS)}`;
  assert.equal(stripBookText(html).trim(), "<p>The Judge's note.</p>");
});

await t("nothing to say is no block", () => {
  assert.equal(asPrintedBlock({ id: "zz.npc1" }, WORDS), "");
});

/* ---------------- who owns it ---------------- */

await t("a player's ownership is what protects a character; a Judge's is not", () => {
  const OWNER = 3;
  const isPlayer = (id) => id === "player1";
  assert.equal(playerOwned({ default: 0, judge1: 3 }, { isPlayer, owner: OWNER }), false);
  assert.equal(playerOwned({ default: 0, judge1: 3, player1: 3 }, { isPlayer, owner: OWNER }), true);
  assert.equal(playerOwned({ default: 0, player1: 2 }, { isPlayer, owner: OWNER }), false, "observer or limited is not ownership");
  assert.equal(playerOwned({ default: 3 }, { isPlayer, owner: OWNER }), true, "everyone owning it includes every player");
  assert.equal(playerOwned(undefined, { isPlayer, owner: OWNER }), false);
});

/* ---------------- a write-up ---------------- */

const WRITEUP
  = "Lampwright 5 STR 14 INT 9 WIS 10 DEX 12 CON 13 CHA 11 HP: 23 AC: 6 Attack: Claw/Claw at 7+ Damage: 1d3/1d3 Class Proficiencies: Kiln Lore, Ropecraft (11+) General Proficiencies: Adventuring, Steady Hand (glaive) Inventory: oilskin coat, 3 candles, 1,200 gp (banked)";

await t("a write-up's proficiencies fill the rows of their own kind, with their throws", () => {
  const plan = buildPlan(sheetValuesFromStatline(parseWriteup(WRITEUP)).values);
  assert.deepEqual(
    plan.abilities.map(({ kind, name, selection, throwText }) => [kind, name, selection, throwText]),
    [
      ["class", "Kiln Lore", null, ""],
      ["class", "Ropecraft", null, "11+"],
      ["general", "Adventuring", null, ""],
      ["general", "Steady Hand", "glaive", ""],
    ],
  );
  assert.equal(plan.attack[0], 7);
  assert.deepEqual(plan.weapons, [], "an attack routine is not a weapon");
});

await t("a coin with a closing note is still coin", () => {
  const plan = buildPlan(sheetValuesFromStatline(parseWriteup(WRITEUP)).values);
  assert.equal(plan.coins.gp.count, 1200);
  assert.deepEqual(gearOf(plan), ["worn 1 oilskin coat", "worn 3 candles"]);
});

/* ---------------- a class behind a qualifier ---------------- */

await t("a class printed behind a qualifier is the library class its trailing words name", () => {
  const library = ["Lampwright", "Kiln Warden"].map((name) => ({ name }));
  const matchClass = (name) => library.find((c) => c.name.toLowerCase() === name.toLowerCase()) ?? null;
  assert.equal(classBehindQualifier("Ashen Lampwright", matchClass), "Lampwright");
  assert.equal(classBehindQualifier("Old Kiln Warden", matchClass), "Kiln Warden", "the longest run of trailing words wins");
  assert.equal(classBehindQualifier("Ashen Old Kiln Warden", matchClass), "Kiln Warden");
  assert.equal(classBehindQualifier("Lampwright", matchClass), null, "the whole name is the caller's to match");
  assert.equal(classBehindQualifier("Ashen Tinker", matchClass), null);
  assert.equal(classBehindQualifier("", matchClass), null);
});

/* ---------------- a two-spell rename ---------------- */

/** `held` over an invented library, answering a name case-insensitively. */
const holding = (...names) => (name) => names.some((s) => s.toLowerCase() === name.toLowerCase());

await t("a rename to two spells carries the shared trailing words to the first, and what is held of them is what answers", () => {
  assert.deepEqual(alternativesHeld("Glimmer or Hush Ward", holding("Glimmer Ward", "Hush Ward")), ["Glimmer Ward", "Hush Ward"]);
  assert.deepEqual(alternativesHeld("Glimmer or Hush Ward", holding("Glimmer Ward")), ["Glimmer Ward"]);
  assert.deepEqual(alternativesHeld("Glimmer or Hush Ward", holding("Hush Ward")), ["Hush Ward"]);
  assert.deepEqual(alternativesHeld("Glimmer or Hush Ward", holding("Lantern Ward")), []);
});

await t("an alternative held as written has nothing carried to it", () => {
  const asked = [];
  const held = (name) => (asked.push(name), holding("Glimmer", "Hush Ward")(name));
  assert.deepEqual(alternativesHeld("Glimmer or Hush Ward", held), ["Glimmer", "Hush Ward"]);
  assert.ok(!asked.includes("Glimmer Ward"), "a name answered as written is not retried with the tail");
});

await t("the longest run of trailing words is tried first", () => {
  assert.deepEqual(alternativesHeld("Glimmer or Hush Tallow Ward", holding("Glimmer Tallow Ward", "Glimmer Ward", "Hush Tallow Ward")), ["Glimmer Tallow Ward", "Hush Tallow Ward"]);
  assert.deepEqual(alternativesHeld("Glimmer or Hush Tallow Ward", holding("Glimmer Ward", "Hush Tallow Ward")), ["Glimmer Ward", "Hush Tallow Ward"], "a shorter run answers where the longer is absent");
});

await t("a completion the library lacks is not accepted", () => {
  assert.deepEqual(alternativesHeld("Glimmer or Hush Tallow Ward", holding("Glimmer Lantern Ward")), []);
});

await t("a name with no 'or' is answered as written or not at all", () => {
  assert.deepEqual(alternativesHeld("Hush Ward", holding("Hush Ward")), ["Hush Ward"]);
  assert.deepEqual(alternativesHeld("Hush Ward", holding("Glimmer Ward")), []);
  assert.deepEqual(alternativesHeld("", holding("Glimmer Ward")), []);
});

await t("three alternatives each take the tail of the last", () => {
  assert.deepEqual(alternativesHeld("Glimmer or Mantle or Hush Ward", holding("Glimmer Ward", "Mantle Ward", "Hush Ward")), ["Glimmer Ward", "Mantle Ward", "Hush Ward"]);
});

await t("a candidate the character already holds is the Judge's choice; none or both held leave it open", () => {
  assert.equal(ownedChoice(["Glimmer Ward", "Hush Ward"], holding("Hush Ward")), "Hush Ward");
  assert.equal(ownedChoice(["Glimmer Ward", "Hush Ward"], holding("Glimmer Ward")), "Glimmer Ward");
  assert.equal(ownedChoice(["Glimmer Ward", "Hush Ward"], holding("Lantern Ward")), null);
  assert.equal(ownedChoice(["Glimmer Ward", "Hush Ward"], holding("Glimmer Ward", "Hush Ward")), null);
});

console.log(`\ncharacter-binding: ${n} checks OK`);
