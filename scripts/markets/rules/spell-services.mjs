// @ts-check
/**
 * Spellcasting services (RR 172-173): what a market's casters have for sale,
 * what a casting costs, and what a caster sells in a day. Pure module: every
 * figure is the imported tables', passed in by the engine, which rolls.
 */

/**
 * @typedef {{service: string, kind: string, level: number, costGp: number, byMarketClass: string[]}} ServiceRow
 * @typedef {{service: string, total: number, detail: string, day: number, used: number}} StockRow
 * @typedef {{level: number, upfrontGp: number, monthlyGp: number}} PerpetualRow
 */

/**
 * The castings of a service still for sale on a day: its casters each cast once a day, so a new day has the whole count again.
 * @param {StockRow | undefined} stock
 * @param {number} day the world clock's day number
 * @returns {number}
 */
export function castingsLeft(stock, day) {
  if (!stock) return 0;
  return Math.max(0, stock.total - (stock.day === day ? stock.used : 0));
}

/**
 * The stock with `qty` castings of a service taken on a day.
 * @param {StockRow[]} rows
 * @param {string} service
 * @param {number} day
 * @param {number} qty
 * @returns {StockRow[]}
 */
export const takeCastings = (rows, service, day, qty) =>
  rows.map((row) => (row.service === service ? { ...row, day, used: (row.day === day ? row.used : 0) + qty } : row));

/**
 * The most spells of a level a caster may sell in one day at a market.
 * @param {{from: number, marketClass: number, level: number}} figures `from` is the printed figure the class and level come off
 * @returns {number}
 */
export const dailySaleCap = ({ from, marketClass, level }) => Math.max(0, from - (marketClass + level));

/**
 * What a day of selling earned: each spell the caster can cast sells on its own die, to the day's cap at its level.
 * @param {Array<{level: number, feeGp: number, cap: number, dice: number[]}>} levels
 * @param {number} sellsOn the face that sells a casting
 * @returns {{sold: Array<{level: number, count: number}>, totalGp: number}}
 */
export function daySales(levels, sellsOn) {
  const sold = levels.map(({ level, feeGp, cap, dice }) => ({ level, feeGp, count: Math.min(cap, dice.filter((die) => die === sellsOn).length) }));
  return {
    sold: sold.filter(({ count }) => count > 0).map(({ level, count }) => ({ level, count })),
    totalGp: sold.reduce((sum, { feeGp, count }) => sum + feeGp * count, 0),
  };
}
