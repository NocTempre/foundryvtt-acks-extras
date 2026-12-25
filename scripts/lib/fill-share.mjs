// @ts-check
/**
 * What a stack holds of its contents when it is divided or joined: the days
 * eaten off its opened unit, and the water left across it, both kept as
 * `formation/provisions.mjs` keeps them. Pure, over plain item data.
 */
import { MODULE_ID } from "./constants.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** The flags the two fills are kept at, as an update names them. */
const USED = `flags.${MODULE_ID}.uses`;
const LEFT = `flags.${MODULE_ID}.provision.left`;

/** What a figure is rounded to, so a division leaves no dust. */
const FINE = 1_000_000;

/**
 * @param {number} n
 * @returns {number}
 */
const clean = (n) => Math.round(n * FINE) / FINE;

/**
 * A stored figure, never below none.
 * @param {unknown} raw
 * @returns {number}
 */
const figure = (raw) => Math.max(0, Number(raw) || 0);

/**
 * The module's flags on a row, `{}` where it has none.
 * @param {unknown} plain
 * @returns {Record<string, unknown>}
 */
function flagsOf(plain) {
  const flags = isRecord(plain) ? plain["flags"] : null;
  const own = isRecord(flags) ? flags[MODULE_ID] : null;
  return isRecord(own) ? own : {};
}

/**
 * The two fills of a row: what is used off its opened unit, 0 for none, and
 * what is left across the stack, null for one never drawn on (full).
 * @param {unknown} plain
 * @returns {{used: number, left: number | null}}
 */
export function fillsOf(plain) {
  const { uses, provision } = flagsOf(plain);
  const left = isRecord(provision) ? provision["left"] : null;
  return { used: figure(uses), left: left === undefined || left === null ? null : figure(left) };
}

/**
 * Write a row's fills where an update would.
 * @param {unknown} plain
 * @param {Record<string, number>} fills
 */
function writeFills(plain, fills) {
  const own = flagsOf(plain);
  if (USED in fills) own["uses"] = fills[USED];
  if (LEFT in fills && isRecord(own["provision"])) own["provision"]["left"] = fills[LEFT];
}

/**
 * Share what a stack holds between the row it stays and a part divided off it:
 * the opened unit stays, and what is left goes by the count. `part` is a copy
 * of the whole row's data and is written; the answer is what the staying row
 * is updated with beside its count.
 * @param {unknown} part
 * @param {number} moved
 * @param {number} count  the whole stack's
 * @returns {Record<string, number>}
 */
export function divideFill(part, moved, count) {
  const { used, left } = fillsOf(part);
  if (used > 0) writeFills(part, { [USED]: 0 });
  if (left === null || count <= 0) return {};
  const gone = clean((left * moved) / count);
  writeFills(part, { [LEFT]: gone });
  return { [LEFT]: clean(left - gone) };
}

/**
 * What the row `into` is updated with beside its count when `from`, of the same
 * signature, joins it; null where both have an opened unit, which are two and
 * stay two.
 * @param {unknown} into
 * @param {unknown} from
 * @returns {Record<string, number> | null}
 */
export function joinFill(into, from) {
  const [a, b] = [fillsOf(into), fillsOf(from)];
  if (a.used > 0 && b.used > 0) return null;
  return { ...(b.used > 0 ? { [USED]: b.used } : {}), ...(a.left !== null && b.left !== null ? { [LEFT]: clean(a.left + b.left) } : {}) };
}

/**
 * Join `from` to `into` as `joinFill` says, written on `into`'s own data.
 * @param {unknown} into
 * @param {unknown} from
 * @returns {Record<string, number> | null} what was written, or null where the two stay two
 */
export function pourFill(into, from) {
  const poured = joinFill(into, from);
  if (poured) writeFills(into, poured);
  return poured;
}
