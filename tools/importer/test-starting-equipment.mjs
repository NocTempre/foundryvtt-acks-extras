/**
 * A book's printed contents lifted into a template's spell list
 * (`liftBookSpells`), a class's path groups, its printed repertoire, and a
 * template option's slot block.
 *
 * No book text is reproduced. The names below are invented.
 */
import assert from "node:assert";
import { liftBookSpells, buildPaths, readTrainingCells, classRepertoireFor, templateOption } from "../../scripts/importer/importing.mjs";

let pass = 0;
const check = (label, cond) => { assert.ok(cond, label); pass++; };

/* --- A book's printed contents become the spell list ----------------------- */
const lifted = [{ name: "Ancient prayer book with loud bang, cold hearth, and quiet step", note: "" }];
const spells = liftBookSpells(lifted);
check("the spells come out of the book's name", spells.map((s) => s.name).join("|") === "Loud bang|Cold hearth|Quiet step");
check("and the book is left named as a book", lifted[0].name === "Ancient prayer book");
check("with the printed sentence kept on its note", /holds loud bang, cold hearth, and quiet step/.test(lifted[0].note));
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
check("but the sentence offering it survives", /one spell of character’s choice/.test(choice[0].note));
check("a book with no pick offers nothing", liftBookSpells([{ name: "Plain spellbook with hush", note: "" }]).some((s) => s.offer) === false);
check("a counted load is not a library", liftBookSpells([{ name: "satchel with 12 pebbles", note: "" }]).length === 0);

// The contents may sit inside the piece's closing bracket.
const bracketed = [{ name: "Tallow spellbook (with Glimmerward, Fogstep, and Tallow Sight)", note: "" }];
check("a bracketed book's spells are lifted", liftBookSpells(bracketed).map((s) => s.name).join("|") === "Glimmerward|Fogstep|Tallow Sight");
check("and the book is left named as a book", bracketed[0].name === "Tallow spellbook");
check("with the bracket's sentence kept on its note", /holds Glimmerward, Fogstep, and Tallow Sight/.test(bracketed[0].note));
check("a bracketed prayer book reads the same way", liftBookSpells([{ name: "Wax prayer book (with Fogstep)", note: "" }]).map((s) => s.name).join("|") === "Fogstep");
check("a counted load in a bracket is not a library", liftBookSpells([{ name: "Tallow spellbook (with 2 candles)", note: "" }]).length === 0);
check("a book bracket that does not open with 'with' is a note", liftBookSpells([{ name: "Tallow spellbook (blank)", note: "" }]).length === 0);
check("a bracket on something that is no book is a note", liftBookSpells([{ name: "oilskin coat (with hood)", note: "" }]).length === 0);

/* --- A class's PATH GROUPS --------------------------------------------------- */
//
// A spread whose training differs per variant prints a grid, not a sentence, so
// there is no paragraph to read. Each row becomes one option of a group, and a
// class's starting templates are a group of the same kind.
const GRID = [
  { label: "Region", key: "region", cells: { armour: "Armor Proficiencies", weapons: "Weapon Proficiencies", styles: "Fighting Style Proficiencies" } },
  { label: "Fenmark", key: "fenmark", cells: { armour: "Medium Light Very Light", weapons: "Mace, dagger, spear", styles: "Weapon and shield two-handed weapon" } },
  { label: "Tideholds", key: "tideholds", cells: { armour: "Light Very Light", weapons: "sling, short sword", styles: "dual weapon" } },
];
const groups = buildPaths(GRID, "Region", true);
check("the grid's own header line is not an option", groups[0].options.length === 2);
check("a variant group is built from the rows", groups[0].key === "region" && groups[0].options[0].label === "Fenmark");
check("a class's starting templates are a group too", groups[1].source === "templates" && groups[1].options.length === 0);
check("a class with no templates gets no templates group", buildPaths(GRID, "Region", false).length === 1);
check("a class with neither gets no groups at all", buildPaths([], "", false).length === 0);

// The armour column names every rung it permits, so the answer is the heaviest.
const north = readTrainingCells(GRID[1].cells);
check("the heaviest rung named is the answer", north.armour === "medium");
check("a lighter row is not dragged up by its neighbour", readTrainingCells(GRID[2].cells).armour === "light");
check("styles are read as the grant vocabulary", north.styles.join(",") === "twohanded,weaponshield");
check("weapons come through as names", north.weapons.includes("mace") && north.weapons.includes("spear"));
// PER-OPTION DATA STAYS ON THE OPTION. Every region here permits medium; the
// value is still written on each, so a custom path — or a printing that
// differs — has somewhere to say otherwise.
const same = buildPaths(
  [GRID[0], GRID[1], { ...GRID[1], label: "Elsewhere", key: "elsewhere" }],
  "Region",
  false,
);
check("a value every option shares is still written on each",
  same[0].options.every((o) => o.training.armour === "medium"));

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
