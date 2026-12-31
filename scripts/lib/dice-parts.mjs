// @ts-check
/**
 * A dice expression taken apart, and a damage a book lists in several.
 */

const DICE_RE = /^(\d*)d(\d+)([+-]\d+)?$/i;

/**
 * A dice expression read into `{count, sides, mod, min, max}`: the range a
 * roll of it must fall in. A bare whole number is `{sides: null}` and is not
 * thrown. Null for anything else.
 * @param {string | number | null | undefined} expr
 * @returns {{count: number, sides: number | null, mod: number, min: number, max: number} | null}
 */
export function parseDice(expr) {
  const s = String(expr ?? "").replaceAll(/\s+/g, "");
  if (/^\d+$/.test(s)) return { count: 0, sides: null, mod: Number(s), min: Number(s), max: Number(s) };
  const m = DICE_RE.exec(s);
  if (!m) return null;
  const count = m[1] === "" ? 1 : Number(m[1]);
  const sides = Number(m[2]);
  const mod = m[3] ? Number(m[3]) : 0;
  if (!count || !sides) return null;
  return { count, sides, mod, min: count + mod, max: count * sides + mod };
}

/** One die or flat figure of a printed damage, with its bonus. */
const PRINTED_PART = /^(?:\d*d\d+(?:[+-]\d+)?|\d+)$/iu;

/**
 * The parts of a damage written as a book lists several, one to a slash, or
 * null for anything else. Dice over a plain number are a division, not a list.
 * @param {string|null|undefined} text
 * @returns {string[]|null}
 */
export function listedDamage(text) {
  const parts = (text ?? "").replaceAll(/[−–]/gu, "-").replaceAll(/\s+/gu, "").split("/");
  if (parts.length < 2 || parts.some((part) => !PRINTED_PART.test(part))) return null;
  const [first = "", ...rest] = parts;
  return rest.some((part) => /d/iu.test(part)) || !/d/iu.test(first) ? parts : null;
}

/**
 * Whether a formula divides by dice, which no rule of the books does: a list of damages the roller would read as one sum.
 * @param {string|null|undefined} formula
 * @returns {boolean}
 */
export const dividesByDice = (formula) => /\/\s*(?:\d*|\([^)]*)d\d/iu.test((formula ?? "").replaceAll(/\[[^\]]*\]/gu, ""));

/**
 * Whether a formula can be thrown as damage: the roller parses it, and it divides by no dice.
 * @param {string} formula
 * @returns {boolean}
 */
export const throwsAsDamage = (formula) => Roll.validate(formula) && !dividesByDice(formula);
