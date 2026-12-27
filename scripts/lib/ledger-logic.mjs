// @ts-check
/**
 * Where a ledger's rows go among its journal's pages. Foundry-free.
 */

/** How many rows a page holds before the same month goes on in another. */
const PAGE_ROWS = 500;

/**
 * @typedef {{id: string, time: number} & Record<string, unknown>} LedgerRow
 * @typedef {{id: string, start: number, rows: LedgerRow[]}} LedgerPage
 */

/**
 * Rows kept oldest first, the newest first; of one moment, the row written last leads.
 * @template {{time?: number | undefined}} R
 * @param {R[]} rows
 * @returns {R[]}
 */
export const newestFirst = (rows) => rows.toReversed().sort((a, b) => (Number(b.time) || 0) - (Number(a.time) || 0));

/**
 * Rows laid into pages, each by the month it falls in.
 * @param {LedgerRow[]} rows
 * @param {LedgerPage[]} pages what the journal holds, oldest first
 * @param {(time: number) => number} startOf the first second of a time's month
 * @returns {LedgerPage[]} the pages to write, whole; `id` is blank on one to make
 */
export function laidOut(rows, pages, startOf) {
  /** @type {Map<number, LedgerPage[]>} */
  const written = new Map();
  for (const row of rows) {
    const start = startOf(row.time);
    const month = written.get(start) ?? [];
    let page = month.at(-1);
    if (!page) {
      const last = pages.findLast((held) => held.start === start);
      page = last ? { ...last, rows: [...last.rows] } : { id: "", start, rows: [] };
      month.push(page);
    }
    if (page.rows.length >= PAGE_ROWS) {
      page = { id: "", start, rows: [] };
      month.push(page);
    }
    page.rows.push(row);
    written.set(start, month);
  }
  return [...written.values()].flat();
}

/**
 * A ledger read whole: what its journal holds, then the rows still waiting to go in.
 * A row in both is read once, as the journal has it.
 * @param {LedgerRow[]} kept
 * @param {LedgerRow[]} waiting
 * @returns {LedgerRow[]}
 */
export function wholeLedger(kept, waiting) {
  if (!kept.length) return waiting;
  const held = new Set(kept.map(({ id }) => id));
  return [...kept, ...waiting.filter(({ id }) => !id || !held.has(id))];
}
