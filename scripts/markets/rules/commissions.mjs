/**
 * Item commissions (RR §IV.11 Construction Projects): an item is a
 * construction project of its base cost, built by a craftsman at their
 * construction rate and paid their wage for the duration. Pure module —
 * the imported Wage and Construction Rates rows arrive as printed money
 * strings; this parses and plans. The month the monthly wage divides by is the
 * world calendar's average month (`lib/world-time.mjs` `averageMonthDays`).
 */
import { averageMonthDaysOf, currentCalendar } from "../../lib/world-time.mjs";

/**
 * Printed money to integer copper: "7gp" → 700, "4sp" → 40, "2gp, 17cp" →
 * 217. Dual-rate cells print alternatives ("11gp / 16gp†") — the PRIMARY
 * (solo-work) variant before the slash is the one a lone commission uses.
 */
export function parseMoneyCp(text) {
  const primary = String(text ?? "").split("/", 1)[0];
  let cp = 0;
  for (const m of primary.matchAll(/([\d,]+(?:\.\d+)?)\s*(gp|sp|cp)/gi)) {
    const n = Number(m[1].replaceAll(",", ""));
    cp += Math.round(n * (m[2].toLowerCase() === "gp" ? 100 : m[2].toLowerCase() === "sp" ? 10 : 1));
  }
  return cp;
}

/**
 * Plan a commission: how long the build takes and what the wages come to.
 *
 * @param {object} o
 * @param {number} o.costCp - the item's base cost × quantity, in copper
 * @param {object} o.rateRow - imported row {ratePerDay, wagePerMonth}
 * @param {object} [o.cal] - the world calendar, read through `lib/world-time.mjs` `averageMonthDaysOf`; the live one when omitted
 * @returns {{days:number, wagesCp:number|null}|null} null when the rate is unreadable; `wagesCp` is null when the calendar has no month to divide the monthly wage by
 */
export function commissionPlan({ costCp, rateRow, cal = currentCalendar() }) {
  const rateCpDay = parseMoneyCp(rateRow?.ratePerDay);
  const wageCpMonth = parseMoneyCp(rateRow?.wagePerMonth);
  if (!(rateCpDay > 0) || !(costCp > 0)) return null;
  const days = Math.max(1, Math.ceil(costCp / rateCpDay));
  const month = averageMonthDaysOf(cal);
  const wagesCp = month > 0 ? Math.round((wageCpMonth / month) * days) : null;
  return { days, wagesCp };
}
