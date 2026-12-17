/**
 * The city gate's imported toll and duty, as each location stores them: the
 * `cityTravel` document's `gateTolls` table has no per-location input, so every
 * location actor stores the same figure, stamped by the figure keeper
 * (`markets/gate-toll-figures.mjs`, `lib/rules/figure-keeper.mjs`) in its own
 * create and recomputed when the table is written. The stored value is
 * `{toll, duty, cite}` with null members where the table is not imported or
 * does not read, so a reader answers null for it and for a location the keeper
 * has not reached: a command that quotes a city gate then refuses with the
 * missing-table answer and writes nothing, never a toll of zero.
 *
 * Imports only lib leaves, so `printed.mjs` and every reader of it may import
 * this file without a cycle.
 */
import { citeOf, optTable } from "../../lib/tables.mjs";
import { numOrNull } from "../../lib/util.mjs";
import { formulaBounds } from "../../lib/dice-bounds.mjs";
import { storedFigure } from "../../lib/rules/instance-figure.mjs";

/** The id of the figure each location stores the gate's toll and duty by, and the key of its flag. */
export const GATE_TOLLS_FIGURE = "gateTolls";

/** The document and table the figure reads. */
export const CITY_TRAVEL_DOC = "cityTravel";
export const GATE_TOLLS_TABLE = "gateTolls";

/** A prose table is a flat object of keys; anything else is not one. */
const flat = (table) => (table && typeof table === "object" && !Array.isArray(table) ? table : null);

/** The figure as the table gives it, with null members where the table does not read. */
export function gateTollsFromTable() {
  const t = flat(optTable(CITY_TRAVEL_DOC, GATE_TOLLS_TABLE));
  const dice = typeof t?.toll?.dice === "string" ? t.toll.dice.trim() : "";
  const perStones = numOrNull(t?.toll?.perStones);
  const blank = { toll: null, duty: null, cite: null };
  if (!formulaBounds(dice) || !(perStones > 0)) return blank;
  const hasDuty = t.duty !== undefined && t.duty !== null;
  const dutyDice = typeof t.duty?.dicePercent === "string" ? t.duty.dicePercent.trim() : "";
  if (hasDuty && !formulaBounds(dutyDice)) return blank;
  return { toll: { dice, perStones }, duty: hasDuty ? { dicePercent: dutyDice } : null, cite: citeOf(CITY_TRAVEL_DOC, GATE_TOLLS_TABLE) };
}

/**
 * The city gate's imported toll and duty: the toll's dice in gp and the
 * stones one throw covers, and the duty's percent dice where the page prints
 * one (`duty` is null where it does not), with the page they were read from.
 * Null when the table is not imported, its toll dice do not read as one dice
 * term or its stones are not above none, or it holds a duty that does not
 * read: a charge the gate cannot read is never a free one. Reads what the
 * location stores.
 * @param {unknown} location the market's location actor
 * @returns {{toll: {dice: string, perStones: number}, duty: {dicePercent: string}|null, cite: string|null}|null}
 */
export function cityGateTolls(location) {
  const figure = storedFigure(location, GATE_TOLLS_FIGURE);
  return figure?.toll ? { toll: figure.toll, duty: figure.duty ?? null, cite: figure.cite ?? null } : null;
}
