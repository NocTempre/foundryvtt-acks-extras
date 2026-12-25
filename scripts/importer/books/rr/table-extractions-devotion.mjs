// @ts-check
/**
 * The Revised Rulebook's table extraction map for the `devotion` document:
 * what a dungeon gives the caster who rules it (RR pp. 386-388), and what a
 * congregation gives a divine caster and what they may spend it on
 * (RR pp. 421-422). The worship of a domain by its morale is a table of its
 * own. Geometry and anchors only: every figure is read from the Judge's own
 * copy at import (docs/importer/PIPELINE.md).
 */

/** What the sections' sentences share. */
const PROSE = { shape: "proseValues", locateBare: true };
const int = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "int" });
const counted = (/** @type {string} */ key, /** @type {string} */ findRe, /** @type {Record<string, number>} */ words) => ({ key, findRe, group: 1, words });
const dice = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "dice" });

/** The Revised Rulebook's contribution for `devotion`, `{docId: {pages, tables}}`. */
export const devotionExtractions = {
  devotion: {
    pages: "RR 386-388, 421-422",
    tables: {
      enticeProse: { ...PROSE, printedPage: 386, locate: "Populating a Dungeon", values: [
        counted("lairTimes", "lair within the dungeon is (doubled|tripled)", { doubled: 2, tripled: 3 }),
      ] },
      attuneProse: { ...PROSE, printedPage: 387, locate: "Attuning to the Dungeon", values: [
        { key: "fullShare", findRe: "when (\\d+\\/\\d+) of the areas", group: 1, take: "printed" },
        int("walkFeet", "one hour per ([\\d,]+) square feet"),
        int("attuneFeet", "-\\d+ per ([\\d,]+) square feet"),
      ] },
      drawProse: { ...PROSE, printedPage: 388, locate: "Establishing Sovereignty", values: [
        int("aweTarget", "rolls (\\d+)\\+ on a reaction"),
        int("arcanePct", "power equal to (\\d+)% of the xp"),
      ] },
      flockProse: { ...PROSE, printedPage: 421, locate: "Congregations", values: [
        int("flockPer", "families \\((\\d+) congregants\\)"),
        int("flockFamilies", "per (\\d+) families \\(\\d+ congregants\\)"),
        int("flockGp", "congregants earns the caster (\\d+)gp"),
        int("callGp", "every full ([\\d,]+)gp value of proselytizing"),
        dice("callDice", "congregants equal to (\\d*d\\d+)"),
        dice("strayDice", "loses (\\d*d\\d+)"),
        int("strayPer", "congregants per ([\\d,]+)"),
      ] },
      altarProse: { ...PROSE, printedPage: 422, locate: "Consecrating Altar", column: { xMin: 40, xMax: 298 }, values: [
        int("altarDayGp", "one day per ([\\d,]+)gp of altar"),
        int("altarFeet", "will be ([\\d,]+) square feet"),
        int("altarGp", "square feet per ([\\d,]+)gp"),
      ] },
      blessingProse: { ...PROSE, printedPage: 422, locate: "Consecrating Fields", column: { xMin: 395, xMax: 560 }, values: [
        int("fieldFamilies", "\\d+ day per ([\\d,]+) peasant families"),
        int("fieldGp", "expend (\\d+)gp of divine power per family"),
      ] },
      sacredProse: { ...PROSE, printedPage: 422, locate: "Consecrating Ruler", column: { xMin: 300, xMax: 560 }, values: [
        int("fieldLandGp", "increases the land value by (\\d+)gp"),
        int("awryFace", "throw is an unmodified (\\d+), the consecration goes awry"),
        counted("rulerDays", "activity for (one|two|three) days?", { one: 1, two: 2, three: 3 }),
        int("rulerLevel", "caster of (\\d+)[^.]*? level or higher"),
        int("rulerMonths", "for the next (\\d+) game months"),
        int("rulerMorale", "base morale score by (\\d+) point"),
      ] },
    },
  },
};
