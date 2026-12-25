// @ts-check
/**
 * What a negotiation leaves standing (RR ch. 8, Arbitrage, step 5): one row
 * per character, good and market month. Pure module; the result bands and the
 * size of a concession are the imported table's, passed in by the engine.
 */

/**
 * @typedef {"continue" | "grudging" | "agreed" | "refused" | "outraged"} HaggleState
 * @typedef {{actorUuid: string, category: string, monthStartTime: number, state: HaggleState, steps: number, extraRank: boolean}} Haggle
 */

/** Every state a stored negotiation can be in. `grudging` waits on the trader's answer to a concession. */
export const HAGGLE_STATES = Object.freeze(/** @type {const} */ (["continue", "grudging", "agreed", "refused", "outraged"]));

/** The state each result of the reaction roll leaves. */
const STATE_OF = Object.freeze(/** @type {Record<string, HaggleState>} */ ({ outrage: "outraged", refusal: "refused", continue: "continue", grudging: "grudging", agreement: "agreed" }));

/**
 * The negotiation a character has standing over a good this month.
 * @param {Iterable<Haggle> | null | undefined} rows
 * @param {{actorUuid: string, category: string, monthStart: number}} who
 * @returns {Haggle | null}
 */
export function haggleOf(rows, { actorUuid, category, monthStart }) {
  return [...(rows ?? [])].find((row) => row.actorUuid === actorUuid && row.category === category && row.monthStartTime === monthStart) ?? null;
}

/**
 * Whether the character may roll: nothing stands yet, or the last roll left the talks open.
 * @param {Haggle | null} row
 * @returns {boolean}
 */
export const canHaggle = (row) => row === null || row.state === "continue";

/**
 * What a reaction roll leaves: its state, and the steps the price moves, down
 * for a buyer and up for a seller, where the merchant gave way.
 * @param {string} outcome a `NEGOTIATION_RESULTS` name
 * @param {{direction: string, priceSteps: number}} deal
 * @returns {{state: HaggleState, steps: number}}
 */
export function haggleResult(outcome, { direction, priceSteps }) {
  const state = STATE_OF[outcome] ?? "continue";
  const moved = state === "agreed" || state === "grudging";
  const steps = direction === "sell" ? priceSteps : -priceSteps;
  return { state, steps: moved ? steps : 0 };
}

/**
 * The price a stone trades at for this character: the month's, moved by what
 * they agreed and never below one step. A concession not yet accepted moves nothing.
 * @param {{priceCp: number, stepCp: number, row: Haggle | null}} deal
 * @returns {number}
 */
function haggledCp({ priceCp, stepCp, row }) {
  return row?.state === "agreed" ? Math.max(stepCp, priceCp + row.steps * stepCp) : priceCp;
}

/**
 * The price a stone trades at one way: the haggled price, moved `favour` steps
 * for the trader by a steady trade route (down to buy, up to sell), never
 * below one step.
 * @param {{priceCp: number, stepCp: number, row: Haggle | null, direction: string, favour: number}} deal
 * @returns {number}
 */
export function tradedCp({ direction, favour, ...deal }) {
  const cp = haggledCp(deal);
  return favour > 0 ? Math.max(deal.stepCp, cp + (direction === "sell" ? favour : -favour) * deal.stepCp) : cp;
}
