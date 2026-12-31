// @ts-check
/**
 * A henchman's wage by level.
 */
import { optTable } from "./tables.mjs";

/**
 * A level rounded and held between a ladder's own lowest and highest rung.
 * @param {*} rungs
 * @param {*} level
 */
function onLadder(rungs, level) {
  const levels = rungs.map(Number).filter(Number.isInteger);
  const at = Math.round(Number(level) || 0);
  return levels.length ? Math.max(Math.min(...levels), Math.min(Math.max(...levels), at)) : at;
}

/**
 * Monthly wage in gp for a henchman of a level (HD for monsters, MM 351).
 * @param {*} level
 */
export function henchmanWage(level) {
  const byLevel = /** @type {*} */ (optTable("wages", "henchmanWageByLevel"))?.byLevel;
  if (byLevel) return byLevel[String(onLadder(Object.keys(byLevel), level))] ?? 0;
  // Before the wage ladder is imported: the henchman availability table (RR)
  // carries the same per-level monthly wage, so market hiring still works.
  const rows = /** @type {*} */ (optTable("availability", "henchmanAvailability"))?.rows ?? [];
  const at = onLadder(rows.map((/** @type {*} */ r) => r.level), level);
  return rows.find((/** @type {*} */ r) => r.level === at)?.wage ?? 0;
}
