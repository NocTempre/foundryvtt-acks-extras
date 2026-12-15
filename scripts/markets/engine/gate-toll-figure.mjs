/**
 * The city gate's imported toll and duty, as the world stores them: one figure
 * for the world (the `cityTravel` document's `gateTolls` table has no
 * per-location input), recomputed by the figure keeper
 * (`markets/gate-toll-figures.mjs`, `lib/rules/figure-keeper.mjs`) when the table
 * is written and at the first lowest-GM `ready` after an update, and read here
 * without a table read. The stored value is `{toll, duty, cite}` with null
 * members where the table is not imported or does not read, so a stored object
 * of nulls means "not imported" and no stored value means "never computed".
 *
 * Until the keeper has computed it, a reader answers from the table where it is
 * in hand (`inHand` starts no load) and answers null where it is not. A command
 * that quotes a city gate in that window and finds no table in hand refuses
 * with the missing-table answer and writes nothing, never a toll of zero.
 *
 * Imports only lib leaves, so `printed.mjs` and every reader of it may import
 * this file without a cycle.
 */
import { MODULE_ID } from "../../lib/constants.mjs";
import { citeOf, inHand, optTable } from "../../lib/tables.mjs";
import { numOrNull } from "../../lib/util.mjs";
import { formulaBounds } from "../../lib/dice-bounds.mjs";
import { storedWorldFigure } from "../../lib/rules/world-figure.mjs";

/** The id of the figure that stores the gate's toll and duty. */
export const GATE_TOLLS_FIGURE = "gateTolls";

/** The document and table the figure reads. */
export const CITY_TRAVEL_DOC = "cityTravel";
export const GATE_TOLLS_TABLE = "gateTolls";

/** The setting of the figure, `worldFigureKey(GATE_TOLLS_FIGURE)` written out. */
export const SETTING_GATE_TOLLS = "figureGateTolls";

/** The full key of the setting, as a `createSetting`/`updateSetting` hook names it. */
export const GATE_TOLLS_SETTING = `${MODULE_ID}.${SETTING_GATE_TOLLS}`;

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
 * read: a charge the gate cannot read is never a free one. Reads the stored
 * figure, else the table where it is in hand, else null.
 * @returns {{toll: {dice: string, perStones: number}, duty: {dicePercent: string}|null, cite: string|null}|null}
 */
export function cityGateTolls() {
  const stored = storedWorldFigure(GATE_TOLLS_FIGURE);
  const figure = stored ?? (inHand(CITY_TRAVEL_DOC, [GATE_TOLLS_TABLE]) ? gateTollsFromTable() : null);
  return figure?.toll ? { toll: figure.toll, duty: figure.duty ?? null, cite: figure.cite ?? null } : null;
}
