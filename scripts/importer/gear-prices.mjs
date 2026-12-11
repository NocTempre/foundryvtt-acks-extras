/**
 * Gear + clothing PRICE rows (RR p131 Adventuring Equipment, p132 Clothing) →
 * a name→{cost,weight6} map that enriches the gear/clothing cookbook items
 * (which carry names + descriptions but no price).
 *
 * These pages are two-column price grids (Item/Cost/Enc on each side). The
 * grid press (`grid-press.mjs`) finds each page by its own columns and reads
 * each printed side into staging records; `transforms/price-grid-records.mjs`
 * folds them and `priceRowsOf` / `priceMapOf` here parse them. The geometry
 * ships; the prices come from the reader's own book. Cost is in gp, converted
 * from the gp/sp/cp the book prints. The coin-unit patterns and the name
 * helpers the press runs before it joins a name are exported from here.
 */
import { encToWeight6, labelCount } from "./weapon-tables.mjs";
import { nameKeys, singularsOf } from "../lib/vocab.mjs";

/** Column layout for one side of a two-column grid. */
const SIDE = (nameX0, nameX1, costX, encX) => ({ nameX0, nameX1, costX, encX });

/**
 * Run gap (in page units) above which two runs of a name are separate words.
 * A name arrives as several runs and the space between words is geometry, not
 * a character: with no threshold words run together, and at too fine a
 * threshold the kerning inside a word splits it. The value sits in the middle
 * of the band that reproduces the printed spacing.
 */
export const NAME_GAP = 1;

/**
 * The price grids by extraction name: the printed page each is read from (the
 * citation the cites keep; `grid-press.mjs` searches around it; the book is the
 * weapons grid's, which the importer passes in),
 * the id its staging records carry, the row tolerance, the column bands of each
 * side (`SIDE`) and the predicates a printed side must satisfy for a page to
 * count as the grid (`name`, `cost` and `enc` name the side's own cells).
 */
export const PRICE_TABLES = Object.freeze({
  gear: {
    grid: "gear",
    page: 131,
    fit: { name: "letters", cost: "price", enc: "fraction" },
    rowTol: 3,
    sides: [SIDE(70, 222, 232, 290), SIDE(322, 472, 479, 537)],
  },
  clothing: {
    grid: "clothing",
    page: 132,
    fit: { name: "letters", cost: "price" },
    rowTol: 3,
    sides: [SIDE(45, 242, 247, null), SIDE(296, 488, 493, null)],
  },
});

/** Normalise a name to a lookup key (matches the gear entries). */
export function priceKey(name) {
  return String(name ?? "")
    .toLowerCase()
    .replace(/\(.*?\)/g, "") // drop parenthetical qualifiers
    .replace(/[^a-z0-9]+/g, "");
}

/**
 * The key a printed name gives with its qualifier kept: the lookup key of rows
 * whose names differ only inside a parenthetical, which `priceKey` folds to one.
 */
export function fullKey(name) {
  return String(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/**
 * Does a printed row's name go on from the key `k`: are its first words `k`'s,
 * with at least one word or a plural ending after them? Whole words only, so a
 * short name never claims a longer word that opens with its letters.
 */
export function rowExtends(rowName, k) {
  const words = String(rowName ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  let lead = "";
  return words.some((word, i) => {
    const plural = singularsOf(word).slice(1).some((form) => lead + form === k);
    lead += word;
    return plural || (lead === k && i < words.length - 1);
  });
}

/** Exact key, then the one priced variant whose name extends it; null for none or several. */
function lookup(map, k) {
  if (map.has(k)) return map.get(k);
  const variants = [...map.values()].filter((row) => rowExtends(row.name, k));
  return variants.length === 1 ? variants[0] : null;
}

/** The one row printed under another form of the name (`nameKeys`: inverted at its comma, one of two names a slash joins); null for none or several. */
function otherForm(map, name) {
  const keys = nameKeys(name);
  const rows = [...map.values()].filter((row) => [...nameKeys(row.name)].some((key) => keys.has(key)));
  return rows.length === 1 ? rows[0] : null;
}

/**
 * Look up a gear/clothing entry's price. Exact key first; then an unambiguous
 * prefix: exactly one priced variant whose name extends the entry's; then the
 * one row that prints the name in another form. A category with several priced
 * variants returns null, since it is not one priced item.
 * A name that states its qualifier is read with it first, so one of several
 * rows sharing a folded key is found by its own qualifier.
 * @returns {{cost:number|null, weight6:number|null}|null}
 */
export function priceFor(map, name) {
  const k = priceKey(name);
  if (!k) return null;
  const full = fullKey(name);
  return (full !== k ? lookup(map, full) : null) ?? lookup(map, k) ?? otherForm(map, name);
}

/** A price in gp from a gp/sp/cp amount (a trailing note is ignored); null for "Varies" or a blank cell. */
export function parseCost(text) {
  // Thousands separators go first: left in, they end the number early.
  // No \b after the group: the unit follows the digits with no boundary.
  const s = String(text ?? "").replace(/(\d)[,\s]+(?=\d{3}(?!\d))/g, "$1").trim();
  if (!s || /var/i.test(s)) return null;
  const m = s.match(/(\d+(?:\.\d+)?)\s*(gp|sp|cp)/i);
  if (!m) {
    const bare = s.match(/(\d+(?:\.\d+)?)/);
    return bare ? Number(bare[1]) : null;
  }
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  return unit === "sp" ? n / 10 : unit === "cp" ? n / 100 : n;
}

/**
 * The stone a row's printed label says its item holds, or null when the label
 * states none: a parenthetical that opens "holds", then a whole, decimal or
 * fractional figure and "stone" or "st.". Only the pattern ships; the figure
 * is the reader's page.
 */
export function labelCapacity(name) {
  const m = /\(\s*holds\s+(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+))?\s*(?:stones?|st)\b\.?\s*\)/i.exec(String(name ?? ""));
  if (!m) return null;
  const stone = m[2] ? Number(m[1]) / Number(m[2]) : Number(m[1]);
  return Number.isFinite(stone) && stone >= 0 ? stone : null;
}

/**
 * Runs with their drop capitals restored: the grids set each capital as a run
 * of one small-cap letter, which extracts lowercase, against the rest of its
 * word (RR p. 130). The press runs it on a side's name runs before it joins
 * them.
 */
export function dropCapitals(runs) {
  const ordered = [...runs].sort((a, b) => a.x - b.x);
  return ordered.map((run, i) => {
    const next = ordered[i + 1];
    const opens = /^[a-z]$/.test(run.str) && next && /^[a-z]/.test(next.str) && next.x - (run.x + (run.w ?? 0)) <= NAME_GAP;
    return opens ? { ...run, str: run.str.toUpperCase() } : run;
  });
}

/** The number words a label may state a count in. Structure: the words of the language, not a page's figures. */
const COUNT_WORDS = Object.freeze({
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
});

/** Days in a week: a calendar concept the rows count in, not a printed value. */
const DAYS_PER_WEEK = 7;

/** A parenthetical stating a duration: a count (digits or a word) and a week or day unit. */
const DURATION = /\(\s*(\d+|[a-z]+)\s*[- ]?\s*(weeks?|days?)\s*\)/i;

/**
 * The days a row's printed label says one unit of its item lasts, or null when
 * the label states none: a parenthetical holding a whole count (digits, or the
 * words one to twelve) and "week" or "day", plural or not. A week is seven
 * days. Only the pattern ships; the count is the reader's page.
 */
export function labelDays(name) {
  const m = DURATION.exec(String(name ?? ""));
  if (!m) return null;
  const count = /^\d+$/.test(m[1]) ? Number(m[1]) : COUNT_WORDS[m[1].toLowerCase()];
  if (!Number.isFinite(count) || count <= 0) return null;
  return /^week/i.test(m[2]) ? count * DAYS_PER_WEEK : count;
}

/**
 * The capacity a price lookup states for the entry `name`: the matched row's
 * own, and only when that row IS the entry. `priceFor` falls back to the one
 * variant whose key extends the entry's, and a variant's label states the
 * variant's capacity, not the entry's.
 * @param {{name:string, capacity?:number|null}|null} priced what `priceFor` returned
 * @returns {number|null}
 */
export function capacityFor(priced, name) {
  return priced?.capacity != null && priceKey(priced.name) === priceKey(name) ? priced.capacity : null;
}

/**
 * The days one unit lasts that a price lookup states for the entry `name`,
 * under `capacityFor`'s rule: the matched row's own, and only when that row IS
 * the entry. The row's name is read up to its duration parenthetical, so text
 * after it never decides which entry the row is.
 * @param {{name:string, days?:number|null}|null} priced what `priceFor` returned
 * @returns {number|null}
 */
export function daysFor(priced, name) {
  if (priced?.days == null) return null;
  const label = String(priced.name ?? "");
  const m = DURATION.exec(label);
  return m && priceKey(label.slice(0, m.index)) === priceKey(name) ? priced.days : null;
}

/**
 * A run that opens with a price: an amount, or a range of amounts, ending in a
 * coin unit. Name text never opens that way, so a run of this shape is the cost
 * cell's wherever its left edge falls.
 */
export const PRICE_LEAD = /^\d[\d,.\s–—-]*?\s*(?:gp|sp|cp)\b/i;

/**
 * The last amount that carries a coin unit, at the end of a string: where a
 * single price is read from (a range is read by `costOf`), and where a price
 * sharing a run with the name's tail begins. Spaces are allowed inside the figure: the run gap also lands
 * after a thousands comma.
 */
export const TRAILING_AMOUNT = /(\d[\d\s,]*(?:\.\d+)?\s*(?:gp|sp|cp))\s*$/i;

/**
 * A cost cell that prints a range: a figure with or without its own coin unit,
 * a dash, and a closing figure that carries the unit. A figure without a unit
 * of its own takes the closing one.
 */
const COST_RANGE = /^(\d[\d\s,]*(?:\.\d+)?)\s*(gp|sp|cp)?\s*[–—-]\s*\d[\d\s,]*(?:\.\d+)?\s*(gp|sp|cp)\s*$/i;

/**
 * A cost cell → gp, where a range reads as its lower printed bound (as the
 * encumbrance cell does, `openEndedWeight6`): the range's first figure. Any
 * other cell reads as its last amount that carries a unit.
 */
function costOf(cell) {
  const range = COST_RANGE.exec(String(cell ?? "").trim());
  if (range) return parseCost(`${range[1]}${range[2] ?? range[3]}`);
  return parseCost(TRAILING_AMOUNT.exec(cell)?.[1] ?? cell);
}

/** A thousands comma a name's tidying or a run gap left as ", ": a digit, the comma, a space, a three-digit group. */
export const THOUSANDS_SPLIT = /(\d),\s+(?=\d{3}(?!\d))/g;

/**
 * An encumbrance cell → weight6, where a range ("a – b") or a plus form ("a+")
 * reads as its lower printed bound: the range's first figure, or the plus
 * form's figure. Any other cell reads as `encToWeight6` does, so "By Weight"
 * and a dash stay null.
 */
function openEndedWeight6(cell) {
  const open = String(cell ?? "").trim().match(/^(\d+(?:\s*\/\s*\d+)?)\s*(?:\+|[–—-]\s*\d.*)$/);
  return encToWeight6(open ? open[1] : cell);
}


/**
 * Every printed price row of a price grid, in page order, keeping the name each
 * was printed under and the section it was printed in, from the raw side cells
 * the grid press found (`transforms/price-grid-records.mjs` `rowsOf`: `line`,
 * `side`, `name`, `bled`, `cost`, `enc`). `table` is the grid that read the row.
 *
 * A price page can stack several sections under one grid, and the heading
 * above a row is the only statement of what the row is. Each row carries the
 * last heading seen, verbatim; nothing here knows which headings mean anything.
 * A heading is a printed line nothing on which is priced and only the first
 * side carries text: the column-heading line repeats across every side, and a
 * data row whose price failed to parse has its neighbour beside it. The figures
 * are the row's as printed: a row sold by the count states it (`count`), and its
 * cost and weight are the whole row's. A price that bled into the name's text
 * wins over the cost cell, which begins past it; a cell that prints a range
 * reads its lower bound (`costOf`). A side with neither a cost nor a weight is
 * no price row.
 * @param {{line: number, side: number, name: string, bled: string, cost: string, enc: string}[]} raw
 * @param {string} table the grid id the rows came from
 * @returns {{name:string, cost:number|null, weight6:number|null, section:string, capacity:number|null, days:number|null, count:number|null, table:string}[]}
 */
export function priceRowsOf(raw, table) {
  const out = [];
  let section = "";
  let at = 0;
  const cells = raw ?? [];
  while (at < cells.length) {
    let end = at;
    while (end < cells.length && cells[end].line === cells[at].line) end++;
    const line = cells.slice(at, end);
    at = end;
    let priced = 0;
    for (const cell of line) {
      const cost = (cell.bled ? parseCost(cell.bled) : null) ?? costOf(cell.cost);
      const weight6 = openEndedWeight6(cell.enc);
      // A real row must carry a price; header/section rows do not.
      if (cost == null && weight6 == null) continue;
      priced++;
      out.push({ name: cell.name, cost, weight6, section, capacity: labelCapacity(cell.name), days: labelDays(cell.name), count: labelCount(cell.name), table });
    }
    if (!priced && line[0]?.side === 0 && line.length === 1) section = line[0].name;
  }
  return out;
}

/**
 * The combined name→{cost,weight6} price map of price rows (`priceRowsOf`),
 * one entry per key. Rows printed under names that differ in their qualifier
 * are several priced items, not one: each is kept under its own key and none
 * stands for the folded key. A name printed twice keeps its first row.
 * @param {{name:string, cost:number|null, weight6:number|null, capacity?:number|null, days?:number|null, count?:number|null}[]} rows
 * @returns {Map<string,{name:string, cost:number|null, weight6:number|null, capacity:number|null, days:number|null, count:number|null}>}
 */
export function priceMapOf(rows) {
  const byKey = new Map();
  for (const row of rows) {
    const key = priceKey(row.name);
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), row]);
  }
  const entryOf = (row) => ({ name: row.name, cost: row.cost, weight6: row.weight6, capacity: row.capacity ?? null, days: row.days ?? null, count: row.count ?? null });
  const map = new Map();
  for (const [key, group] of byKey) {
    const named = group.filter((r, i) => group.findIndex((o) => fullKey(o.name) === fullKey(r.name)) === i);
    if (named.length === 1) map.set(key, entryOf(group[0]));
    else for (const row of named) map.set(fullKey(row.name), entryOf(row));
  }
  return map;
}
