/**
 * Stage 2 transform: a price grid's raw side cells, from the staging records
 * the grid press puts for it (`grid-press.mjs` `pressGrid`). It reads records
 * only: it opens no book and matches no word. `importPricedGear` and
 * `gearPriceMap` (`importing/equipment.mjs`) take their rows through `rowsOf`
 * and `gear-prices.mjs` `priceRowsOf` parses them.
 */

/** The books whose price grids this transform stands for, by book id. */
export const BOOKS = Object.freeze({ rr: true });

/**
 * The side cells the press found, in page order, each `{line, side, name,
 * bled, cost, enc}` as `sideLines` reads them (`line` is the printed line the
 * cell sits on, `side` its column group), and `seam: true` where the press took
 * its line, a lone label, at a page break; none where the press found no grid.
 * @param {{records: {entry: string, field: string, value: *}[], reason: string|null}} press `pressGrid`'s result
 * @returns {{line: number, side: number, name: string, bled: string, cost: string, enc: string, seam?: boolean}[]}
 */
export function rowsOf(press) {
  if (press?.reason) return [];
  const cells = new Map();
  for (const { entry, field, value } of press?.records ?? []) {
    if (!cells.has(entry)) cells.set(entry, { line: 0, side: 0, name: "", bled: "", cost: "", enc: "" });
    cells.get(entry)[field] = value;
  }
  return [...cells.values()];
}
