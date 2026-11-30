/**
 * Gear + clothing PRICE extraction (RR p131 Adventuring Equipment, p132
 * Clothing) → a name→{cost,weight6} map that enriches the gear/clothing
 * cookbook items (which carry names + descriptions but no price).
 *
 * These pages are two-column price grids (Item/Cost/Enc on each side). The
 * geometry ships; the prices come from the reader's own book. Cost is in gp,
 * converted from the gp/sp/cp the book prints.
 */
import { rowsByY, joinRuns, tidyRowName } from "./table-extract.mjs";
import { encToWeight6, labelCount } from "./weapon-tables.mjs";
import { nameKeys, singularsOf } from "../lib/vocab.mjs";

/**
 * Drop only footnote marks, never the weapon tables' `stripNoise`: it also eats
 * single-letter runs matching the side-tab and would swallow a small-capped
 * first letter. The running header has no price and is filtered out by the
 * price requirement.
 */
function dropMarks(items) {
  return items.filter((it) => it.str && it.str.trim() && !/^[*†‡]+$/.test(it.str.trim()));
}

/** Column layout for one side of a two-column grid. */
const SIDE = (nameX0, nameX1, costX, encX) => ({ nameX0, nameX1, costX, encX });

/**
 * Run gap (in page units) above which two runs of a name are separate words.
 * A name arrives as several runs and the space between words is geometry, not
 * a character: with no threshold words run together, and at too fine a
 * threshold the kerning inside a word splits it. The value sits in the middle
 * of the band that reproduces the printed spacing.
 */
const NAME_GAP = 1;

/**
 * The price grids by extraction name: the printed page each is read from, the
 * anchors that identify the page, the row tolerance, and the column bands of
 * each side (`SIDE`).
 */
export const PRICE_TABLES = Object.freeze({
  gear: {
    page: 131,
    anchors: ["Adventuring Equipment", "Adventurer"],
    rowTol: 3,
    sides: [SIDE(70, 222, 232, 290), SIDE(322, 472, 479, 537)],
  },
  clothing: {
    page: 132,
    anchors: ["Clothing", "Belt"],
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
 * word (RR p. 130).
 */
function dropCapitals(runs) {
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
const PRICE_LEAD = /^\d[\d,.\s–—-]*?\s*(?:gp|sp|cp)\b/i;

/**
 * The last amount that carries a coin unit, at the end of a string: where a
 * single price is read from (a range is read by `costOf`), and where a price
 * sharing a run with the name's tail begins. Spaces are allowed inside the figure: the run gap also lands
 * after a thousands comma.
 */
const TRAILING_AMOUNT = /(\d[\d\s,]*(?:\.\d+)?\s*(?:gp|sp|cp))\s*$/i;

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
const THOUSANDS_SPLIT = /(\d),\s+(?=\d{3}(?!\d))/g;

/**
 * The whole cell at an x-anchor: every run within tol, plus any run in `extra`,
 * in x order, joined. The nearest run alone truncates a price split across runs.
 */
function cellAt(runs, x, tol = 16, extra = []) {
  return runs
    .filter((r) => Math.abs(r.x - x) <= tol || extra.includes(r))
    .sort((a, b) => a.x - b.x)
    .map((r) => r.str.trim())
    .join("")
    .trim();
}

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
 * Extract every {name, cost, weight6, section} from a price grid (both columns).
 *
 * A price page can stack several sections under one grid, and the heading
 * above a row is the only statement of what the row is. Each row carries the
 * last heading seen, verbatim; nothing here knows which headings mean anything.
 * The figures are the row's as printed: a row sold by the count states it
 * (`count`), and its cost and weight are the whole row's.
 * @returns {{name:string, cost:number|null, weight6:number|null, section:string}[]}
 */
export function extractPrices(items, extraction) {
  const rows = rowsByY(dropMarks(items), extraction.rowTol ?? 3);
  const out = [];
  let section = "";
  for (const r of rows) {
    const names = [];
    let priced = 0;
    for (const side of extraction.sides) {
      names.push("");
      const bandRuns = r.items.filter((it) => it.x >= side.nameX0 && it.x < side.nameX1);
      // A price printed as a range or a long figure starts left of the name
      // band's edge, so its runs land in the band. A run that opens with a price
      // belongs to the cost cell, whole, however far left it begins.
      const priceRuns = bandRuns.filter((it) => PRICE_LEAD.test(it.str.trim()));
      const nameRuns = bandRuns.filter((it) => !priceRuns.includes(it));
      const raw = joinRuns(dropCapitals(nameRuns), extraction.nameGap ?? NAME_GAP).replace(/\s+/g, " ").trim();
      if (!raw || raw.length < 2) continue;
      // A price can still share one run with the name's tail (a comma-bearing
      // clothing row with a four-digit price, RR p. 130). It is taken off
      // the name and used as the cost when the cost cell came back empty. This
      // runs before the name is tidied, since the tidier treats a comma as
      // separating name parts.
      const bled = TRAILING_AMOUNT.exec(raw);
      // The tidier and the run gap both split a thousands comma into ", ";
      // a figure's group is rejoined once the name's own commas are settled.
      const name = tidyRowName(bled ? raw.slice(0, bled.index).replace(/[\s,]+$/, "") : raw).replace(THOUSANDS_SPLIT, "$1,");
      if (!name || name.length < 2) continue;
      names[names.length - 1] = name;
      // The bled reading wins when there is one: it begins at the price's first
      // digit, while the cost column's tolerance can start past it. A cell that
      // prints a range reads its lower bound (`costOf`).
      const cell = cellAt(r.items, side.costX, 16, priceRuns);
      const cost = (bled ? parseCost(bled[1]) : null) ?? costOf(cell);
      const weight6 = side.encX != null ? openEndedWeight6(cellAt(r.items, side.encX)) : null;
      // A real row must carry a price; header/section rows do not.
      if (cost == null && weight6 == null) continue;
      priced++;
      out.push({ name, cost, weight6, section, capacity: labelCapacity(name), days: labelDays(name), count: labelCount(name) });
    }
    // A section heading: nothing on the line is priced and only the first
    // column carries text. The column-heading line repeats across every column,
    // and a data row whose price failed to parse has its neighbour beside it.
    if (!priced && names[0] && names.slice(1).every((n) => !n)) section = names[0];
  }
  return out;
}

/** True when a page is the given price grid (all anchors present). */
export function isPricePage(items, extraction) {
  const joined = items.map((i) => i.str).join(" ");
  return (extraction.anchors ?? []).every((a) => joined.includes(a));
}

/**
 * Build the combined name→{cost,weight6} price map from the reader's book,
 * across every PRICE_TABLES page. `readPage(doc,n)→{items}` is injected.
 * @returns {Promise<Map<string,{cost:number|null,weight6:number|null}>>}
 */
export async function extractPriceMapFromDoc(doc, readPage) {
  const byKey = new Map();
  for (const row of await extractPriceRowsFromDoc(doc, readPage)) {
    const key = priceKey(row.name);
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), row]);
  }
  const entryOf = (row) => ({ name: row.name, cost: row.cost, weight6: row.weight6, capacity: row.capacity ?? null, days: row.days ?? null, count: row.count ?? null });
  const map = new Map();
  for (const [key, rows] of byKey) {
    // Rows printed under names that differ in their qualifier are several
    // priced items, not one: each is kept under its own key and none stands
    // for the folded key. A name printed twice keeps its first row.
    const named = rows.filter((r, i) => rows.findIndex((o) => fullKey(o.name) === fullKey(r.name)) === i);
    if (named.length === 1) map.set(key, entryOf(rows[0]));
    else for (const row of named) map.set(fullKey(row.name), entryOf(row));
  }
  return map;
}

/**
 * Every printed price row, in page order, keeping the name each was printed
 * under and the section it was printed in. The map above folds these to one
 * entry per key. `table` is the extraction that read the row; `section` is the
 * heading the page printed it under, and one extraction can read several.
 * @returns {Promise<{name:string, cost:number|null, weight6:number|null, section:string, table:string}[]>}
 */
export async function extractPriceRowsFromDoc(doc, readPage) {
  const out = [];
  for (const [table, extraction] of Object.entries(PRICE_TABLES)) {
    const guess = extraction.page ?? 1;
    const order = [];
    for (let d = 0; d <= 14; d++) {
      if (guess + d <= doc.numPages) order.push(guess + d);
      if (d && guess - d >= 1) order.push(guess - d);
    }
    const seen = new Set(order);
    for (let p = 1; p <= doc.numPages; p++) if (!seen.has(p)) order.push(p);
    for (const p of order) {
      const { items } = await readPage(doc, p);
      if (!isPricePage(items, extraction)) continue;
      for (const row of extractPrices(items, extraction)) out.push({ ...row, table });
      break; // found this extraction's page
    }
  }
  return out;
}
