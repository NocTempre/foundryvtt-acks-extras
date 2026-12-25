// @ts-check
/**
 * Scurvy (RR p. 321): days at sea without fresh food, the Strength and
 * Constitution they take, and their return. Every figure is imported; with none
 * the days are still counted and nothing is taken.
 */
import { survivalOf } from "./survival.mjs";
import { optTable } from "./tables.mjs";
import { numOrNull } from "./util.mjs";
import { daysPerWeek, monthsToDays } from "./world-time.mjs";

/** @typedef {import("./survival.mjs").SurvivalState} SurvivalState */

/**
 * One of scurvy's figures, null while it is not imported.
 * @param {string} key
 * @returns {number | null}
 */
function figure(key) {
  /** @type {unknown} */
  const row = optTable("voyages", "scurvy");
  return row !== null && typeof row === "object" ? numOrNull(Reflect.get(row, key)) : null;
}

/**
 * The days without fresh food scurvy takes to set in, null while it is not imported.
 * @returns {number | null}
 */
function scurvyOnset() {
  const months = figure("months");
  const days = months === null ? null : monthsToDays(months);
  return days === null ? null : Math.round(days);
}

/**
 * Whether scurvy's next loss is within a week of these days.
 * @param {number} staleDays
 * @returns {boolean}
 */
export function scurvyNear(staleDays) {
  const onset = scurvyOnset();
  return onset !== null && staleDays >= onset - daysPerWeek();
}

/**
 * One day passes. A full ration of fresh food ends the count and gives back what
 * scurvy took; any other day at sea adds to it, and ashore the count stands.
 * @param {unknown} state
 * @param {{fresh: boolean | null, atSea: boolean}} day  `fresh` null where what was eaten is not known, which changes nothing
 * @returns {{state: SurvivalState, taken: number, returned: number}}
 */
export function advanceScurvy(state, { fresh, atSea }) {
  const s = survivalOf(state);
  if (fresh === null) return { state: s, taken: 0, returned: 0 };
  if (fresh) {
    const returned = Math.min(s.scurvy, figure("recover") ?? 0);
    return { state: { ...s, staleDays: 0, scurvy: s.scurvy - returned }, taken: 0, returned };
  }
  if (!atSea) return { state: s, taken: 0, returned: 0 };
  const staleDays = s.staleDays + 1;
  const onset = scurvyOnset();
  const due = onset !== null && staleDays >= onset && (staleDays - onset) % daysPerWeek() === 0;
  const taken = due ? figure("loss") ?? 0 : 0;
  return { state: { ...s, staleDays, scurvy: s.scurvy + taken }, taken, returned: 0 };
}
