/**
 * Stage 2 transform: a merchandise table's node, from the staging records the
 * entry press puts for it (`entry-press.mjs` `pressEntry`). It reads records
 * only: it opens no book and matches no word. It carries the read of the grids
 * that `importMerchandise` and its demand append (`importing/variations.mjs`)
 * take through `pressedNode` (`importing/entry-import.mjs`); `planMerchandise`
 * and `planDemand` (`merchandise-binding.mjs`) read the node's grids.
 *
 * `nodeOf` folds `facts` onto each row of a priced grid: the gold of its price
 * per stone and of its price step, read where the entry's `priceCells` states
 * them (`text-spans.mjs`, `readPriceCell`), one record per row in grid order for
 * each grid named. No coin word of the cell is matched; a price whose record
 * does not hold is left blank and one console warning names its row.
 */
import { MODULE_ID } from "../constants.mjs";
import { cookbookEntry } from "../importing/state.mjs";
import { nodeOfPress } from "./records.mjs";
import { PRICE_COLUMNS, priceCellText, readPriceCell } from "../text-spans.mjs";

/** The cookbook ids this transform stands for: the two merchandise tables and the demand table. */
export const ENTRIES = new Set(["def.merchandise.table", "def.merchandise.masterworks", "def.demand.adjustments"]);

/** The gold of one row's price columns, `facts.pricePerStoneGp` and `facts.priceStepGp`; `blank` names a column whose record does not hold. */
function priceFacts(record, cells) {
  const texts = priceCellText(cells);
  const facts = {};
  const blank = [];
  for (const column of PRICE_COLUMNS) {
    const gp = readPriceCell(record?.[column], texts[column]);
    facts[`${column}Gp`] = gp;
    if (gp === null && record?.[column] != null) blank.push(column);
  }
  return { facts, blank };
}

/**
 * One table entry's node, as the planners read an executed one, with `facts` on
 * every row of a grid the entry's `priceCells` names; null where the press read
 * nothing. The press's own rows are copied, never changed.
 * @param {{records: object[], reason: string|null, misses: number}} press `pressEntry`'s result
 * @param {string} id the entry's cookbook id
 */
export function nodeOf(press, id) {
  const node = nodeOfPress(press, id);
  const stated = cookbookEntry(id)?.entry?.priceCells;
  if (!node?.fields?.grids || !stated) return node;
  const blank = [];
  const grids = Object.fromEntries(
    Object.entries(node.fields.grids).map(([name, grid]) => {
      const records = stated[name]?.rows;
      if (!records) return [name, grid];
      return [
        name,
        {
          ...grid,
          rows: (grid?.rows ?? []).map((row, i) => {
            const read = priceFacts(records[i], row.cells);
            if (read.blank.length) blank.push(`${name} ${i} ${read.blank.join(" ")}`);
            return { ...row, facts: read.facts };
          }),
        },
      ];
    }),
  );
  if (blank.length) console.warn(`${MODULE_ID} | ${id}: a price did not read at the stated positions, left blank (${blank.join("; ")})`);
  return { ...node, fields: { ...node.fields, grids } };
}

/** Whether the entry `id` is listed in `ENTRIES`. */
export const serves = (id) => ENTRIES.has(id);
