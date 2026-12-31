// @ts-check
/** A Hit Dice rating read from what a page prints, and printed again. Pure. */
import { unitNamed } from "../lib/placed-values.mjs";
import { printedText } from "../lib/words.mjs";

/** @typedef {{count: number, bonus: number|null}} Rating */
/** @typedef {Rating & {asterisks: number|null}} PrintedRating */

/** How many thirds a whole has. */
const THIRDS = 3;

/**
 * The fractions the books set as single glyphs.
 * @type {Readonly<Record<string, number|undefined>>}
 */
const VULGAR = { "½": 0.5, "¼": 0.25, "⅓": 1 / THIRDS, "¾": 0.75, "⅛": 0.125 };

/** The special-ability marks, which may sit before or after a hit-point aside. */
const MARKS = String.raw`\s*(?<before>\**)\s*(?:\([^)]*\))?\s*(?<after>\**)`;
const GLYPH = new RegExp(`^(?<glyph>[½¼⅓¾⅛])${MARKS}`, "u");
const FRACTION = new RegExp(String.raw`^(?<over>\d+)\s*/\s*(?<under>\d+)${MARKS}`, "u");
const ONE_DIE = new RegExp(String.raw`^1\s*d\s*(?<faces>\d+)\s*\p{L}*${MARKS}`, "iu");
const POINTS = new RegExp(String.raw`^(?<points>\d+)\s*(?<unit>\p{L}+)${MARKS}`, "u");
const DICE = new RegExp(String.raw`^(?<dice>\d+)(?:\s*(?<sign>[+\-–])\s*(?<more>\d+))?${MARKS}`, "u");

/** The die a Hit Die is, its average, and the least of one a rating stands for. */
const HIT_DIE = 8;
const HIT_DIE_AVERAGE = 4.5;
const LEAST = 0.125;

/**
 * The dice a creature too slight for a whole one prints, as a fraction of one; null for any other text.
 * @param {string} s
 * @returns {{count: number, marks: Record<string, string|undefined>}|null}
 */
function lessThanOne(s) {
  const glyph = GLYPH.exec(s)?.groups;
  if (glyph) return { count: VULGAR[glyph["glyph"] ?? ""] ?? 0, marks: glyph };
  const fraction = FRACTION.exec(s)?.groups;
  if (fraction) return { count: Number(fraction["over"]) / Number(fraction["under"]), marks: fraction };
  const die = ONE_DIE.exec(s)?.groups;
  if (die) return { count: Math.min(1, Number(die["faces"]) / HIT_DIE), marks: die };
  const points = POINTS.exec(s)?.groups;
  if (points && unitNamed(points["unit"]) === "hitPoints") return { count: Math.min(1, Math.max(LEAST, Number(points["points"]) / HIT_DIE_AVERAGE)), marks: points };
  return null;
}

/**
 * A printed Hit Dice rating as `{count, bonus, asterisks}`, or null when the
 * text leads with no rating. Reads whole dice with an optional signed bonus; a
 * fraction of one die as a glyph or a slash, with or without a hit-point
 * aside; and a creature too slight to rate, which prints its hit die or hit
 * points instead, read as the fraction of a d8 that stands for, never above
 * one. Asterisks are the special-ability marks. A bonus absent is null, so a
 * consumer can tell "none printed" from zero; the same for the marks. A range
 * ("7-9", "7–9", "3* to 5*") reads as its low end with no bonus.
 * @param {unknown} text
 * @returns {PrintedRating|null}
 */
export function parseHitDice(text) {
  const s = printedText(text).trim();
  const slight = lessThanOne(s);
  const whole = slight ? null : DICE.exec(s)?.groups;
  const marks = slight?.marks ?? whole;
  if (!marks) return null;
  const asterisks = `${marks["before"] ?? ""}${marks["after"] ?? ""}`.length || null;
  if (slight) return { count: slight.count, bonus: null, asterisks };
  const { dice, sign, more } = marks;
  const count = Number(dice);
  // A dash before a larger number is a range ("7-9"), read as its low end; a
  // penalty never outweighs the dice it comes off.
  const isRange = sign !== "+" && Number(more) > count;
  const bonus = more && !isRange ? (sign === "+" ? 1 : -1) * Number(more) : null;
  return { count, bonus, asterisks };
}

/**
 * A Hit Dice rating as `{count, bonus}`: parsed text, a number, or an already-parsed rating.
 * @param {unknown} hd
 * @returns {Rating|null}
 */
export function hdOf(hd) {
  if (hd === null || hd === undefined || hd === "") return null;
  if (typeof hd === "number") return Number.isFinite(hd) && hd > 0 ? { count: hd, bonus: null } : null;
  if (typeof hd === "object") {
    const { count, bonus = null } = /** @type {{count?: number|string|null, bonus?: number|null}} */ (hd);
    return Number(count) > 0 ? { count: Number(count), bonus } : null;
  }
  return typeof hd === "string" ? parseHitDice(hd.replace(/^(?<dice>\d+)\s*\+\s*$/u, "$<dice>+1")) : null;
}

/**
 * A rating as the page prints it: "3+2", "1-1", "1/2".
 * @param {unknown} hd
 * @returns {string}
 */
export function ratingText(hd) {
  const r = hdOf(hd);
  if (!r) return "";
  const whole = r.count < 1 ? "1/2" : String(r.count);
  return r.bonus ? `${whole}${r.bonus > 0 ? "+" : ""}${r.bonus}` : whole;
}
