/**
 * `trapTiers` — cutting a printed trap's passage into the trap and its six
 * levels.
 *
 * What this pins is the SPLITTING: where the description ends, where each level
 * begins, and what happens to a passage the rule does not fit. What a level then
 * MEANS — save or attack, which save, how far it reaches — is deliberately not
 * read here and is not tested here, because the binding does not guess it.
 *
 * No book text is reproduced. The passages below are shaped like the printed
 * ones — same ordinals, same colon, same flow into one paragraph — with
 * invented effects.
 */
import { trapTiers } from "../../scripts/importer/transforms/trap-records.mjs";
import { holds as check, passed as pass } from "../suite.mjs";

/* The shape the executor hands over: block 0 the description, block 1 the
   whole tier run, exactly as the two `text` paragraphs materialize. */
const BLOCKS = [
  "A contrivance is rigged above the door. Each creature nearby must make a saving throw.",
  " 1st level: The contrivance deals 1d6  damage."
  + " 2nd level: The contrivance deals 3d6  damage."
  + " 3rd level: The contrivance deals 5d6  damage."
  + " 4th level: The contrivance deals 7d6  damage."
  + " 5th level: The contrivance deals 9d6  damage and knocks prone."
  + " 6th level: The contrivance deals 11d6+11  damage and knocks prone.",
];

const { description, levels } = trapTiers(BLOCKS, [15, 22, 29, 36, 43, 53]);

check("the description keeps only what precedes the first level", description.includes("contrivance is rigged"));
check("the description does not swallow the first level", !description.includes("1st level"));
check("six rows, always", levels.length === 6);
check("each level keeps its own sentence", levels[4].text.includes("knocks prone") && !levels[0].text.includes("knocks prone"));
check("a level's text does not carry its own marker", !levels[1].text.includes("2nd level"));
check("damage is read per level", levels[0].damageFormula === "1d6" && levels[2].damageFormula === "5d6");
check("a signed die keeps its modifier, without the spaces", levels[5].damageFormula === "11d6+11");

/* A passage with no tiers at all: nothing invented, nothing dropped. */
const plain = trapTiers(["A pit is dug and covered over."]);
check("an untiered passage stays whole as the description", plain.description === "A pit is dug and covered over.");
check("an untiered passage still yields six empty rows", plain.levels.length === 6 && plain.levels[0].text === "");

/* The tiers arrive split across blocks when a column turn interrupts them —
   Portcullis prints that way, its run continuing at the top of column two. */
const across = trapTiers([
  "A weight is suspended overhead.",
  " 1st level: It deals 1d4  damage.",
  " 2nd level: It deals 2d4  damage.",
], [5, 11]);
check("a run broken by a column turn still splits", across.levels[1].text.includes("2d4"));
check("the description survives the join", across.description === "A weight is suspended overhead.");

/* Levels the book skips stay empty rather than shifting the ones it prints. */
const sparse = trapTiers(["A snare.", " 1st level: It deals 1d2  damage. 4th level: It deals 4d2  damage."], [2, 8]);
check("a stated level lands on its own row", sparse.levels[3].damageFormula === "4d2");
check("the levels between stay empty", sparse.levels[1].text === "" && sparse.levels[2].text === "");

/* A level printed twice is a reprint correcting itself, not two half-rules. */
const twice = trapTiers(["A dart.", " 1st level: It deals 1d3  damage. 1st level: It deals 2d3  damage."], [2, 8]);
check("a repeated level takes the last word", twice.levels[0].damageFormula === "2d3");

/* A printing whose words stand elsewhere is not cut at all: no sentence lands on a level it was not printed for. */
const shifted = trapTiers(["A long snare.", " 1st level: It deals 1d2  damage."], [2]);
check("a stated place that prints no marker leaves the whole passage as the description", !shifted.read && shifted.description.endsWith("damage.") && shifted.levels.every((l) => l.text === ""));

/* Degenerate input must not throw: the executor returns nothing for a book the
   seat has not connected, and the binding still has to build a document. */
check("no blocks yields six empty rows", trapTiers([]).levels.length === 6);
check("empty blocks yield an empty description", trapTiers([]).description === "");
check("a level outside 1-6 is ignored rather than written off the end", trapTiers([
  "A thing.", " 7th level: It deals 9d9  damage.",
], [2]).levels.every((l) => l.text === ""));

console.log(`test-trap-tiers: all ${pass} checks passed`);
