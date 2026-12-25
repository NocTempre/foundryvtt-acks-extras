// @ts-check
/**
 * What a reaction's total comes to on the tone's page: its result, and the
 * attitude that result leaves. Pure; the bands are the page's own.
 */
import { INFLUENCE_NEUTRAL_INDEX, INFLUENCE_RESULTS, REACTION_CLAMPS } from "./constants.mjs";
import { bracketRow } from "../lib/tables.mjs";

/** The lowest of two dice, which the page holds a result to as it does the highest. */
const LOWEST = 2;
const HIGHEST = 12;

/** @typedef {{key: string, shift: number | null}} ToneBand one result of a page, worst first */
/** @typedef {(typeof INFLUENCE_RESULTS)[number]} Rung */

/**
 * A result's place among its bands once an unmodified 2 or 12 has held it to the rung `clamps` names.
 * @param {Array<{key: string}>} bands worst first
 * @param {number} at the place the total gave
 * @param {number} natural the unmodified dice
 * @param {{natural2?: string, natural12?: string}} [clamps] band keys
 * @returns {number}
 */
export function clampedAt(bands, at, natural, clamps) {
  const low = natural === LOWEST;
  const held = low || natural === HIGHEST ? clamps?.[low ? "natural2" : "natural12"] : null;
  const limit = held ? bands.findIndex((b) => b.key === held) : -1;
  if (limit === -1 || at < 0) return at;
  return low ? Math.min(at, limit) : Math.max(at, limit);
}

/**
 * Where a continuing roll leaves the ladder: the page's count of attitudes in
 * the result's direction, or toward Neutral for the middle result, never past it.
 * @param {number} start
 * @param {number} steps
 * @param {Rung} rung
 * @returns {number}
 */
function shifted(start, steps, rung) {
  if (!rung.towardNeutral) return Math.min(INFLUENCE_RESULTS.length - 1, Math.max(0, start + rung.direction * steps));
  return start < INFLUENCE_NEUTRAL_INDEX ? Math.min(INFLUENCE_NEUTRAL_INDEX, start + steps) : Math.max(INFLUENCE_NEUTRAL_INDEX, start - steps);
}

/**
 * The result a total earns. With the page's bands unread, or its count of
 * attitudes for a continuing roll, no result is named and the attitude stays.
 * @param {ToneBand[] | null} bands
 * @param {{total: number, natural: number, continuing: boolean, start: number}} roll
 * @returns {{band: ToneBand | null, rung: Rung | null, held: boolean, reached: number}}
 */
export function reactionReached(bands, { total, natural, continuing, start }) {
  const none = { band: null, rung: null, held: false, reached: start };
  if (!bands) return none;
  const row = bracketRow(bands, total);
  const totalAt = bands.findIndex((b) => b === row);
  const at = clampedAt(bands, totalAt, natural, REACTION_CLAMPS);
  const band = bands[at];
  const rung = INFLUENCE_RESULTS[at];
  if (!band || !rung || (continuing && band.shift === null)) return none;
  const reached = continuing ? shifted(start, band.shift ?? 0, rung) : rung.initialIndex;
  return { band, rung, held: at !== totalAt, reached };
}
