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
 * does not hold is left blank and a blank note (`noteBlank`) names its row.
 * It also folds onto a row what `STATED` says of it: the random table's special
 * result, and the amounts and goods of a race's demand sentence by their words'
 * places.
 */
import { noteBlank } from "../blank-reads.mjs";
import { cookbookEntry } from "../importing/state.mjs";
import { parseDemand } from "../merchandise-binding.mjs";
import { normalizeGoodLabel } from "../../markets/merchandise-keys.mjs";
import { nodeOfPress } from "./records.mjs";
import { PRICE_COLUMNS, priceCellText, readPriceCell } from "../text-spans.mjs";

/** The cookbook ids this transform stands for: the two merchandise tables and the demand table. */
export const ENTRIES = new Set(["def.merchandise.table", "def.merchandise.masterworks", "def.demand.adjustments"]);

/**
 * A race's demand sentence by position, counted in words: how many it prints and, for each amount, the words the amount
 * and each good it applies to stand at, up to but not including `to`.
 * @typedef {{from: number, to: number}} Span
 * @typedef {{words: number, groups: {amount: Span, goods: Span[]}[]}} RacialSpans
 * @typedef {{key: string, cells?: Record<string, unknown>}} GridRow
 */

/**
 * What an entry's grids state by row key: `special`, the random row with no band; `racial`, each race's sentence.
 * @type {Readonly<Record<string, {special?: Record<string, string>, racial?: Record<string, RacialSpans>}>>}
 */
const STATED = Object.freeze({
  "def.merchandise.table": { special: { randomPrecious: "gems" } },
  "def.demand.adjustments": {
    racial: {
      dwarf: {
        words: 31,
        groups: [
          {
            amount: { from: 0, to: 1 },
            goods: [
              { from: 3, to: 4 },
              { from: 4, to: 6 },
              { from: 6, to: 7 },
              { from: 7, to: 8 },
              { from: 8, to: 10 },
              { from: 10, to: 12 },
              { from: 13, to: 14 },
            ],
          },
          {
            amount: { from: 14, to: 15 },
            goods: [
              { from: 17, to: 19 },
              { from: 19, to: 21 },
              { from: 21, to: 22 },
              { from: 22, to: 25 },
              { from: 25, to: 27 },
              { from: 27, to: 29 },
              { from: 30, to: 31 },
            ],
          },
        ],
      },
      elf: {
        words: 25,
        groups: [
          {
            amount: { from: 0, to: 1 },
            goods: [
              { from: 3, to: 4 },
              { from: 4, to: 6 },
              { from: 6, to: 7 },
              { from: 7, to: 8 },
              { from: 8, to: 9 },
              { from: 9, to: 10 },
              { from: 10, to: 11 },
            ],
          },
          {
            amount: { from: 11, to: 12 },
            goods: [
              { from: 14, to: 15 },
              { from: 15, to: 17 },
              { from: 17, to: 19 },
              { from: 19, to: 20 },
              { from: 20, to: 21 },
              { from: 21, to: 23 },
              { from: 24, to: 25 },
            ],
          },
        ],
      },
    },
  },
});

/**
 * The groups of one race's demand sentence: each a signed amount and the goods it applies to, as printed. `stray` is the
 * text ahead of the first amount. A sentence of another length than stated, or a stated amount that prints no signed
 * figure, gives no group and is `stray` whole, for the caller to report.
 * @param {unknown} raw the cell
 * @param {RacialSpans} [stated]
 * @returns {{groups: {amount: number, goods: string[]}[], stray: string}}
 */
export function racialGroups(raw, stated) {
  const text = normalizeGoodLabel(/** @type {string} */ (raw));
  const words = text.split(" ");
  const printed = (/** @type {Span} */ { from, to }) => words.slice(from, to).join(" ");
  const groups = (stated?.words === words.length ? stated.groups : []).flatMap(({ amount, goods }) => {
    const { value } = parseDemand(/^[+\-−–—][\d\s./½]+/u.exec(printed(amount))?.[0]);
    return value === null ? [] : [{ amount: value, goods: goods.map((at) => printed(at).replace(/[,.;]$/u, "")) }];
  });
  if (!stated || !groups.length || groups.length < stated.groups.length) return { groups: [], stray: text };
  return { groups, stray: words.slice(0, stated.groups[0]?.amount.from ?? 0).join(" ") };
}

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
 * every row something is stated of; null where the press read nothing. The press's own rows are copied, never changed.
 * @param {{records: object[], reason: string|null, misses: number}} press `pressEntry`'s result
 * @param {string} id the entry's cookbook id
 */
export function nodeOf(press, id) {
  const node = nodeOfPress(press, id);
  if (!node?.fields?.grids) return node;
  const { priceCells = {} } = /** @type {{priceCells?: Record<string, {rows?: unknown[]}>}} */ (cookbookEntry(id)?.entry ?? {});
  const { special = {}, racial = {} } = STATED[id] ?? {};
  /** @type {string[]} */
  const blank = [];
  /**
   * What is stated of one row, or null: its price, its special mark or its demand groups.
   * @param {string} name the grid
   * @param {GridRow} row
   * @param {number} i
   */
  const factsOf = (name, row, i) => {
    if (name === "racial") return racialGroups(row.cells?.["text"], racial[row.key]);
    if (special[name]) return { special: special[name] === row.key };
    const records = priceCells[name]?.rows;
    if (!records) return null;
    const read = priceFacts(records[i], row.cells);
    if (read.blank.length) blank.push(`${name} ${i} ${read.blank.join(" ")}`);
    return read.facts;
  };
  const printed = /** @type {{grids: Record<string, {rows?: GridRow[]}>}} */ (node.fields).grids;
  const grids = Object.fromEntries(
    Object.entries(printed).map(([name, grid]) => [
      name,
      {
        ...grid,
        rows: (grid.rows ?? []).map((row, i) => {
          const facts = factsOf(name, row, i);
          return facts ? { ...row, facts } : row;
        }),
      },
    ]),
  );
  if (blank.length) noteBlank(id, `a price did not read at the stated positions, left blank (${blank.join("; ")})`);
  return { ...node, fields: { ...node.fields, grids } };
}

/** Whether the entry `id` is listed in `ENTRIES`. */
export const serves = (id) => ENTRIES.has(id);
