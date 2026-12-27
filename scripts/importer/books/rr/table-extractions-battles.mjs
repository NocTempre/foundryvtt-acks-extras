// @ts-check
/**
 * The Revised Rulebook's table extraction map for the `battles` document: what a
 * unit is worth in battle, the throws of a battle turn, what breaks an army and
 * what is left when it ends (RR pp. 461-471). Geometry and anchors only: every
 * rating, target, modifier, share and die is read from the Judge's own copy at
 * import (docs/importer/PIPELINE.md), and `transforms/battles.mjs` lays them
 * out. A file here never imports another book's folder or `table-extractions.mjs`.
 */

/**
 * A generic run of label claims: each spec takes the next row whose label zone holds text.
 * @param {{count: number}} run
 */
const lines = ({ count }) => Array.from({ length: count }, (_, i) => ({ key: `row${i + 1}`, labelRe: "\\S", labelPattern: "labelText", optional: true }));

/** What every grid shares: small capitals and split runs joined, and a header the locator need not name exactly. */
const GRID = { shape: "gridRows", locateBare: true, smallCaps: 2, labelGap: 1, joinGap: 1 };

/** A cell read as it is printed. */
const cell = (/** @type {string} */ key, /** @type {{x: number, w: number}} */ { x, w }) => ({ key, x, w, pattern: "raw", row: true });

/** What the section's sentences share. */
const PROSE = { shape: "proseValues", locateBare: true };
const read = (/** @type {string} */ take) => (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take });
const int = read("int");
const num = read("num");
const word = read("wordInt");
const share = read("fractionWord");
const printed = read("printed");

/** Where each people's column of ratings stands. */
const PEOPLES = Object.freeze({ human: 175, dwarf: 212, elf: 244, kobold: 277, goblin: 316, orc: 349, hobgoblin: 383, gnoll: 415, lizardman: 461, bugbear: 508, ogre: 546 });

/** The Revised Rulebook's contribution for `battles`, `{docId: {pages, tables}}`. */
export const battleExtractions = {
  battles: {
    pages: "RR 127, 294, 430, 435-436, 463-471",
    tables: {
      ratingGrid: {
        ...GRID,
        printedPage: 463,
        locate: "Battle Rating",
        column: { xMin: 68, xMax: 592, yMin: 99, yMax: 304 },
        labelMaxX: 172,
        rows: lines({ count: 18 }),
        cellColumns: Object.entries(PEOPLES).map(([key, x]) => cell(key, { x, w: 26 })),
      },
      abilityProse: { ...PROSE, printedPage: 463, locate: "Strategic Ability of Commanders", values: [
        int("goodAt", "at strategic ability \\+(\\d+) or better, each unit.s br is increased"),
        num("goodBr", "or better, each unit.s br is increased by (\\d+\\.\\d+)"),
        int("greatAt", "increased by \\d+\\.\\d+\\. at strategic ability \\+(\\d+)"),
        num("greatBr", "increased by \\d+\\.\\d+\\. at strategic ability \\+\\d+ or better, each unit.s br is increased by (\\d+\\.\\d+)"),
      ] },
      scaleProse: { ...PROSE, printedPage: 463, locate: "Strategic Ability of Commanders", values: [int("unitsLeast", "if both armies have at least (\\d+) units")] },
      rangeProse: { ...PROSE, printedPage: 127, locate: "Short/Medium/Long indicates", values: [int("missileMedium", "attacks at medium range suffer an? \\D?(\\d+) penalty")] },
      moveProse: { ...PROSE, printedPage: 294, locate: "Withdraw:", values: [share("withdrawShare", "from engaging enemies at up to (\\w+) combat speed")] },
      throwProse: { ...PROSE, printedPage: 464, locate: "Fighting the Battle", values: [
        int("missile", "battle rating of the missile units? that remain in the zone\\. the target value for the attack throws is (\\d+)"),
        int("melee", "battle rating of the non-missile units? that remain in the zone\\. the target value for the attack throws is (\\d+)"),
      ] },
      unitProse: { ...PROSE, printedPage: 435, locate: "Units", values: [
        int("unitMen", "may have up to (\\d+) man-sized creatures"),
        int("unitLarge", "man-sized creatures, (\\d+) large"),
        int("unitGigantic", "huge creatures, (\\d+) gigantic"),
      ] },
      officerProse: { ...PROSE, printedPage: 435, locate: "Officer Characteristics", values: [
        int("leadershipMost", "maximum leadership ability is (\\d+)"),
        int("leadershipBase", "calculate leadership ability as (\\d+) \\+ \\d+ per"),
        int("leadershipPer", "calculate leadership ability as \\d+ \\+ \\d+ per (\\d+) hd"),
      ] },
      strategyProse: { ...PROSE, printedPage: 436, locate: "Strategic Ability:", values: [
        int("strategicLeast", "minimum strategic ability is -(\\d+)"),
        int("strategicMost", "maximum strategic ability is \\+(\\d+)"),
        int("strategicPer", "their strategic ability is \\d+ \\+ \\d+ per (\\d+) hd"),
      ] },
      calamityProse: { ...PROSE, printedPage: 430, locate: "routing from a battle", column: { xMax: 300 }, values: [
        int("calamityLost", "suffering (\\d+)% or greater casualties"),
        int("calamityMore", "at once, there is an? -(\\d+) penalty on the die roll per calamity"),
      ] },
      attackGrid: { ...GRID, printedPage: 465, locate: "Attack Throw Modifiers", column: { xMin: 72, xMax: 300, yMin: 415, yMax: 470 }, labelMaxX: 282, rows: lines({ count: 4 }), cellColumns: [cell("value", { x: 283, w: 16 })] },
      groundProse: { ...PROSE, printedPage: 465, locate: "Attack Throw Modifiers", values: [printed("ground", "advantageous terrain ([-–−]?\\d+)")] },
      reinforceProse: { ...PROSE, printedPage: 465, locate: "Reinforcement Phase", values: [
        int("open", "(\\d+)\\+ if the battle is in grasslands"),
        int("broken", "(\\d+)\\+ in barrens"),
        int("close", "(\\d+)\\+ in forest"),
        share("loose", "as having only (\\w+) their br"),
      ] },
      heroProse: { ...PROSE, printedPage: 466, locate: "Heroic Units", values: [word("classAbilities", "npcs as having (\\w+) special abilit"), word("casterAbilities", "or (\\w+) if they cast arcane"), int("heroPer", "(\\d+) × # of infantry"), num("heroRound", "round br to the nearest (\\d+\\.\\d+)")] },
      groupProse: { ...PROSE, printedPage: 466, locate: "Forays", values: [int("groups", "foes enter the foray in \\d+\\s*[-–−]\\s*(\\d+) separate groups")] },
      stakeGrid: { ...GRID, printedPage: 466, locate: "BR Staked", column: { xMin: 48, xMax: 298, yMin: 468, yMax: 548 }, labelMaxX: 90, rows: lines({ count: 7 }), cellColumns: [cell("name", { x: 100, w: 190 })] },
      distanceGrid: { ...GRID, printedPage: 466, locate: "Battlefield Encounter Distance", column: { xMin: 303, xMax: 560, yMin: 112, yMax: 303 }, labelMaxX: 406, rows: lines({ count: 17 }), cellColumns: [cell("missile", { x: 408, w: 60 }), cell("melee", { x: 470, w: 75 })] },
      breakProse: { ...PROSE, printedPage: 467, locate: "Morale Collapse", values: [printed("breakShare", "break point is always (\\d+/\\d+) of")] },
      moraleBands: { ...GRID, printedPage: 468, locate: "Unit Morale", column: { xMin: 72, xMax: 260, yMin: 181, yMax: 236 }, labelMaxX: 160, rows: lines({ count: 5 }), cellColumns: [cell("result", { x: 173, w: 80 })] },
      moraleGrid: { ...GRID, printedPage: 468, locate: "Morale Roll Modifiers", column: { xMin: 47, xMax: 560, yMin: 604, yMax: 740 }, labelMaxX: 395, rows: lines({ count: 12 }), cellColumns: [cell("value", { x: 398, w: 160 })] },
      steadyProse: { ...PROSE, printedPage: 468, locate: "Unit Morale", values: [int("waverFrom", "br will be halved from (\\d+) to \\d+ when attacking"), int("waverTo", "br will be halved from \\d+ to (\\d+) when attacking"), share("rally", "its br is increased by (\\w+) when attacking")] },
      pursuitGrid: { ...GRID, printedPage: 469, locate: "Pursuit Throw", column: { xMin: 72, xMax: 300, yMin: 358, yMax: 402 }, labelMaxX: 255, rows: lines({ count: 4 }), cellColumns: [cell("target", { x: 260, w: 30 })] },
      pursuitProse: { ...PROSE, printedPage: 469, locate: "Pursuit Throws", values: [
        int("unscreened", "add \\+(\\d+) to the pursuit throw if all"),
        int("perTurn", "cumulative [-–−](\\d+) penalty to subsequent pursuit"),
        int("always", "natural roll of (\\d+) always eliminates"),
      ] },
      casualtyProse: { ...PROSE, printedPage: 470, locate: "Casualties", values: [
        int("destroyedDead", "each unit that was destroyed, (\\d+)% of its troops"),
        int("routedDead", "each unit that was routed, (\\d+)% of its troops"),
        int("routedHurt", "each unit that was routed, \\d+% of its troops \\(rounded up\\) are crippled or dead, while another (\\d+)%"),
        int("deserted", "(\\d+)% of the victorious army.s routed"),
        int("taken", "(\\d+)% of a defeated army.s routed"),
        { key: "restWeeks", findRe: "return to their unit in (\\w+) weeks?", group: 1, take: "wordInt" },
        printed("winnerOfficer", "officers of the victorious army, apply a [^.]*?net modifier of ([-–−+]?\\d+)"),
        printed("loserOfficer", "officers of the defeated army, apply a [^.]*?net modifier of ([-–−+]?\\d+)"),
      ] },
      spoilsProse: { ...PROSE, printedPage: 471, locate: "Spoils of War", values: [
        { key: "wageMonths", findRe: "are equal to (\\w+) month", group: 1, take: "wordInt" },
        int("prisonerGp", "each prisoner captured is worth (\\d+)gp"),
        int("leaderShare", "(\\d+)% of the xp goes to the army.s leader"),
        int("troopXp", "receive (\\d+) × \\(enemy"),
      ] },
    },
  },
};
