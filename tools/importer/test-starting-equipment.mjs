/**
 * A book's printed contents lifted into a template's spell list
 * (`liftBookSpells`), a class's path groups, its printed repertoire, and a
 * template option's slot block.
 *
 * No book text is reproduced. The names below are invented.
 */
import assert from "node:assert";
import { liftBookSpells, classRepertoireFor, templateOption } from "../../scripts/importer/importing.mjs";

let pass = 0;
const check = (label, cond) => { assert.ok(cond, label); pass++; };

/* --- A book's printed contents become the spell list ----------------------- */
const lifted = [{ name: "Ancient prayer book with loud bang, cold hearth, and quiet step", note: "" }];
const spells = liftBookSpells(lifted);
check("the spells come out of the book's name", spells.map((s) => s.name).join("|") === "Loud bang|Cold hearth|Quiet step");
check("and the book is left named as a book", lifted[0].name === "Ancient prayer book");
check("with the printed sentence kept on its note", lifted[0].note.includes("holds loud bang, cold hearth, and quiet step"));
const choice = [{ name: "Lacquered spellbook with dim lantern and one spell of character’s choice", note: "" }];
const picked = liftBookSpells(choice);
check("a pick is never minted as a spell", picked.filter((s) => !s.offer).map((s) => s.name).join("|") === "Dim lantern");
// The clause is never dropped: the player is owed a spell, and something on
// the character has to say so.
check("the pick rides as an OFFER instead of vanishing", picked.filter((s) => s.offer).length === 1);
const offer = picked.find((s) => s.offer);
check("the offer names no spell and points at the class's list", offer.name === "" && offer.uuid === "" && offer.choice.from === "spellList" && offer.choice.count === 1);
check("the offer carries a stable key, so a re-import mints one marker", typeof offer.choice.key === "string" && offer.choice.key.length > 0);
check("the same book read twice yields the same key", liftBookSpells([{ ...choice[0], name: "Lacquered spellbook with dim lantern and one spell of character’s choice", note: "" }]).find((s) => s.offer).choice.key === offer.choice.key);
check("but the sentence offering it survives", choice[0].note.includes("one spell of character’s choice"));
check("a book with no pick offers nothing", liftBookSpells([{ name: "Plain spellbook with hush", note: "" }]).some((s) => s.offer) === false);
check("a counted load is not a library", liftBookSpells([{ name: "satchel with 12 pebbles", note: "" }]).length === 0);

// The contents may sit inside the piece's closing bracket.
const bracketed = [{ name: "Tallow spellbook (with Glimmerward, Fogstep, and Tallow Sight)", note: "" }];
check("a bracketed book's spells are lifted", liftBookSpells(bracketed).map((s) => s.name).join("|") === "Glimmerward|Fogstep|Tallow Sight");
check("and the book is left named as a book", bracketed[0].name === "Tallow spellbook");
check("with the bracket's sentence kept on its note", bracketed[0].note.includes("holds Glimmerward, Fogstep, and Tallow Sight"));
check("a bracketed prayer book reads the same way", liftBookSpells([{ name: "Wax prayer book (with Fogstep)", note: "" }]).map((s) => s.name).join("|") === "Fogstep");
check("a counted load in a bracket is not a library", liftBookSpells([{ name: "Tallow spellbook (with 2 candles)", note: "" }]).length === 0);
check("a book bracket that does not open with 'with' is a note", liftBookSpells([{ name: "Tallow spellbook (blank)", note: "" }]).length === 0);
check("a bracket on something that is no book is a note", liftBookSpells([{ name: "oilskin coat (with hood)", note: "" }]).length === 0);

// --- a title's own "and" (every title below is invented) ---
const known = (n) => ["mend pot and pan", "quiet step"].includes(String(n).toLowerCase());
const owned = () => [{ name: "Worn spellbook with mend pot and pan, and quiet step", note: "" }];
check("an 'and' inside a known title does not split it",
  liftBookSpells(owned(), { known }).map((s) => s.name).join("|") === "Mend pot and pan|Quiet step");
check("without a title index every conjunction splits, as before", liftBookSpells(owned()).length === 3);

// --- a class's printed repertoire off the executed pages: one grid per header
// row, the printed number as the row label, a name column per level ---
const grid = (levels, ...rows) => ({
  rows: rows.map((names, i) => ({
    key: String(i + 1),
    label: String(i + 1),
    cells: Object.fromEntries(names.map((name, j) => [`L${levels[j]}`, name]).filter(([, name]) => name)),
  })),
});
const pages = {
  fields: {
    gadabout: { divineL12: grid([1, 2], ["quiet step", "loud bang"], ["mend pot and pan", ""]) },
    wayfarer: { divineL123: grid([1, 2, 3]) },
  },
};
const rep = classRepertoireFor(pages, "Gadabout");
check("a class's repertoire is read off its nested grid, a column per level, in printed order",
  rep.length === 2 && rep[0].level === 1 && rep[0].tradition === "divine" && rep[0].names.join("|") === "quiet step|mend pot and pan" && rep[1].level === 2 && rep[1].names.join("|") === "loud bang");
check("a class the pages do not print has none", classRepertoireFor(pages, "Mudlark").length === 0);
check("an empty grid is no list", classRepertoireFor(pages, "Wayfarer").length === 0);
check("a flat dotted field reads the same",
  classRepertoireFor({ fields: { "mudlark.divineL456": grid([4, 5, 6], ["dim lantern", "", ""]) } }, "Mudlark")[0].level === 4);
check("no pages, no repertoire", classRepertoireFor(null, "Mudlark").length === 0);

// The template binder: a row's spell column is the generated creature's slot
// block, and the prose's cast-as word rides beside the row's caster level.
{
  const ax = { key: "age", keyIsHd: false, budgetCol: null };
  const opts = { id: "t.probe", cite: "", sectionText: new Map() };
  const cast = templateOption(ax, { key: "adult", label: "Adult" }, { hitDice: "8", spells: "2 1 - - -", casterLevel: "4th" }, { ...opts, spellSource: "mage" });
  check("a spell column becomes the option's slot block",
    cast.merge.spells?.enabled === true && cast.merge.spells[1]?.max === 2 && cast.merge.spells[2]?.max === 1 && cast.merge.spells[3]?.max === 0);
  check("the cast-as word and the caster level ride on the option's flags",
    cast.flags["acks-extras"]?.extras?.spellcasting?.class === "Mage" && cast.flags["acks-extras"].extras.spellcasting.level === 4);
  const mute = templateOption(ax, { key: "young", label: "Young" }, { hitDice: "4", spells: "- - - - -" }, { ...opts, spellSource: "mage" });
  check("a row printing no slots neither enables the block nor flags a caster", !mute.merge.spells?.enabled && !mute.flags["acks-extras"]?.extras?.spellcasting);
  const noWord = templateOption(ax, { key: "adult", label: "Adult" }, { hitDice: "8", spells: "1 - - - -" }, opts);
  check("slots without a cast-as word keep the block and flag nothing", noWord.merge.spells?.enabled === true && !noWord.flags["acks-extras"]?.extras?.spellcasting);
}
console.log(`test-starting-equipment: all ${pass} checks passed`);
