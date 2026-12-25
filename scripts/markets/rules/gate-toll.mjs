/**
 * The toll and the duty a city's gates charge merchandise (AX3 p. 56), the
 * alternative to the class toll and tariff (RR ch. 8) that a market opts into.
 * Pure module: the dice, the stones one throw covers and the duty percent are the
 * Judge's own, imported, and arrive as arguments. The dice are read and scaled by
 * Foundry's `Roll` (`lib/dice-bounds.mjs`).
 */
import { roundHalfEven } from "../../lib/hp-logic.mjs";
import { formulaBounds, scaleFormula } from "../../lib/dice-bounds.mjs";

const COPPER_PER_GP = 100;

/** Which charge a market's gate takes: the class's toll and tariff, or the city's toll and duty. */
export const GATE_TOLLS = Object.freeze(["class", "city"]);

/**
 * The stones of merchandise a gate assesses: a load's stones and an item's
 * `weightSt`, its `stones` counting its pieces; smuggled goods are not passed.
 */
export function merchandiseStonesOf(rows) {
  return (rows ?? []).reduce((n, r) => n + Math.max(0, Number((r?.kind === "item" ? r.weightSt : r?.stones) ?? 0) || 0), 0);
}

/**
 * The toll on `merchandiseSt` stones: whole units of `perStones` (nearest, half to
 * even) and the one scaled throw they make, in gp; `formula` is null when none is owed.
 * @param {object} o
 * @param {number} o.merchandiseSt
 * @param {string} o.dice - the printed dice, in gp
 * @param {number} o.perStones - the stones one throw covers
 * @returns {{units: number, formula: string|null, range: {minCp: number, maxCp: number}}}
 */
export function cityTollOn({ merchandiseSt, dice, perStones }) {
  const per = Number(perStones);
  const units = per > 0 ? roundHalfEven(Math.max(0, Number(merchandiseSt) || 0) / per) : 0;
  const formula = scaleFormula(dice, units);
  const span = formula ? formulaBounds(formula) : null;
  const cp = (gp) => Math.max(0, Math.round(gp * COPPER_PER_GP));
  return { units: formula ? units : 0, formula, range: span ? { minCp: cp(span.min), maxCp: cp(span.max) } : { minCp: 0, maxCp: 0 } };
}

/**
 * The duty on the goods coming in: each line's `valueCp` at `pct` percent, to
 * the nearest whole copper (RR p. 10); a line with no value is charged nothing.
 * @param {{valueCp?: number|null}[]} lines
 * @param {number} pct
 * @returns {{totalCp: number, lines: object[]}} each line kept with its `pct` and `cp`
 */
export function dutyOn(lines, pct) {
  const rate = Math.max(0, Number(pct) || 0);
  const out = (lines ?? []).map((line) => {
    const value = Math.max(0, Number(line?.valueCp) || 0);
    return { ...line, pct: rate, cp: value > 0 && rate > 0 ? roundHalfEven((value * rate) / 100) : 0 };
  });
  return { totalCp: out.reduce((n, l) => n + l.cp, 0), lines: out };
}
