// @ts-check
/** The attack-throw ladder by Hit Dice: the row a rating stands on and the throw the Judge's imported ladder gives it. */
import { citeOf, getDoc, hasDoc, isMissingRow } from "../lib/tables.mjs";
import { hdOf } from "./hit-dice.mjs";

/**
 * The row of the attack-throw ladder a rating stands on, counted in rows from
 * 1 HD (RR ch. 6, Attack Throws by Level and HD): a fraction of a die is the
 * row below 1-1, 1-1 the row below 1, and a hit-point bonus rounds the dice up
 * a row, which a penalty does not. Null for no rating.
 * @param {unknown} hd
 * @returns {number|null}
 */
export function throwStep(hd) {
  const r = hdOf(hd);
  if (!r) return null;
  if (r.count < 1) return -1;
  const n = Math.floor(r.count);
  const bonus = r.bonus ?? 0;
  if (bonus > 0) return n + 1;
  if (bonus < 0 && n === 1) return 0;
  return n;
}

/** The registry document monster tables are imported into. */
export const MONSTERS_DOC = "monsters";

/**
 * The attack-throw ladder's table key: the Monster HD column of RR ch. 6,
 * Attack Throws by Level and HD, one row per `throwStep`, each `{throw}`.
 */
export const THROW_LADDER_TABLE = "attackThrowByHd";

/**
 * A ladder row's key for a `throwStep`: the fraction row, the 1-1 row, then one per whole die.
 * @param {number} step
 * @returns {string}
 */
export function ladderKey(step) {
  if (step < 0) return "half";
  return step === 0 ? "oneLess" : `hd${step}`;
}

/**
 * The attack-throw ladder as the Judge's world holds it (an override over the
 * imported layer), with the citation of the layer it comes from; `null` rows
 * where nothing is imported.
 * @returns {{rows: Record<string, unknown>|null, cite: string|null}}
 */
export function importedThrowLadder() {
  if (!hasDoc(MONSTERS_DOC)) return { rows: null, cite: null };
  const rows = /** @type {unknown} */ (getDoc(MONSTERS_DOC).tables?.[THROW_LADDER_TABLE]);
  return { rows: rows && typeof rows === "object" ? /** @type {Record<string, unknown>} */ (rows) : null, cite: citeOf(MONSTERS_DOC, THROW_LADDER_TABLE) };
}

/**
 * The throw a ladder gives a rating's row. A rating above the ladder's last
 * whole-die row takes that row, which the page prints open-ended. Null with no
 * ladder, no rating, or no figure on the row.
 * @param {Record<string, unknown>|null|undefined} rows
 * @param {number|null|undefined} step
 * @returns {number|null}
 */
export function ladderThrowAt(rows, step) {
  if (!rows || step === null || step === undefined) return null;
  /** @type {(key: string) => number|null} */
  const figure = (key) => {
    const row = rows[key];
    if (row === null || row === undefined || isMissingRow(row)) return null;
    const v = Number(typeof row === "object" ? /** @type {{throw?: unknown}} */ (row).throw : row);
    return Number.isFinite(v) ? v : null;
  };
  if (step > 0 && figure(ladderKey(step)) === null) {
    const top = Math.max(0, ...Object.keys(rows).map((k) => Number(/^hd(?<dice>\d+)$/u.exec(k)?.groups?.["dice"] ?? 0)));
    if (top > 0 && step > top) return figure(ladderKey(top));
  }
  return figure(ladderKey(step));
}
