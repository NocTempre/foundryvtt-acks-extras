// @ts-check
/**
 * Loans and passive investments (RR p. 42, pp. 383-386). Pure: every figure is
 * the imported page's and is passed in.
 */

/** What an investment is put into, as the page sorts them. */
export const INVESTMENT_KINDS = Object.freeze(["business", "expedition", "lending"]);

/** A return in coppers is worth by the rate, by what the rate is worth and by the month's change, each a percent. */
const PERCENTS = 100 * 100 * 100;

/** @typedef {{worthCp: number, ratePct: number, factorPct: number, factorMonths: number, waiting: number, accruedCp: number, idleMonths: number, closed: boolean, note: string}} Standing */
/** @typedef {{returnPct: number, worthPct: number, factorPct: number, factorMonths: number, idleMonths: number, closed: boolean, note: string}} Fortune */

/**
 * What a market lends, or takes from one character, in a month: its class's
 * figure, once for each full count of families and never less than once.
 * @param {Record<string, number>} printed
 * @param {{marketClass: number, families: number}} market
 * @returns {number} gold pieces
 */
export function monthlyCeiling(printed, { marketClass, families }) {
  return (printed[`class${marketClass}Gp`] ?? 0) * Math.max(1, Math.floor(families / (printed["perFamilies"] ?? Infinity)));
}

/**
 * How many investments a character holds past those they can look after (RR p. 383).
 * @param {Record<string, number>} held how many of each kind
 * @param {{free: number, extra: Record<string, number>}} may `free` of any kind, `extra` of one kind alone
 * @returns {number}
 */
export const pastLimit = (held, { free, extra }) => Math.max(0, Object.entries(held).reduce((sum, [kind, n]) => sum + Math.max(0, n - (extra[kind] ?? 0)), 0) - free);

/**
 * An investment after one month's fortune: a gain waits to be collected, a loss comes off what it is worth.
 * @template {Standing} Row
 * @param {Row} row
 * @param {Fortune} fortune `factorPct` changes what the rate is worth from this month on
 * @returns {{row: Row, returnCp: number}}
 */
export function afterFortune(row, fortune) {
  const factorPct = fortune.factorMonths > 0 ? fortune.factorPct : row.factorPct;
  const returnCp = Math.round((row.worthCp * row.ratePct * factorPct * (100 + fortune.returnPct)) / PERCENTS);
  const worthCp = Math.max(0, Math.round((row.worthCp + Math.min(0, returnCp)) * (1 + fortune.worthPct / 100)));
  const factorMonths = fortune.factorMonths > 0 ? fortune.factorMonths : Math.max(0, row.factorMonths - 1);
  return {
    returnCp,
    row: {
      ...row, worthCp, factorMonths,
      factorPct: factorMonths > 0 ? factorPct : 100,
      accruedCp: row.accruedCp + Math.max(0, returnCp),
      idleMonths: row.idleMonths + fortune.idleMonths,
      waiting: Math.max(0, row.waiting - 1),
      closed: row.closed || fortune.closed,
      note: fortune.note || row.note,
    },
  };
}
