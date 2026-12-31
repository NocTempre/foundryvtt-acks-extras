/**
 * Table extraction — materialize a ruledata TABLE from the seat's own PDF.
 *
 * Doctrine (docs/importer/COOKBOOK.md, docs/importer/PIPELINE.md): the extraction ships **geometry
 * and patterns, never values**. An extraction says which book, which page, where
 * the row labels stop and the cells begin, and how to parse each cell — all
 * derived structural metadata that reproduces nothing without the source.
 * The dice, numbers and wages are read live from the reader's book and only
 * ever persist in their world (via the ruledata-import contract).
 *
 * Pure module: no Foundry imports. Runs in the browser (against a connected
 * PDF's pageItems) and in Node (the dev tools under `tools/importer/`).
 */
import { BOOKS } from "./books.mjs";
import { cellPatternOf } from "../lib/rules/cell-types.mjs";
import { extractPageCells } from "./page-cells.mjs";
import { findHeading, holdsKey, keyTokenAt } from "./printed-name.mjs";
import { readStatedRow, readStatedRows, rowTake } from "./prose-rows.mjs";
import { readParagraphs } from "./prose-paragraphs.mjs";

/**
 * Cluster a page's text items into rows by y proximity.
 * @template {{x: number, y: number}} T
 * @param {T[]} items
 * @param {number} [tol]
 * @returns {{y: number, items: T[]}[]}
 */
export function rowsByY(items, tol = 3) {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  /** @type {{y: number, items: T[]}[]} */
  const rows = [];
  for (const it of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(it.y - last.y) <= tol) {
      last.items.push(it);
      last.y = (last.y * (last.items.length - 1) + it.y) / last.items.length;
    } else {
      rows.push({ y: it.y, items: [it] });
    }
  }
  for (const r of rows) r.items.sort((a, b) => a.x - b.x);
  return rows;
}

/**
 * Join a row's runs into one string.
 *
 * Runs concatenate BLIND by default, because a small-cap opening letter is one
 * word split across two runs and a space there would be wrong.
 *
 * `gapMin` opts an extraction into a GAP-AWARE join: where the next run starts more
 * than that many points past the end of the previous one, the page is showing a
 * word space the text layer does not carry, so one is inserted. The JJ sets its
 * class lists in small caps, which arrive as one run per word part. The
 * threshold is an extraction's own number rather than a constant here: it is page
 * geometry, like every other bound in an extraction.
 */
export const joinRuns = (runs, gapMin = null) => {
  if (gapMin == null) return runs.map((r) => r.str).join("").replace(/\s+/g, " ").trim();
  let out = "";
  let prev = null;
  for (const run of runs) {
    if (prev && run.x - (prev.x + (prev.w ?? 0)) > gapMin) out += " ";
    out += run.str;
    prev = run;
  }
  return out.replace(/\s+/g, " ").trim();
};

/**
 * The printed name as a name: the grids small-caps the opening letter of each
 * comma-separated part, which extracts lowercase (RR p. 130). Only that letter
 * is restored; no other capital is added.
 */
export function tidyRowName(name) {
  return String(name ?? "")
    .split(",")
    .map((part) => part.trim().replace(/^([a-z])/, (c) => c.toUpperCase()))
    .filter(Boolean)
    .join(", ");
}

/**
 * Stable camelCase key for a printed row/column label, shared by the grid
 * executor, the template compiler and the importer so the same label always
 * yields the same key. Parentheticals carrying digits or no letters are
 * dropped; purely alphabetic ones are kept, so two labels that differ only by
 * a qualifier never collide. Trailing colons and XP-star marks never
 * contribute.
 */
export function slugLabel(label) {
  let s = String(label ?? "").trim().replace(/:\s*$/, "");
  // Parentheticals that are ANNOTATION (roll bands, cost marks, "varies")
  // drop; purely alphabetic qualifiers stay.
  s = s.replace(/\(([^)]*)\)/g, (_, inner) => {
    const t = inner.trim();
    return /\d/.test(t) || !/[a-z]/i.test(t) || /varies/i.test(t) || /^[^a-z]/i.test(t) ? " " : ` ${t} `;
  });
  const words = s.split(/[^a-zA-Z0-9]+/).filter(Boolean);
  return words.map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join("");
}

/** Apply a cell pattern to a joined string. Patterns are a fixed library. */
export function applyCellPattern(text, pattern = "raw") {
  const t = text.trim();
  switch (pattern) {
    case "raw":
      return t;
    case "rawCapital":
      // A name whose small-capital opening was set in one run with the rest of its word keeps its capital.
      return t.replace(/^[a-z]/, (c) => c.toUpperCase());
    case "tidyNames":
      // A comma list of printed names, each part's small-capped opening letter
      // restored (`tidyRowName`).
      return tidyRowName(t);
    case "int": {
      // A figure printed with a typographic minus, en dash or em dash keeps
      // its sign; the leftmost figure is read, so "10–20" is 10.
      const m = t.replace(/[−–—]/g, "-").match(/-?\d[\d,]*/);
      return m ? parseInt(m[0].replace(/,/g, ""), 10) : null;
    }
    case "num": {
      const m = t.replace(/[−–—]/g, "-").match(/-?\d[\d,]*(?:\.\d+)?/);
      return m ? Number(m[0].replace(/,/g, "")) : null;
    }
    case "dashNull":
      return t === "-" || t === "—" || t === "" ? null : t;
    case "intDash": {
      if (t === "-" || t === "—" || t === "") return null;
      const m = t.replace(/[−–—]/g, "-").match(/[+-]?\d[\d,]*/);
      return m ? parseInt(m[0].replace(/,/g, ""), 10) : null;
    }
    case "dashZero": {
      // A count grid prints a dash for none: the cell is a zero, not a blank.
      // A footnote mark on the number is not part of it.
      if (t === "-" || t === "—" || t === "–") return 0;
      const m = t.match(/\d[\d,]*/);
      return m ? parseInt(m[0].replace(/,/g, ""), 10) : null;
    }
    case "refListLower": {
      // A comma list of class names (JJ 118) -> lowercased entries.
      return t.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
    }
    case "wordList": {
      // A list of kinds in a sentence's shape: commas, a closing "and", quoted
      // words, a bracket of examples and the word "items" after a kind are the
      // setting, not the kinds. A cell that reads "none" is an empty list, which
      // is a row that was read and holds nothing.
      // "x, y, and “z” items (e.g. w)" -> ["x","y","z"]
      const words = t
        .toLowerCase()
        .replace(/\([^)]*\)?/g, " ")
        .replace(/[“”"‘’]/g, "")
        .split(/,|\band\b/)
        .map((x) => x.replace(/\bitems?\b/g, "").replace(/\s+/g, " ").trim())
        .filter(Boolean);
      return words.length === 1 && words[0] === "none" ? [] : words;
    }
    case "spreadBand": {
      // "a, b, c" | "a, b" | "n+" (a name may trail) -> {min, max};
      // an open "+" spread leaves max null.
      const open = t.match(/^(\d+)\s*\+/);
      if (open) return { min: +open[1], max: null };
      const nums = [...t.matchAll(/\d+/g)].map((m) => +m[0]);
      if (!nums.length) return undefined;
      return { min: Math.min(...nums), max: Math.max(...nums) };
    }
    case "rollBandNested": {
      // A band label that may carry the outer face its inner band hangs from:
      // "n a-b" -> {min: n, max: n, parent: n, sub: {min: a, max: b}}; any other
      // label reads as `rollBand`. A band printed bare ("a-b") is an inner band
      // whose outer face stands on another line; the binding places it.
      const nested = t.match(/^(\d+)\s+(\d+)\s*[-–—]\s*(\d+)$/);
      if (nested) return { min: +nested[1], max: +nested[1], parent: +nested[1], sub: { min: +nested[2], max: +nested[3] } };
      return applyCellPattern(t, "rollBand");
    }
    case "labelText": {
      // The label as printed, for a caption read as data: -> {label}.
      return t ? { label: t.replace(/\s+/g, " ") } : null;
    }
    case "rollBand": {
      // "a-b" | "n or lower" | "a–b" -> {min?, max?}
      const range = t.match(/(\d+)\s*[-–]\s*(\d+)/);
      if (range) {
        let min = +range[1], max = +range[2];
        if (max < min) max += 100; // a d100 band's top prints as 00
        return { min, max };
      }
      const lower = t.match(/(\d+)\s*or lower/i);
      if (lower) return { max: +lower[1] };
      const higher = t.match(/(\d+)\s*(?:\+|or higher)/i);
      if (higher) return { min: +higher[1] };
      const single = t.match(/^(\d+)$/);
      return single ? { min: +single[1], max: +single[1] } : null;
    }
    case "wagePeriod": {
      const m = t.match(/day|week|month|year/i);
      return m ? m[0].toLowerCase() : null;
    }
    case "gpPerUnit": {
      // "Ngp/unit" | "Nsp/unit" -> {wage, wageUnit}, the wage in gp
      const m = t.match(/([\d,.]+)\s*(gp|sp)\s*\/\s*(.+)/i);
      if (!m) return null;
      const wage = Number(m[1].replace(/,/g, "")) * (m[2].toLowerCase() === "sp" ? 0.1 : 1);
      return { wage, wageUnit: m[3].trim().replace(/\s+/g, "") };
    }
    case "diceFormula": {
      // "NdM+Kgp" amid prose -> "NdM+K"
      const m = t.match(/\d+d\d+(?:\s*[+x×]\s*\d+)?/);
      return m ? m[0].replace(/\s+/g, "") : null;
    }
    case "agePlus": {
      // Age-ladder cell: "N" | "N+" (column cap) | "-" (class caps earlier).
      // Stray superscript footnote glyphs y-merge in — letters are never data.
      const s = t.replace(/[^\d+\-]/g, "");
      if (!s || s === "-") return null;
      const m = s.match(/^(\d+)\+?$/);
      return m ? Number(m[1]) : null;
    }
    case "ageBand": {
      // "a-b" -> [a,b]; "n+" -> [n,999] (open-ended top band)
      const range = t.match(/(\d+)\s*[-–]\s*(\d+)/);
      if (range) return [Number(range[1]), Number(range[2])];
      const open = t.match(/(\d+)\s*\+/);
      return open ? [Number(open[1]), 999] : null;
    }
    case "hdCell": {
      // "n/m H|d|(k hp)" drop-cap runs -> "n/m HD (k hp)"
      return t.replace(/\s*h\s*d\s*/i, " HD ").replace(/\s*\(/, " (").replace(/\s+/g, " ").trim() || null;
    }
    case "romanClass": {
      // A drop-capped "class <numeral>" label -> the numeral's value; takes the LAST roman numeral
      const m = [...t.matchAll(/lass\s*([IVX]+)/gi)].pop();
      if (!m) return null;
      const ROMAN = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
      return ROMAN[m[1].toUpperCase()] ?? null;
    }
    case "milesBand": {
      // A distance band label of the ladder RR 274 prints: "N miles or less"
      // -> {min:0,max:N}; "A - B miles" -> {min:A,max:B}; "N miles or more"
      // -> {min:N,max:null} (open top).
      const n = (v) => Number(String(v).replace(/,/g, ""));
      const less = t.match(/(\d[\d,]*)\s*miles?\s*or\s*less/i);
      if (less) return { min: 0, max: n(less[1]) };
      const more = t.match(/(\d[\d,]*)\s*miles?\s*or\s*more/i);
      if (more) return { min: n(more[1]), max: null };
      const range = t.match(/(\d[\d,]*)\s*[–—-]\s*(\d[\d,]*)\s*miles?/i);
      return range ? { min: n(range[1]), max: n(range[2]) } : null;
    }
    case "costBand": {
      // A price band label (RR 124): "Ngp or less" -> {minCost:0,maxCost:N};
      // "A – Bgp" -> {minCost:A,maxCost:B}; "Ngp or more" or "Ngp+" ->
      // {minCost:N,maxCost:null} (open top)
      const n = (s) => Number(s.replace(/,/g, ""));
      const less = t.match(/(\d[\d,]*)\s*gp\s*or\s*less/i);
      if (less) return { minCost: 0, maxCost: n(less[1]) };
      const more = t.match(/(\d[\d,]*)\s*gp\s*(?:\+|or\s*more)/i);
      if (more) return { minCost: n(more[1]), maxCost: null };
      const range = t.match(/(\d[\d,]*)\s*[–-]\s*(\d[\d,]*)\s*gp/i);
      return range ? { minCost: n(range[1]), maxCost: n(range[2]) } : null;
    }
    case "familiesBand": {
      // A settlement row's family-count band in parentheses (RR 352): "(A – B)"
      // -> {min,max}; "(N+)" -> open top
      const range = t.match(/\((\d[\d,]*)\s*[–-]\s*(\d[\d,]*)\)/);
      if (range) return { min: Number(range[1].replace(/,/g, "")), max: Number(range[2].replace(/,/g, "")) };
      const open = t.match(/\((\d[\d,]*)\s*\+\)/);
      return open ? { min: Number(open[1].replace(/,/g, "")), max: null } : null;
    }
    case "countBand": {
      // A count band as a population or vassal ladder prints it, bare:
      // "A – B" -> {min, max}; "N or more" | "N+" -> max null; "N or fewer" ->
      // min null; a lone "N" -> both. A K or M scales its figure, and a "+"
      // after the upper figure opens the band above it.
      const FIG = "(\\d[\\d,]*(?:\\.\\d+)?)\\s*([km])?(?![a-z])";
      const n = (s, unit) => Math.round(Number(s.replace(/,/g, "")) * ({ k: 1e3, m: 1e6 }[unit?.toLowerCase()] ?? 1));
      const range = t.match(new RegExp(`^${FIG}\\s*[–—-]\\s*${FIG}\\s*(\\+)?`, "i"));
      if (range) return { min: n(range[1], range[2]), max: range[5] ? null : n(range[3], range[4]) };
      const more = t.match(new RegExp(`^${FIG}\\s*(?:\\+|or\\s+(?:more|greater|higher|above))`, "i"));
      if (more) return { min: n(more[1], more[2]), max: null };
      const fewer = t.match(new RegExp(`^${FIG}\\s*or\\s+(?:fewer|less|lower|below)`, "i"));
      if (fewer) return { min: null, max: n(fewer[1], fewer[2]) };
      const single = t.match(new RegExp(`^${FIG}$`, "i"));
      return single ? { min: n(single[1], single[2]), max: n(single[1], single[2]) } : null;
    }
    case "gpRate": {
      // A coin rate per unit as a revenue or expense table prints it:
      // "A – Bgp / unit" | "Nsp/ unit" -> {min, max, per}, in gp. A cell
      // holding a word instead of a rate is a rate set elsewhere: null.
      const m = t.match(/^(\d[\d,]*(?:\.\d+)?)\s*(?:[–—-]\s*(\d[\d,]*(?:\.\d+)?)\s*)?(gp|sp|cp)\s*\/\s*(.+)$/i);
      if (!m) return null;
      const scale = { gp: 1, sp: 0.1, cp: 0.01 }[m[3].toLowerCase()];
      const gp = (s) => Math.round(Number(s.replace(/,/g, "")) * scale * 100) / 100;
      return { min: gp(m[1]), max: gp(m[2] ?? m[1]), per: m[4].trim().replace(/\s+/g, " ").toLowerCase() };
    }
    case "signedList": {
      // A modifier cell of one figure, or one per band its row names,
      // slash-separated: "+a" -> [a]; "-a/-b/-c" -> [-a, -b, -c].
      const parts = t.replace(/[−–—]/g, "-").split("/").map((s) => s.trim());
      return parts.every((s) => /^[-+]?\d+$/.test(s)) ? parts.map(Number) : null;
    }
    case "leaderStats": {
      // A leader's cell of three lines joined by a space, the armour class and
      // its armour in brackets, the rating and hit points, then the damage die
      // and the modifier a weapon adds: -> {ac, armour, hd, hp, die, dmg}.
      // `armour`, `die` and `dmg` are null where the cell prints none (`dmg`
      // is the printed signed figure, never a default); `hd` is the rating as
      // printed ("n", "n+m", "n-m"). A small-caps "AC" and "HD" arrive with
      // their letters apart. A cell that does not read is null.
      const s = t.replace(/[−–—]/g, "-").replace(/\s+/g, " ");
      const m = s.match(/^a\s*c\s*(-?\d+)\s*(?:\(([^)]*)\))?\s*(\d+(?:\s*\/\s*\d+|\s*[+-]\s*\d+)?)\s*h\s*d\s*,?\s*(\d+)\s*hp\b\s*(.*)$/i);
      if (!m) return null;
      const die = m[5].match(/\d+\s*d\s*\d+(?:\s*[+-]\s*\d+)?/i);
      const weapon = m[5].match(/by\s*weapon\s*([+-]\s*\d+)?/i);
      return {
        ac: Number(m[1]),
        armour: m[2] ? m[2].replace(/\s+/g, " ").trim() || null : null,
        hd: m[3].replace(/\s+/g, ""),
        hp: Number(m[4]),
        die: die ? die[0].replace(/\s+/g, "") : null,
        dmg: weapon?.[1] ? Number(weapon[1].replace(/\s+/g, "")) : null,
      };
    }
    case "labelInt": {
      // A row whose whole label is one integer, read as a `labelPattern`:
      // "N" -> {label: N}. The row's figure comes off the page, so the row's
      // key can be an ordinal and carry no printed number.
      const m = t.match(/^\d+$/);
      return m ? { label: parseInt(m[0], 10) } : null;
    }
    case "parenthetical": {
      // A label that carries its own note in brackets, read as a
      // `labelPattern`: "Label (note)" -> {note: "note"}. A bracket the line
      // cut off before its close still reads.
      const m = t.match(/\(([^)]*)\)?/);
      const note = m ? m[1].replace(/\s+/g, " ").trim() : "";
      return note ? { note } : null;
    }
    default:
      return t;
  }
}

/**
 * A windowed grid cell that holds several figures, cut into named cells:
 * `[key, value]` pairs, one per part of `split.parts` (`{key, pattern}`, each
 * part read by its own cell pattern). `split.at` is the cut as a pattern (a
 * separator, or a zero-width boundary such as the one between a letter and a
 * digit); a part the cell does not hold is null. With `split.when` (the name of
 * a flag in the row spec's `set`) the cut is made only on a row whose flag is
 * true; any other row's cell is read whole into the first part, so a cell that
 * prints the separator as part of one figure is not cut.
 * @param {string} text the joined cell
 * @param {{at: string, parts: {key: string, pattern?: string}[], when?: string}} split
 * @param {Record<string, unknown>} [set] the row spec's `set`
 * @returns {[string, unknown][]}
 */
export function splitCell(text, split, set = {}) {
  const cut = !split.when || set[split.when] === true;
  const bits = (cut ? String(text).split(new RegExp(split.at)) : [text]).map((s) => String(s ?? "").trim());
  return split.parts.map(({ key, pattern = "raw" }, i) => [key, bits[i] ? applyCellPattern(bits[i], pattern) : null]);
}

/** The words that are a number of their own in a label. */
const NUMBER_WORDS = Object.freeze({ half: "0.5", halve: "0.5", halves: "0.5", double: "2", triple: "3" });

/**
 * The numbers a label prints, dice whole and in the page's order, a comma between each.
 * @param {string} text
 * @returns {string}
 */
export function numbersIn(text) {
  const said = text.toLowerCase().replaceAll(/[a-z]+/gu, (word) => /** @type {Record<string, string>} */ (NUMBER_WORDS)[word] ?? word);
  // A minus is set as any dash, a bonus with spaces round it, and a thousand with its comma.
  // A fraction is one number, and none of the dice it is added to.
  const whole = said.replaceAll(/\+\s*(?=\d+\/)/gu, " ").replaceAll(/\d+\/\d+/gu, (part) => {
    const [over, under] = part.split("/").map(Number);
    return String((over ?? 0) / (under ?? 1));
  });
  const plain = whole.replaceAll(/\s?[−–-]\s?(?=\d)/gu, "-").replaceAll(/\s?\+\s?(?=\d)/gu, "+").replaceAll(/(?<=\d),(?=\d{3})/gu, "");
  return [...plain.matchAll(/\d+d\d+(?:[+-]\d+\b)?|\d+(?:\.\d+)?/gu)].map(([number]) => number).join(", ");
}

/** A cell that opens with a multiplication sign before its figure. */
const TIMES_MARK = /^\s*[×x]\s*\d/u;

/**
 * The number a cell prints where it is one plain figure, a multiplication sign or a sign before it allowed; null where it says more.
 * @param {string} text the joined cell
 * @returns {number | null}
 */
function plainFigure(text) {
  // A space after a digit parts two figures, so the cell is not one.
  if (/[\d.,]\s/u.test(text.trim())) return null;
  const printed = text.replaceAll(/\s/gu, "");
  if (!/^[×x]?[+−–-]?\d[\d,]*(?:\.\d+)?$/u.test(printed)) return null;
  return Number(printed.replaceAll(/[×x+,]/gu, "").replace(/[−–]/u, "-"));
}

/**
 * The runs with each raised one, an ordinal's ending set small above its line, put on the line of the run it follows,
 * so it joins the word it belongs to. A raised run opens where that run ends, is smaller, and stands within `lift` points above it.
 * With no `lift` the runs are returned as they are.
 * @template {{str: string, x: number, y: number, w?: number, h?: number}} T
 * @param {T[]} runs
 * @param {number} [lift]
 * @returns {T[]}
 */
function raisedRuns(runs, lift) {
  if (!lift) return runs;
  return runs.map((run) => {
    const base = runs.find((it) => (it.h ?? 0) > (run.h ?? 0) && Math.abs(it.x + (it.w ?? 0) - run.x) < 1 && it.y > run.y && it.y - run.y <= lift);
    return base ? { ...run, y: base.y } : run;
  });
}

/**
 * Whether a run at `x` stands in the label zone: left of `labelMaxX`, and not left of `labelMinX` where one is stated.
 * @param {number} x
 * @param {{labelMinX?: number, labelMaxX: number}} extraction
 * @returns {boolean}
 */
const inLabelZone = (x, { labelMinX = -Infinity, labelMaxX }) => x >= labelMinX && x < labelMaxX;

/**
 * Fills each blank cell of a `down` column with the cell above it.
 * @param {Record<string, Record<string, unknown>>} rows
 * @param {{key: string, down?: boolean}[]} columns
 * @returns {void}
 */
function repeatDown(rows, columns) {
  for (const { key } of columns.filter(({ down }) => down)) {
    /** @type {unknown} */
    let above = null;
    for (const row of Object.values(rows)) {
      if ((row[key] ?? "") === "") row[key] = above;
      above = row[key];
    }
  }
}

/**
 * The PDF page an extraction's search starts on: its `pdfPage`, else its
 * `printedPage` moved past its book's front matter (`printedOffset`). An extraction
 * cites the folio a reader turns to; the search needs the PDF page.
 */
export function pdfGuess(extraction) {
  if (extraction.pdfPage != null) return extraction.pdfPage;
  if (extraction.printedPage == null) return 1;
  return extraction.printedPage + (BOOKS[extraction.book]?.printedOffset ?? 0);
}

/**
 * Find the PDF page for an extraction by locating its header text. `readPage(n)`
 * returns that page's `{items}` (the caller wires it to pageItems + the book).
 * Searches a window around the cited page first, then the whole book.
 */
export async function findPage(extraction, numPages, readPage) {
  const guess = pdfGuess(extraction);
  const order = [];
  for (let d = 0; d <= (extraction.searchRadius ?? 8); d++) {
    if (guess + d <= numPages) order.push(guess + d);
    if (d && guess - d >= 1) order.push(guess - d);
  }
  const seen = new Set(order);
  for (let p = 1; p <= numPages; p++) if (!seen.has(p)) order.push(p);
  for (const p of order) {
    const { items } = await readPage(p);
    const text = items.map((i) => i.str).join(" ");
    if (text.includes(extraction.locate)) return { page: p, items };
  }
  return null;
}

/**
 * `wrapRows.centered`: a grid whose rows differ in height and whose label (or
 * any cell) is centred on its own row. A tall row's first lines sit nearer a
 * short row's label above it than their own, so nearest-label joining hands them
 * to the wrong row. The lines between two claimed rows are instead split so
 * that the upper row's lines, its own included, centre on its label: the split
 * that puts their mean y nearest the label's is taken, top row to bottom, and
 * the rest go to the row below. Lines above the first row and below the last
 * join it only within `tol`. Fills `blocks` (claimed row index → its lines).
 */
function centreWrapLines(rows, claimed, blocks, start, end, extraction, tol) {
  const free = [];
  for (let i = start; i < end; i++) {
    if (blocks.has(i)) continue;
    const r = rows[i];
    if (r.items.length && !r.items.some((it) => it.x < extraction.labelMaxX)) free.push(i);
  }
  const first = claimed[0];
  const last = claimed[claimed.length - 1];
  let carry = free.filter((i) => i < first && Math.abs(rows[first].y - rows[i].y) <= tol);
  claimed.forEach((idx, k) => {
    const lines = [...carry.map((i) => rows[i]), ...blocks.get(idx)];
    carry = [];
    const below = free.filter((i) => i > idx && (k + 1 < claimed.length ? i < claimed[k + 1] : i > last && Math.abs(rows[i].y - rows[idx].y) <= tol));
    let take = 0;
    if (k + 1 < claimed.length) {
      const centre = (n) => Math.abs([...lines, ...below.slice(0, n).map((i) => rows[i])].reduce((s, r) => s + r.y, 0) / (lines.length + n) - rows[idx].y);
      for (let n = 1; n <= below.length; n++) if (centre(n) < centre(take)) take = n;
      carry = below.slice(take);
    } else take = below.length;
    for (const i of below.slice(0, take)) lines.push(rows[i]);
    blocks.set(idx, lines);
  });
}

/**
 * `wrapRows`: the lines of a cell printed over several lines. The label sits
 * on one of them and the rest carry no run left of `labelMaxX`; each such line
 * between the grid's first and last claimed rows joins the claimed row nearest
 * it by y, and one outside them joins only within `wrapRows.tol` (default 12).
 * A line holding a label-zone run — a heading, prose, another table's label —
 * is never a continuation. `wrapRows.floorKey` names the row spec that opens
 * the body, so a line above its claim joins only within `tol`. `wrapRows.below`
 * joins a line to the claimed row above it, for a label printed on its cell's
 * first line. `wrapRows.centered` joins by row heights instead (`centreWrapLines`). Returns claimed row index → its lines, top to
 * bottom; empty unless the extraction asks. Windowed `cellColumns` read the lines.
 * @param {{y: number, items: GridRun[]}[]} rows
 * @param {{spec: {key: string}, idx: number}[]} claims
 * @param {GridSpec} extraction
 * @param {number} start
 * @param {number} end
 * @returns {Map<number, {y: number, items: GridRun[]}[]>}
 */
function wrapLines(rows, claims, extraction, start, end) {
  const blocks = new Map();
  if (!extraction.wrapRows) return blocks;
  const claimed = /** @type {{idx: number}[]} */ (claims).filter((c) => c.idx >= 0).map((c) => c.idx);
  if (!claimed.length) return blocks;
  const tol = extraction.wrapRows.tol ?? 12;
  const first = Math.min(...claimed);
  const last = Math.max(...claimed);
  for (const idx of claimed) blocks.set(idx, [rows[idx]]);
  // `floorKey`: the row spec whose claim opens the body. A line above it
  // further than `tol` from it is a header, never a wrapped line, so a
  // caption's header does not join row one.
  const floor = claims.find((c) => c.spec.key === extraction.wrapRows.floorKey && c.idx >= 0);
  if (floor) for (let i = start; i < floor.idx; i++) if (!blocks.has(i) && Math.abs(rows[floor.idx].y - rows[i].y) > tol) blocks.set(i, []);
  if (extraction.wrapRows.centered) {
    centreWrapLines(rows, claimed, blocks, start, end, extraction, tol);
    return blocks;
  }
  for (let i = start; i < end; i++) {
    if (blocks.has(i)) continue;
    const r = rows[i];
    if (!r.items.length || r.items.some((it) => inLabelZone(it.x, extraction))) continue;
    let best = null;
    for (const idx of claimed) {
      if (extraction.wrapRows.below && idx > i) continue;
      const d = Math.abs(rows[idx].y - r.y);
      if (!best || d < best.d) best = { idx, d };
    }
    if (!best || ((i < first || i > last) && best.d > tol)) continue;
    blocks.get(best.idx).push(r);
  }
  for (const lines of blocks.values()) lines.sort((a, b) => a.y - b.y);
  return blocks;
}

/**
 * `smallCaps` (a gap in points): the book's small-capital initial extracts as a
 * lone lower-case letter set flush against the run after it (a gap under
 * `gap`), and reads as the capital it is. Runs are returned x-ordered and
 * copied; `gap` null leaves them as they are. A run on another line of a
 * wrapped cell is never the one it sits flush against.
 */
export function capitalInitials(runs, gap) {
  if (gap == null) return runs;
  return runs.map((run, i) => {
    const next = runs[i + 1];
    const flush = /^[a-z]$/.test(run.str) && next && (next._line ?? 0) === (run._line ?? 0) && next.x - (run.x + (run.w ?? 0)) < gap;
    return flush ? { ...run, str: run.str.toUpperCase() } : run;
  });
}

/** @typedef {{str: string, x: number, y: number, w?: number, h?: number}} GridRun a page run */

/**
 * One printed row a grid claims, and what it adds to the row it reads.
 * @typedef {object} GridRowSpec
 * @property {string} key
 * @property {string} labelRe
 * @property {boolean} [unlabelled]
 * @property {boolean} [optional]
 * @property {number} [labelLines]
 * @property {string} [cellPattern]
 * @property {string} [labelPattern]
 * @property {string} [numbersKey] where the numbers its label prints are kept too
 * @property {Record<string, unknown>} [set]
 */

/**
 * One column of a grid, by where the page prints it.
 * @typedef {object} GridColumn
 * @property {string} key
 * @property {number} x
 * @property {number} [w]
 * @property {string} [pattern]
 * @property {boolean} [row]
 * @property {boolean} [down]
 * @property {number} [joinGap]
 * @property {string} [figure]
 * @property {Parameters<typeof splitCell>[1]} [split]
 */

/**
 * A grid's extraction, as its reader's own steps take it.
 * @typedef {object} GridSpec
 * @property {{xMin?: number, xMax?: number, yMin?: number, yMax?: number}} [column]
 * @property {GridRowSpec[]} rows
 * @property {number} labelMaxX
 * @property {number} [labelMinX]
 * @property {number} [rowTol]
 * @property {number} [raised]
 * @property {boolean} [loneCapitals]
 * @property {number} [smallCaps]
 * @property {number} [labelGap]
 * @property {number} [joinGap]
 * @property {number} [joinCellGap]
 * @property {number} [columnTol]
 * @property {number} [minCells]
 * @property {string} [startAfter]
 * @property {string} [stopAt]
 * @property {string} [anchor]
 * @property {string} [cellPattern]
 * @property {string} [cellsKey]
 * @property {string} [markKey]
 * @property {boolean} [omitNullCells]
 * @property {boolean} [keyByLabel]
 * @property {boolean} [rawLabel]
 * @property {unknown} [headerColumns]
 * @property {GridColumn[]} [cellColumns]
 * @property {string[]} [cellKeys]
 * @property {number} [marketCells]
 * @property {{key: string, pattern?: string}[]} [leading]
 * @property {{key: string, pattern?: string, expand?: boolean}[]} [trailing]
 * @property {{tol?: number, floorKey?: string, centered?: boolean, below?: boolean}} [wrapRows]
 */

/**
 * `gridRows`: a label column followed by N market-class cells, with optional
 * `leading` columns (container, price…) before the grid and `trailing`
 * columns (wage etc.) after it. Runs left of `labelMaxX` form the row label
 * (drop-caps split a label across runs — they all sit in the label band);
 * the remaining runs, in x order, are the cells.
 *
 * Row selection is by ordered label regexes so stray marker runs ("*", "†")
 * between rows are ignored: each spec claims the next row whose joined label
 * matches, scanning downward from the previous claim. `stopAt` ends the grid
 * above the first row holding its marker, and `column.yMin`/`yMax` bound it
 * on the page like `xMin`/`xMax`. `wrapRows` reads cells printed over several
 * lines (see `wrapLines`). A row spec's own `cellPattern` reads every cell of
 * that row, over its columns' and the extraction's: a header row prints its
 * column scales in another notation than the body under it. `keyByLabel`
 * mints each row's key from the label it claimed (`slugLabel`, the rule the
 * executor's grids use) and sets the row's `label` to that label's tidied
 * print; the specs are then a generic run, each one only claiming the next
 * row, and a row whose label folds to no key or to one already minted is
 * dropped. A row spec's `labelLines` states how many lines the print wraps
 * its label onto: the claimed line and the next lines that carry a label-zone
 * run are its label, and a row whose lines are not all found is not claimed;
 * the cells those continuation lines carry belong to the row.
 * `rawLabel` keeps that label whole as printed, for a label that is a
 * clause with its own commas and brackets. `smallCaps` restores a small-capital initial in the label and the
 * cells (`capitalInitials`), and `labelGap` joins the label gap-aware
 * (`joinRuns`'s `gapMin`): a gap wider than that many points is a word space.
 * `markKey` names a boolean each row carries, true where a lone footnote mark
 * sits in its cell band (the runs the cells themselves never keep). A windowed
 * column's `split` stores a cell that holds several figures as one typed cell
 * for each (`splitCell`), and its `figure` names a second cell for the number a
 * cell prints where it is one plain figure (`plainFigure`), its `times` a third
 * that is true where the cell multiplies (`TIMES_MARK`), and a column with
 * `down` repeats the cell above into a blank one, for a name printed once over
 * its several rows. `loneCapitals` reads a cell of one small capital as the
 * capital it is, where no run follows to tell it by. `labelMinX` bounds the label zone on its left, where a
 * column stands before the one the rows are claimed by. `raised` puts an
 * ordinal's raised ending on its line (`raisedRuns`).
 * `headerColumns` takes the column keys from the page's header rows instead
 * of `cellColumns` (`extractHeaderColumns`).
 * @param {GridRun[]} items
 * @param {GridSpec} extraction
 */
export function extractGridRows(items, extraction) {
  if (extraction.headerColumns) return extractHeaderColumns(items, extraction);
  const { xMin = 0, xMax = Infinity, yMin = -Infinity, yMax = Infinity } = extraction.column ?? {};
  const inBox = raisedRuns(items.filter((it) => it.x >= xMin && it.x <= xMax && it.y >= yMin && it.y <= yMax), extraction.raised);
  const rows = rowsByY(inBox, extraction.rowTol ?? 3);
  const out = {};
  let cursor = 0;
  // startAfter: a page may STACK two grids in the same print column with the
  // same row labels (RR p160); skipping to the marker row stops the upper grid
  // from answering for the lower one. The pairs/bandGrid shapes use the same convention.
  const { startAfter, stopAt } = extraction;
  if (startAfter) {
    const idx = rows.findIndex((r) => r.items.some((it) => it.str.includes(startAfter)));
    if (idx >= 0) cursor = idx + 1;
  }
  // stopAt: the same stacking seen from the upper grid — the lower grid's band
  // labels would otherwise answer for rows the upper one does not have.
  const start = cursor;
  let end = rows.length;
  if (stopAt) {
    const idx = rows.findIndex((r, i) => i >= start && r.items.some((it) => it.str.includes(stopAt)));
    if (idx >= 0) end = idx;
  }
  const claims = extraction.rows.map((spec) => {
    // `unlabelled`: a row printed with nothing in the label column — a header
    // of column scales over the body — claims the next row whose label zone
    // is empty and which carries a cell.
    const re = spec.unlabelled ? null : new RegExp(spec.labelRe, "i");
    for (let i = cursor; i < end; i++) {
      const label = joinRuns(capitalInitials(rows[i].items.filter((it) => inLabelZone(it.x, extraction)), extraction.smallCaps), extraction.labelGap ?? null);
      const hit = re ? !!label && re.test(label) : !label && rows[i].items.some((it) => it.x >= extraction.labelMaxX);
      if (hit) {
        // minCells: a prose line can echo a row label (JJ repeats tier names
        // in running text) — a real grid row must actually carry its cells.
        if (extraction.minCells) {
          const n = rows[i].items.filter((it) => it.x >= extraction.labelMaxX && !/^[*†‡]+$/.test(it.str.trim())).length;
          if (n < extraction.minCells) continue;
        }
        cursor = i + 1;
        // `labelLines`: the label the print wraps onto this many lines (the row's own
        // count, stated in its spec) is read whole. The next lines that carry a
        // label-zone run are its continuation, joined by a space, or flush where a
        // line ends on a hyphen; a row whose lines are not all there is not claimed.
        let whole = label;
        let need = (spec.labelLines ?? 1) - 1;
        let last = i;
        const tails = [];
        for (let j = i + 1; need > 0 && j < end; j++) {
          const tail = joinRuns(capitalInitials(rows[j].items.filter((it) => inLabelZone(it.x, extraction)), extraction.smallCaps), extraction.labelGap ?? null);
          if (!tail) continue;
          whole = /-$/.test(whole) ? `${whole}${tail}` : `${whole} ${tail}`;
          last = j;
          tails.push(j);
          need--;
        }
        if (need > 0) {
          cursor = i;
          continue;
        }
        cursor = last + 1;
        return { spec, idx: i, label: whole, tails };
      }
    }
    return { spec, idx: -1, label: "" };
  });
  const blocks = wrapLines(rows, claims, extraction, start, end);
  // The lines a wrapped label continues on carry cells of their own (the second
  // half of a pair the print breaks), and `wrapLines` never takes a line holding
  // a label-zone run: they join their row's block here.
  for (const { idx, tails } of claims) {
    if (idx < 0 || !tails?.length) continue;
    blocks.set(idx, [...(blocks.get(idx) ?? [rows[idx]]), ...tails.map((j) => rows[j])].sort((a, b) => a.y - b.y));
  }
  for (const { spec, idx, label: matchedLabel } of claims) {
    if (idx < 0) {
      // An `optional` spec is one of a generic run that outnumbers the rows a
      // page prints: finding no row for it is the table ending, not a gap.
      if (!spec.optional) out[spec.key] = { __missing: true };
      continue;
    }
    const key = extraction.keyByLabel ? slugLabel(matchedLabel) : spec.key;
    if (extraction.keyByLabel && (!key || Object.hasOwn(out, key))) continue;
    // A wrapped row's lines carry their order, so a windowed cell reads them
    // top to bottom rather than interleaved by x.
    const lines = blocks.get(idx) ?? [rows[idx]];
    const lineItems = lines.flatMap((r, line) => (line ? r.items.map((it) => ({ ...it, _line: line })) : r.items));
    // Where a run IS, for the label bound and the windows: its start, or its
    // centre when the extraction says `anchor: "center"`, for a grid whose cells
    // are set centred and so have starts that wander with each name's width.
    const anchorX = (it) => (extraction.anchor === "center" ? it.x + (it.w ?? 0) / 2 : it.x);
    // Footnote markers (*, †, ‡) sit between rows and can y-merge into one;
    // they are never a cell value, so drop lone-marker runs from the band.
    let cellRuns = lineItems.filter((it) => !inLabelZone(anchorX(it), extraction) && !/^[*†‡]+$/.test(it.str.trim()));
    // `markKey`: whether the row carries a footnote mark in its cell band, as a
    // boolean beside its cells. A row that prints none is `false`, so a table
    // read without the option has no such key and reads as unknown, never as
    // unmarked.
    const marked = lineItems.some((it) => anchorX(it) >= extraction.labelMaxX && /^[*†‡]+$/.test(it.str.trim()));
    // joinCellGap: the book's small-caps face splits a cell's initial glyph
    // into its own run. A gap smaller than joinCellGap is a glyph boundary,
    // not a column gutter — merge those runs into one cell.
    if (extraction.joinCellGap != null) {
      const sorted = [...cellRuns].sort((a, b) => (a._line ?? 0) - (b._line ?? 0) || a.x - b.x);
      cellRuns = [];
      for (const r of sorted) {
        const prev = cellRuns[cellRuns.length - 1];
        if (prev && (prev._line ?? 0) === (r._line ?? 0) && r.x - (prev.x + (prev.w ?? 0)) < extraction.joinCellGap) {
          prev.str += r.str;
          prev.w = r.x + (r.w ?? 0) - prev.x;
        } else cellRuns.push({ ...r });
      }
    }
    const cells = cellRuns.map((r) => r.str.trim());
    let row;
    if (extraction.cellColumns) {
      // X-anchored columns: sparse rows may omit their dash cells entirely, so
      // positions lie — bind each run to the nearest declared column x
      // instead. `row: true` entries land on the row.
      const obj = {};
      row = extraction.cellsKey ? { [extraction.cellsKey]: obj } : (row = {});
      const tol = extraction.columnTol ?? 14;
      const windowed = {};
      const pointCands = {};
      // The windowed column the previous run on this line went to: a run of
      // closing punctuation alone (a bracket the text layer split from its
      // word) continues that cell, because no cell opens with one.
      let prevCol = null;
      let prevLine = null;
      for (const run of cellRuns) {
        const line = run._line ?? 0;
        if (line !== prevLine) {
          prevCol = null;
          prevLine = line;
        }
        let best = null;
        if (prevCol && /^[)\]},.;:'’"”]+$/.test(run.str.trim())) best = { col: prevCol, d: 0 };
        for (const col of best ? [] : extraction.cellColumns) {
          // Windowed columns (`w`) JOIN every run in [x, x+w] — for cells
          // whose text spans several drop-cap runs; point columns bind the
          // nearest single run.
          if (col.w != null) {
            if (anchorX(run) >= col.x - 2 && anchorX(run) < col.x + col.w) best = { col, d: 0 };
            continue;
          }
          const d = Math.abs(run.x - col.x);
          if (d <= tol && (!best || d < best.d)) best = { col, d };
        }
        if (!best) continue;
        if (best.col.w != null) {
          prevCol = best.col;
          (windowed[best.col.key] ??= { col: best.col, runs: [] }).runs.push(run);
          continue;
        }
        prevCol = null;
        // Nearest run wins the column: a footnote glyph y-merged into the row
        // sits off-grid and must not displace the real cell beside it.
        const prev = pointCands[best.col.key];
        if (!prev || best.d < prev.d) pointCands[best.col.key] = { col: best.col, d: best.d, run };
      }
      for (const { col, run } of Object.values(pointCands)) {
        const v = applyCellPattern(run.str, cellPatternOf(spec, col, extraction));
        if (v == null && extraction.omitNullCells && !col.row) continue;
        if (col.row) row[col.key] = v;
        else obj[col.key] = v;
      }
      for (const { col, runs } of Object.values(windowed)) {
        // A joinGap makes the windowed join GAP-AWARE: a run starting a real
        // word-space past its neighbour keeps the space, a small-caps weld
        // (near-zero gap) glues. Without one every run glues. A wrapped
        // cell's lines join with a space: a line break is a word break.
        const gap = col.joinGap ?? extraction.joinGap;
        const joinLine = (sorted) => (gap != null
          ? joinRuns(sorted, gap)
          : sorted.map((r) => r.str).join("").replace(/\s+/g, " ").trim());
        const byLine = new Map();
        for (const run of capitalInitials(runs.sort((a, b) => (a._line ?? 0) - (b._line ?? 0) || a.x - b.x), extraction.smallCaps)) {
          const line = run._line ?? 0;
          if (!byLine.has(line)) byLine.set(line, []);
          byLine.get(line).push(run);
        }
        const whole = [...byLine.keys()].sort((a, b) => a - b).map((line) => joinLine(byLine.get(line))).join(" ").trim();
        const joined = extraction.loneCapitals && /^[a-z]$/u.test(whole) ? whole.toUpperCase() : whole;
        // A column with `split` stores each of its figures as a cell of its own (`splitCell`).
        const read = col.split
          ? splitCell(joined, col.split, spec.set)
          : [[col.key, applyCellPattern(joined, cellPatternOf(spec, col, extraction))], ...(col.figure ? [[col.figure, plainFigure(joined)]] : []), ...(col.times ? [[col.times, TIMES_MARK.test(joined)]] : [])];
        for (const [key, v] of read) {
          if (col.row) row[key] = v;
          else obj[key] = v;
        }
      }
      if (extraction.cellsKey) row[extraction.cellsKey] = obj;
    } else if (extraction.cellKeys) {
      // Named cells → an object under cellsKey (classPercentages weights,
      // mercenary per-race wages). omitNullCells drops dash cells so sparse
      // race columns emit only the races the book prices.
      const obj = {};
      extraction.cellKeys.forEach((k, i) => {
        const v = applyCellPattern(cells[i] ?? "", spec.cellPattern ?? extraction.cellPattern ?? "int");
        if (v == null && extraction.omitNullCells) return;
        obj[k] = v;
      });
      row = extraction.cellsKey ? { [extraction.cellsKey]: obj } : obj;
      (extraction.trailing ?? []).forEach((tspec, i) => {
        const raw = cells[extraction.cellKeys.length + i];
        row[tspec.key] = raw == null ? null : applyCellPattern(raw, tspec.pattern ?? "raw");
      });
    } else {
      // Positional cells → an array (market-class grids), with optional
      // leading columns (container, price…) before it and trailing after.
      const lead = extraction.leading ?? [];
      const marketN = extraction.marketCells ?? cells.length - lead.length - (extraction.trailing?.length ?? 0);
      const market = cells.slice(lead.length, lead.length + marketN).map((c) => applyCellPattern(c, spec.cellPattern ?? extraction.cellPattern ?? "dashNull"));
      row = { [extraction.cellsKey ?? "byMarketClass"]: market };
      lead.forEach((lspec, i) => {
        const raw = cells[i];
        row[lspec.key] = raw == null ? null : applyCellPattern(raw, lspec.pattern ?? "raw");
      });
      (extraction.trailing ?? []).forEach((tspec, i) => {
        const raw = cells[lead.length + marketN + i];
        const v = raw == null ? null : applyCellPattern(raw, tspec.pattern ?? "raw");
        if (tspec.expand && v && typeof v === "object") Object.assign(row, v);
        else row[tspec.key] = v;
      });
    }
    // labelPattern: the label itself carries data (a cost band) — parsed
    // fields merge onto the row beside the cells.
    if (spec.labelPattern) Object.assign(row, applyCellPattern(matchedLabel, spec.labelPattern) ?? {});
    if (spec.numbersKey) row[spec.numbersKey] = numbersIn(matchedLabel);
    if (spec.set) Object.assign(row, spec.set);
    if (extraction.markKey) row[extraction.markKey] = marked;
    if (extraction.keyByLabel) row.label = extraction.rawLabel ? matchedLabel : tidyRowName(matchedLabel.replace(/\W+$/, ""));
    out[key] = row;
  }
  repeatDown(out, extraction.cellColumns ?? []);
  return out;
}

/**
 * `gridRows` with `headerColumns`: a grid whose column keys are the page's own
 * header words, so no column is named in the extraction. `headerColumns.labelRe`
 * claims a header row by the label printed at its left (the corner cell). The
 * runs right of `labelMaxX` on it are joined into words (a run starting under
 * `headerColumns.gap` points past the previous run's end continues its word, so
 * a small-caps initial stays with its word) and each word's `slugLabel` is a
 * column key; `headerColumns.cellPattern` (default `raw`) reads every cell. A
 * cell belongs to the column whose header centre its own centre is nearest, so
 * a column is set centred under its header. The header is consumed and is never
 * a row.
 *
 * A page that stacks the same grid in blocks, each under a header row of its
 * own (three breeds above three more, the row labels repeating), is read one
 * block per header, down to the next header or the box's bottom, and each row's
 * cells merge under its key, so a row holds every block's columns. Every
 * column key read from any header is on every row: a cell the page prints
 * blank or as a dash, or in a block the row is absent from, reads null, never a
 * missing key. `startAfter` and `stopAt` do not combine with it; every other
 * `gridRows` option (`keyByLabel`, `wrapRows`, `smallCaps`, `rowTol`, `column`)
 * applies to each block.
 */
function extractHeaderColumns(items, extraction) {
  const { labelRe, gap = 10, cellPattern = "raw" } = extraction.headerColumns;
  const { xMin = 0, xMax = Infinity, yMin = -Infinity, yMax = Infinity } = extraction.column ?? {};
  const rows = rowsByY(items.filter((it) => it.x >= xMin && it.x <= xMax && it.y >= yMin && it.y <= yMax), extraction.rowTol ?? 3);
  const corner = new RegExp(labelRe, "i");
  const labelOf = (row) => joinRuns(capitalInitials(row.items.filter((it) => it.x < extraction.labelMaxX), extraction.smallCaps), extraction.labelGap ?? null);
  const heads = [];
  rows.forEach((row, i) => {
    if (corner.test(labelOf(row)) && row.items.some((it) => it.x >= extraction.labelMaxX)) heads.push(i);
  });
  const out = {};
  const columnKeys = [];
  heads.forEach((at, n) => {
    const words = [];
    for (const it of rows[at].items.filter((r) => r.x >= extraction.labelMaxX && !/^[*†‡]+$/.test(r.str.trim()))) {
      const last = words[words.length - 1];
      if (last && it.x - last.end < gap) {
        last.str += it.str;
        last.end = it.x + (it.w ?? 0);
      } else words.push({ str: it.str, start: it.x, end: it.x + (it.w ?? 0) });
    }
    const cols = [];
    for (const word of words) {
      const key = slugLabel(word.str);
      if (key && !cols.some((c) => c.key === key)) cols.push({ key, centre: (word.start + word.end) / 2 });
    }
    if (!cols.length) return;
    const edge = (i) => (cols[i].centre + cols[i + 1].centre) / 2;
    const cellColumns = cols.map((col, i) => {
      const x = i === 0 ? extraction.labelMaxX : edge(i - 1);
      return { key: col.key, x, w: (i === cols.length - 1 ? 1e9 : edge(i)) - x, row: true, pattern: cellPattern };
    });
    const block = rows.slice(at + 1, heads[n + 1] ?? rows.length).flatMap((row) => row.items);
    const part = extractGridRows(block, { ...extraction, headerColumns: undefined, startAfter: undefined, stopAt: undefined, anchor: "center", cellColumns });
    for (const col of cols) if (!columnKeys.includes(col.key)) columnKeys.push(col.key);
    for (const [key, row] of Object.entries(part)) {
      if (row.__missing && out[key]) continue;
      if (!out[key] || out[key].__missing) out[key] = row;
      else out[key] = { ...out[key], ...row, ...(out[key].label !== undefined ? { label: out[key].label } : {}) };
    }
  });
  for (const row of Object.values(out)) {
    if (row.__missing) continue;
    for (const key of columnKeys) row[key] ??= null;
  }
  return out;
}

/**
 * `pairs`: a two-column key→value table (e.g. a ladder of level → gp). Label
 * band left of `labelMaxX`, the single value run to its right.
 */
export function extractPairs(items, extraction) {
  // `parts`: independent column bands (side-by-side ladder halves) merged
  // into one keyed object; each part carries its own column + rows.
  if (extraction.parts) {
    const out = {};
    for (const part of extraction.parts) Object.assign(out, extractPairs(items, { ...extraction, ...part, parts: null }));
    return out;
  }
  const { xMin = 0, xMax = Infinity } = extraction.column ?? {};
  const inCol = items.filter((it) => it.x >= xMin && it.x <= xMax);
  const rows = rowsByY(inCol, extraction.rowTol ?? 3);
  const out = {};
  // startAfter: skip everything above the marker row (a page may stack an
  // identically-labeled table above this one).
  let cursor = 0;
  if (extraction.startAfter) {
    const idx = rows.findIndex((r) => r.items.some((it) => it.str.includes(extraction.startAfter)));
    if (idx >= 0) cursor = idx + 1;
  }
  for (const spec of extraction.rows) {
    const re = new RegExp(spec.labelRe, "i");
    for (let i = cursor; i < rows.length; i++) {
      const label = joinRuns(rows[i].items.filter((it) => it.x < extraction.labelMaxX));
      if (label && re.test(label)) {
        const valRuns = rows[i].items.filter((it) => it.x >= extraction.labelMaxX);
        const value = applyCellPattern(joinRuns(valRuns, extraction.joinGap), extraction.cellPattern ?? "int");
        // labelPattern: the label itself carries data (a roll band); the
        // value lands under valueKey beside it.
        out[spec.key] = spec.labelPattern
          ? { ...applyCellPattern(label, spec.labelPattern), [extraction.valueKey ?? "value"]: value }
          : value;
        cursor = i + 1;
        break;
      }
    }
  }
  return out;
}

// Full Unicode letters: extraction keeps accented names as the seat's book prints them.
const NAME_RE = /^[\p{L}][\p{L}'’-]*$/u;

/**
 * `nameList`: a culture's name lists (RR People), each field a comma list that
 * wraps across lines. The page is two-column, so `column` bounds the culture's
 * side; each field runs from its label to the next field's label (the last one
 * until the list stops looking like names). Names are DATA and persist; the
 * surrounding appearance PROSE is never touched. A valid name is one
 * capitalized token (accents ok). `startAfterKey` starts the search at the row
 * holding the name whose `printKey` it is, for a list located without its
 * first name written down.
 */
export function extractNameList(items, extraction) {
  const { xMin = 0, xMax = Infinity } = extraction.column ?? {};
  const inCol = items.filter((it) => it.x >= xMin && it.x <= xMax);
  const rows = rowsByY(inCol, extraction.rowTol ?? 3);
  // Labels match on the ROW's joined text (a drop-cap splits a label across
  // runs; joining repairs it), searching below an optional anchor so stacked
  // culture blocks in one column pick the right one.
  const rowText = (r) => r.items.map((it) => it.str).join("").replace(/\s+/g, " ").trim();
  let from = 0;
  if (extraction.startAfterKey || extraction.startAfter) {
    const idx = rows.findIndex((r) => (extraction.startAfterKey ? holdsKey(rowText(r), extraction.startAfterKey) : rowText(r).includes(extraction.startAfter)));
    if (idx >= 0) from = idx;
  }
  const fields = extraction.fields.map((f) => {
    const labelBare = f.label.replace(/\s+/g, "");
    const rowIdx = rows.findIndex((r, i) => i >= from && rowText(r).replace(/\s+/g, "").startsWith(labelBare));
    return { ...f, rowIdx };
  });
  const out = {};
  fields.forEach((f, fi) => {
    if (f.rowIdx < 0) { out[f.key] = []; return; }
    const nextIdx = fields.slice(fi + 1).map((n) => n.rowIdx).find((i) => i > f.rowIdx);
    const endIdx = nextIdx ?? rows.length;
    // Tokenize PER ROW: the list's last line and the following prose join
    // without a comma, so a text-level split would glue the final name into
    // a prose token and lose it. A row contributes its valid name prefix;
    // the first invalid token ends the whole list.
    const names = [];
    let done = false;
    let openComma = false;
    for (let ri = f.rowIdx; ri < endIdx && !done; ri++) {
      // A display-size row is the next culture's heading — the list is over
      // (a lone capitalized heading would otherwise pass as a name).
      if (ri > f.rowIdx && rows[ri].items.some((it) => it.h >= 11)) break;
      // Cross into a stitched continuation page only when the previous line
      // ended mid-list (trailing comma) — else the list was complete and the
      // next page's margin furniture must not append.
      if (rows[ri].items.some((it) => it._p2) && !openComma) break;
      let line = rowText(rows[ri]);
      openComma = line.trim().endsWith(",");
      if (ri === f.rowIdx) {
        let li = 0, bi = 0;
        const bare = f.label.replace(/\s+/g, "");
        while (li < line.length && bi < bare.length) {
          if (line[li] !== " ") bi++;
          li++;
        }
        line = line.slice(li);
      }
      for (const raw of line.split(",").map((s) => s.trim()).filter(Boolean)) {
        // Drop-cap repair: a line-initial name splits after its first letter —
        // fuse the lone letter back on (uppercased; the glyph extracts lowercase).
        const t = /^[\p{L}]\s[\p{Ll}'’-]/u.test(raw) ? raw[0].toUpperCase() + raw.slice(2) : raw;
        if (NAME_RE.test(t)) names.push(t);
        else { done = true; break; }
      }
    }
    out[f.key] = names;
  });
  return out;
}

/**
 * `bandGrid`: the JS-screen double-d100 class grid — a header row of bucket
 * d100 bands over columns, and body rows whose LABEL is the second-d100 band.
 * Both band sets and every class token are read from the page; `classMap` is
 * a token→key assist table (short print names → registry class keys).
 * Emits the reference `classDistribution` shape: buckets[{id,min,max,rows}].
 */
export function extractBandGrid(items, extraction) {
  const { xMin = 0, xMax = Infinity } = extraction.column ?? {};
  const inCol = items.filter((it) => it.x >= xMin && it.x <= xMax);
  const rows = rowsByY(inCol, extraction.rowTol ?? 4);
  const tol = extraction.columnTol ?? 20;
  const colOfRun = (run) => {
    let best = null;
    for (const col of extraction.cellColumns) {
      const d = Math.abs(run.x - col.x);
      if (d <= tol && (!best || d < best.d)) best = { col, d };
    }
    return best?.col ?? null;
  };
  // header row: the bucket bands, one per column
  const headIdx = rows.findIndex((r) => r.items.some((it) => it.str.includes(extraction.headerMark)));
  const bands = {};
  if (headIdx >= 0) {
    const byCol = {};
    for (const run of rows[headIdx].items) {
      const col = colOfRun(run);
      if (col) (byCol[col.key] ||= []).push(run);
    }
    for (const [key, runs] of Object.entries(byCol)) {
      bands[key] = applyCellPattern(runs.map((r) => r.str).join(""), "rollBand");
    }
  }
  // body rows: band label + one class token per column
  const buckets = extraction.cellColumns.map((c) => ({ id: c.key, ...(bands[c.key] ?? {}), rows: [] }));
  let cursor = headIdx + 1;
  for (const spec of extraction.rows) {
    const re = new RegExp(spec.labelRe, "i");
    for (let i = cursor; i < rows.length; i++) {
      const label = joinRuns(rows[i].items.filter((it) => it.x < extraction.labelMaxX));
      if (label && re.test(label)) {
        const range = applyCellPattern(label, "rollBand") ?? {};
        const byCol = {};
        // Accumulated PER COLUMN, so a gap-aware join measures the distance to
        // the previous run of the same cell rather than to whatever sat left of
        // it in the row (see joinRuns: the JJ's small-cap class names arrive as
        // several runs with no space between them).
        const prevRun = {};
        for (const run of rows[i].items.filter((it) => it.x >= extraction.labelMaxX)) {
          const col = colOfRun(run);
          if (!col) continue;
          const prev = prevRun[col.key];
          const spaced = prev && extraction.joinGap != null && run.x - (prev.x + (prev.w ?? 0)) > extraction.joinGap;
          byCol[col.key] = (byCol[col.key] ?? "") + (spaced ? " " : "") + run.str;
          prevRun[col.key] = run;
        }
        for (const bucket of buckets) {
          const token = (byCol[bucket.id] ?? "").trim();
          if (!token) continue;
          const key = extraction.classMap?.[token] ?? token.toLowerCase();
          bucket.rows.push({ ...range, class: key });
        }
        cursor = i + 1;
        break;
      }
    }
  }
  return { buckets };
}

/**
 * `harvestPairs`: label→text rows harvested structurally rather than by an
 * enumerated spec — used where the row KEYS are themselves page content (the
 * JJ occupation→proficiency packages). A row with a label starts an entry; a
 * row with only value-band runs continues the previous entry's wrapped list; a
 * label-only row (section heading) closes the entry. Values split on commas
 * into tokens, keeping parentheticals.
 */
export function extractHarvestPairs(items, extraction) {
  const { xMin = 0, xMax = Infinity } = extraction.column ?? {};
  const inCol = items.filter((it) => it.x >= xMin && it.x <= xMax);
  const rows = rowsByY(inCol, extraction.rowTol ?? 3);
  const out = {};
  let openKey = null;
  const push = (key, text) => {
    if (!key) return;
    out[key] = ((out[key] ?? "") + " " + text).trim();
  };
  for (const row of rows) {
    const labelRuns = row.items.filter((it) => it.x < extraction.labelMaxX);
    const valueRuns = row.items.filter((it) => it.x >= extraction.labelMaxX);
    const label = joinRuns(labelRuns);
    const value = valueRuns.map((r) => r.str).join("").replace(/\s+/g, " ").trim();
    if (label && value) {
      // Keys normalize to lowercase alphanumerics: drop-cap gluing splits a
      // label's first word with a stray space (JJ 229), which makes raw labels
      // unstable, and consumers look up with the same normalization.
      openKey = label.toLowerCase().replace(/[^a-z0-9]/g, "");
      out[`__label:${openKey}`] = label.replace(/\s+/g, " ").trim();
      push(openKey, value);
    } else if (!label && value && openKey) {
      push(openKey, value); // wrapped continuation of the open entry
    } else {
      openKey = null; // heading or blank: close the entry
    }
  }
  const packs = {};
  const labels = {};
  for (const [key, text] of Object.entries(out)) {
    // Junk guards: a real occupation label is short and sentence-free —
    // prose pages interleave the table and must not mint entries.
    // The folded key carries no spaces or punctuation, so the guards read the
    // raw label; the label entries themselves are not rows.
    if (key.startsWith("__label:")) continue;
    const rawLabel = out[`__label:${key}`] ?? key;
    if (rawLabel.split(/\s+/).length > (extraction.maxKeyWords ?? 3)) continue;
    if (/[.:;!?]/.test(rawLabel)) continue;
    // Split on commas OUTSIDE parentheses, so a parenthetical list stays in one token.
    const tokens = [];
    let depth = 0, buf = "";
    for (const ch of text) {
      if (ch === "(") depth++;
      else if (ch === ")") depth = Math.max(0, depth - 1);
      if (ch === "," && depth === 0) { tokens.push(buf.trim()); buf = ""; }
      else buf += ch;
    }
    if (buf.trim()) tokens.push(buf.trim());
    const clean = tokens.filter(Boolean);
    if (clean.some((t) => t.split(/\s+/).length > 7 || /\./.test(t))) continue; // prose, not a token list
    if (clean.length >= (extraction.minTokens ?? 1)) {
      packs[key] = clean;
      labels[key] = out[`__label:${key}`] ?? key;
    }
  }
  if (Object.keys(labels).length) packs._labels = labels;
  return packs;
}

/**
 * `bandList`: one occupation sub-table (JJ) — a header row, then rows of
 * d100-band | occupation | optional special note.
 * The caller supplies items already stitched into a single virtual left
 * column (reading order, R halves shifted); extraction starts below
 * `startAfter` (the header), harvests every banded row, and stops at the
 * first row that neither parses a band nor continues an open name — so the
 * next sub-table's header or prose ends it.
 */
export function extractBandList(items, extraction) {
  const rows = rowsByY(items, extraction.rowTol ?? 3);
  const rowStr = (r) => r.items.map((it) => it.str).join("").replace(/\s+/g, " ").trim();
  let from = 0;
  if (extraction.startAfter) {
    const bare = extraction.startAfter.replace(/\s+/g, "").toLowerCase();
    // Prefer the real table header (it shares its row with "1d100") — the
    // type table repeats sub-table names in its routing column on the same
    // page and must not anchor us. Compares are case-blind: drop-caps print
    // leading letters lowercase.
    const bareRow = (r) => rowStr(r).replace(/\s+/g, "").toLowerCase();
    let idx = rows.findIndex((r) => bareRow(r).includes(bare) && bareRow(r).includes("1d100"));
    if (idx < 0) idx = rows.findIndex((r) => bareRow(r).includes(bare));
    if (idx >= 0) from = idx + 1;
  }
  const bandW = extraction.bandWindow ?? [60, 115];
  const occW = extraction.occWindow ?? [115, 232];
  const spW = extraction.specialWindow ?? [232, 320];
  const out = [];
  let started = false;
  for (let ri = from; ri < rows.length; ri++) {
    const bandTxt = rows[ri].items.filter((it) => it.x >= bandW[0] && it.x < bandW[1]).map((it) => it.str).join("");
    const band = applyCellPattern(bandTxt, "rollBand");
    if (!band || band.min == null) {
      // Non-band rows: skip this table's own continuation headers ("1d100…"
      // or a repeat of our anchor); STOP at another sub-table's header or at
      // prose once rows have started.
      const txt = rowStr(rows[ri]);
      if (!txt) continue;
      // A row living entirely in the note window is the previous entry's
      // WRAPPED note — append and go on.
      if (started && rows[ri].items.every((it) => it.x >= spW[0])) {
        if (out.length) out[out.length - 1].special = ((out[out.length - 1].special ?? "") + " " + txt).trim();
        continue;
      }
      const bareTxt = txt.replace(/\s+/g, "").toLowerCase();
      const bareAnchor = (extraction.startAfter ?? "").replace(/\s+/g, "").toLowerCase();
      if (bareTxt.includes("1d100") || (bareAnchor && bareTxt.includes(bareAnchor))) continue;
      if (started) break;
      continue;
    }
    started = true;
    const occ = rows[ri].items.filter((it) => it.x >= occW[0] && it.x < occW[1]).sort((a, b) => a.x - b.x).map((it) => it.str).join("").replace(/\s+/g, " ").trim();
    const special = rows[ri].items.filter((it) => it.x >= spW[0] && it.x < spW[1]).sort((a, b) => a.x - b.x).map((it) => it.str).join("").replace(/\s+/g, " ").trim();
    if (!occ) continue;
    const row = { ...band, occupation: occ };
    if (special && special !== "-") row.special = special;
    out.push(row);
  }
  return { rows: out };
}

/** Number words a prose `take` reads, one to ten. */
const WORD_INTS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/**
 * Shape/texture/filler words that share a colour sentence's comma list with
 * the colours (the hair and eye sentences of RR 495-503). English descriptor
 * vocabulary — module config, not book data.
 */
const NON_COLOUR =
  /^(?:the|with|of|in|a|an|and|or|either|usually|sometimes|seen|colou?r(?:ed|ation)?|shaped?|set|deep|deep-set|large|small|round|round-shaped|oval|almond|almond-shaped|wide|narrow|open|straight|wavy|curly|tightly curled|curled|ringlets?|ringleted|glossy|thick|fine|very deep set|men|women)$/i;

/**
 * A level ladder written as sentences, one rung each (`take: "levelLadder"`).
 * The figures before `split` are the rung's levels, one or the two ends of a
 * span, and an "or higher" leaves it open above; the largest figure in the
 * clause after `split` is what the rung allows. Only figures are read, so a
 * superscript ordinal suffix, which reaches the text layer as a word of its
 * own wherever its run sorts, is passed over. Rungs are kept only while each
 * starts one level above the last, so a rung-shaped sentence in the prose
 * before the ladder never joins it, and the open rung ends the ladder; its
 * `perLevel` is the figure between a "plus" and a "per" after the clause.
 * Undefined when no rung is read.
 * @returns {{min: number, max: number|null, cap: number, perLevel?: number}[]|undefined}
 */
function levelLadder(window, split) {
  const ints = (s) => [...s.matchAll(/\d+/g)].map((m) => Number(m[0]));
  let rungs = [];
  for (const sentence of window.split(".")) {
    const at = split ? sentence.indexOf(split) : -1;
    if (at < 0) continue;
    const levels = ints(sentence.slice(0, at));
    const [clause, ...after] = sentence.slice(at + split.length).split(",");
    const allows = ints(clause);
    if (!levels.length || !allows.length) continue;
    const open = /\bor\s*(?:higher|more|greater)\b/.test(sentence.slice(0, at));
    const rung = { min: levels[0], max: open ? null : levels.at(-1), cap: Math.max(...allows) };
    if (rungs.length && rung.min !== rungs.at(-1).max + 1) rungs = [];
    if (open) {
      const rise = after.join(",").match(/\bplus\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b.*?\bper\b/);
      if (rise) rung.perLevel = WORD_INTS[rise[1]] ?? Number(rise[1]);
    }
    rungs.push(rung);
    if (open) break;
  }
  return rungs.length ? rungs : undefined;
}

/** Words a run-in title may carry in lower case between its capitalised ones. */
const RUNIN_SMALL_WORDS = "a|an|and|as|at|by|for|in|of|on|or|the|to|with";

/**
 * A title word: a capital, then letters, digits, apostrophes and hyphens. A
 * label is one capitalised word, then up to seven more, each capitalised or a
 * small word.
 */
const RUNIN_LABEL = new RegExp(
  `(?<![\\p{L}\\p{N}])(\\p{Lu}[\\p{L}\\p{N}'’-]*(?:\\s+(?:\\p{Lu}[\\p{L}\\p{N}'’-]*|${RUNIN_SMALL_WORDS})){0,7})\\s*:`,
  "gu",
);

/** What closes a sentence, with the quote or bracket that may trail it. */
const SENTENCE_END = /[.!?]["”’)\]]*\s*$/u;

/**
 * A list bullet as a symbol font hands it over: a C1 control or a private-use
 * code point as often as U+2022 (the set `ROW_EDGE` matches).
 */
const BULLET = "[\\u0080-\\u009F\\u2022\\uE000-\\uF8FF]";
const BULLET_END = new RegExp(`${BULLET}\\s*$`, "u");
const BULLETS_TRAILING = new RegExp(`(?:\\s*${BULLET})+\\s*$`, "u");

/**
 * Run-in titled paragraphs read from a window of the page AS PRINTED
 * (`take: "runins"`): each Title-Case phrase that ends in a colon where a
 * sentence starts, with the text that follows it up to the next such phrase.
 * A sentence starts at the window's first character, after a closing stop, or
 * after a list bullet; a capitalised phrase and colon mid-sentence is no title.
 * The bullet that opens the next item is not part of the text before it. The
 * labels and the text are the reader's page and are never a string of this
 * repo. Undefined when the window holds none.
 * @param {string} cased the window with its case, whitespace collapsed
 * @returns {{label: string, text: string}[]|undefined}
 */
function takeRunins(cased) {
  const found = [];
  for (const m of cased.matchAll(RUNIN_LABEL)) {
    const before = cased.slice(0, m.index);
    if (m.index > 0 && !SENTENCE_END.test(before) && !BULLET_END.test(before)) continue;
    found.push({ label: m[1].replace(/\s+/g, " "), at: m.index, end: m.index + m[0].length });
  }
  const out = found.map((f, i) => ({
    label: f.label,
    text: cased.slice(f.end, found[i + 1]?.at ?? cased.length).replace(BULLETS_TRAILING, "").replace(/\s+/g, " ").trim(),
  }));
  return out.length ? out : undefined;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The name template a culture's description teaches by example
 * (`take: "patronym"`), read from the section's text AS PRINTED (RR 495-503).
 * An example is a given name and its parent, glossed ("G, … of P") beside a
 * quoted full name that opens with the same given name ("G <rest>"); the
 * template is what follows the given name, with the parent's name in it
 * replaced by `{parent}` and every later token dropped: the word that places
 * the parent in the name is the page's, and `{parent}` is the module's.
 * Several pairs in a section are tried in reading order; a pair whose parent
 * the quoted name does not hold is no patronym example and is skipped, so a
 * toponymic or a family-name example beside it reads as nothing. The relation
 * word in the gloss names the sex: "son" is the male template, "daughter" the
 * female. A pair with any other relation (a house, a clan) is the template of
 * both sexes only when the section teaches no son or daughter example.
 *
 * A section that prints only the male example gives the female template from
 * what it prints beside the relation words (a word glossed "daughter of", or
 * a second affix of an "-X or -Y" pair that the male template holds as its
 * own), else the male template stands for both. Undefined when no pair is
 * read, so a culture the page does not teach by example ships none.
 * @param {string} cased the section's text with its case, whitespace collapsed
 * @returns {{male?: string, female?: string}|undefined}
 */
function takePatronym(cased) {
  const out = {};
  let neutral;
  for (const q of cased.matchAll(/[“"]([^”"]+)[”"]/g)) {
    const full = q[1].trim().match(/^(\S+)\s+(\S.*)$/);
    if (!full || full[2].includes(",")) continue;
    const [, given, rest] = full;
    const glosses = cased.matchAll(new RegExp(`(?<![\\p{L}-])${escapeRe(given)},\\s+([^,“”"()]+)`, "gu"));
    for (const g of glosses) {
      const relation = g[1].trim();
      const parent = relation.match(/\bof\s+(?:\S+\s+)*?(\p{Lu}[\p{L}'’-]*)$/u)?.[1];
      if (!parent) continue;
      const tokens = rest.split(/\s+/);
      const at = tokens.findIndex((t) => t.toLowerCase().includes(parent.toLowerCase()));
      if (at < 0) continue;
      tokens[at] = tokens[at].replace(new RegExp(escapeRe(parent), "i"), "{parent}");
      const template = tokens.slice(0, at + 1).join(" ");
      if (/\bdaughters?\b/i.test(relation)) out.female ??= template;
      else if (/\bsons?\b/i.test(relation)) out.male ??= template;
      else neutral ??= template;
      break;
    }
  }
  if (!out.male && !out.female && neutral) return { male: neutral, female: neutral };
  if (!out.male) return Object.keys(out).length ? out : undefined;
  if (!out.female) {
    const wordBefore = (kin) => cased.match(new RegExp(`(\\S+)\\s*\\(\\s*[“"]\\s*${kin}\\s+of\\s*[”"]\\s*\\)`, "i"))?.[1];
    const maleWord = wordBefore("sons?");
    const femaleWord = wordBefore("daughters?");
    const tail = out.male.replace("{parent}", "").trim().toLowerCase();
    const pair = cased.match(/-([\p{L}]+)\s+or\s+-([\p{L}]+)/iu);
    if (maleWord && femaleWord && out.male.split(/\s+/).includes(maleWord)) {
      out.female = out.male.split(/\s+/).map((t) => (t === maleWord ? femaleWord : t)).join(" ");
    } else if (pair && tail === pair[1].toLowerCase()) {
      out.female = out.male.replace(new RegExp(`${escapeRe(pair[1])}$`, "i"), pair[2]);
    } else {
      out.female = out.male;
    }
  }
  return out;
}

/** A run-in head naming an action in lieu of another action, ending in its colon; group 1 is the action it stands in for. */
const IN_LIEU_HEAD = /action\s*in\s*lieu\s*of\s*([a-z]+)\s*:/g;
/** The words that name the movement action, which the `actionCost` take answers `action` for. */
const IN_LIEU_MOVEMENT = /action\s*in\s*lieu\s*of\s*movement(?![a-z])/;
/**
 * A clause saying a thing costs no action: a negated verb of spending, or "no", then the action, which may be named
 * the movement action and must not be named any other. Cut off short of its end, it does not match.
 */
const NO_ACTION = /\b(?:(?:not|never)\s+(?:require|take|cost|use|need|spend)s?|(?:cost|take|require)s?\s+no)\s+(?:an?\s+)?action\b(?:\s*in\s*lieu\s*of\s*movement(?![a-z]))?(?!\s*in\s*lieu)/g;

/**
 * The `actionCost` take: which `ACCESS_COSTS` key a movement-action list entry gives its step, or undefined.
 *
 * With `spec.listHead` the window is the text before the entry's opening words, and the entry is read from the list
 * it sits under: the LAST in-lieu head in the window decides, `action` when it stands in for movement and nothing
 * for any other head. Without it the window is the text after the anchor and only its first clause is read: a clause
 * saying a thing costs no such action answers `free`, one naming the movement action un-negated answers `action`.
 * A clause that carries any other negation, names the action both ways, or runs past the window before it ends
 * answers nothing, so a figure is never guessed from half a sentence.
 */
function takeActionCost(window, spec) {
  if (spec.listHead) {
    let head;
    for (const m of window.matchAll(IN_LIEU_HEAD)) head = m;
    return head?.[1] === "movement" ? "action" : undefined;
  }
  const end = window.search(/[.;)]/);
  if (end < 0) return undefined;
  const clause = window.slice(0, end);
  const rest = clause.replace(NO_ACTION, " ");
  const negated = rest !== clause;
  const stillNegated = /\b(?:not|no|never|without|nor)\b|n['’]t\b/.test(rest);
  const names = IN_LIEU_MOVEMENT.test(rest);
  if (negated) return names || stillNegated ? undefined : "free";
  return names && !stillNegated ? "action" : undefined;
}

/**
 * One `take` micro-pattern applied to a lowercased text window: the figure the
 * named take reads from it, or undefined.
 */
export function takeProse(window, take, spec = {}, extraction = null) {
  const num = (s) => Number(s.replace(/,/g, ""));
  switch (take) {
    case "levelLadder":
      return levelLadder(window, spec.split);
    case "int": {
      const m = window.match(/-?\d[\d,]*/);
      return m ? num(m[0]) : undefined;
    }
    case "gp": {
      const m = window.match(/(-?[\d,]+)\s*gp/);
      return m ? num(m[1]) : undefined;
    }
    case "sp": {
      const m = window.match(/(-?[\d,]+)\s*sp/);
      return m ? num(m[1]) : undefined;
    }
    case "pct": {
      const m = window.match(/(\d+)\s*%/);
      return m ? num(m[1]) : undefined;
    }
    case "pct2": {
      const m = window.match(/(\d+)\s*%[^%]*?(\d+)\s*%/);
      return m ? [num(m[1]), num(m[2])] : undefined;
    }
    case "gpRange": {
      const m = window.match(/([\d,]+)\s*gp\s*to\s*([\d,]+)\s*gp/);
      return m ? { min: num(m[1]), max: num(m[2]) } : undefined;
    }
    case "signedInt": {
      const m = window.match(/-\s?\d+|\+\s?\d+|\d+/);
      return m ? num(m[0].replace(/\s/g, "")) : undefined;
    }
    case "signed": {
      // A figure that carries its sign, and nothing else: a row whose own
      // wording holds bare numbers (a fraction, a ratio) is read past them to
      // the modifier it prints.
      const m = window.match(/[-+]\s?\d+/);
      return m ? num(m[0].replace(/\s/g, "")) : undefined;
    }
    case "quantity": {
      // The first signed figure in the lib's quantity shape (`quantity` in
      // lib/tables.mjs): a "+" or "or more" straight after it marks a floor,
      // and a "per" within two words of it names the unit it is counted in —
      // the clause after it, cut at three words. A "per" always yields a
      // unit: a rate read without one would be counted once. A "+" followed
      // by a figure is arithmetic, not a floor.
      const m = window.match(/([-+])?\s?(\d[\d,]*)(\s*\+(?!\s?\d)|\s+or\s+(?:more|greater|higher))?/);
      if (!m) return undefined;
      const value = num(`${m[1] === "-" ? "-" : ""}${m[2]}`);
      const rest = window.slice(m.index + m[0].length);
      const perAt = /^\s*(?:[a-z]+\s+){0,2}?per\s+/.exec(rest);
      const per = perAt
        ? rest.slice(perAt[0].length).split(/[.,;:)]|\s(?:and|or|if|when|to|for|on)\s/)[0].trim().split(/\s+/).slice(0, 3).join(" ")
        : "";
      return { value, ...(m[3] ? { atLeast: true } : {}), ...(per ? { per } : {}) };
    }
    case "wordInt": {
      const m = window.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/);
      return m ? WORD_INTS[m[1]] : undefined;
    }
    case "wagePeriod": {
      // The prose counterpart of the `wagePeriod` cell pattern: a wage span
      // written into a sentence ("a week's pay") rather than tabulated.
      const m = window.match(/\b(day|week|month|year)\b/);
      return m ? m[1] : undefined;
    }
    case "sizeList": {
      // The weapon-size words a clause names (RR 121), in reading order, up to
      // the word that ends the list ("weapons"). The size vocabulary is the
      // module's own (`equipment/config.mjs` `SIZE`); which sizes a rule names
      // is the page's.
      const head = window.split(/\bweapons?\b/)[0];
      const sizes = [...new Set([...head.matchAll(/\b(tiny|small|medium|large)\b/g)].map((m) => m[1]))];
      return sizes.length ? sizes : undefined;
    }
    case "nounList": {
      // The nouns of one comma-separated list, cut at the extraction's `until`; a window lacking the cut reads nothing.
      const cut = spec.until ? new RegExp(spec.until).exec(window) : null;
      if (spec.until && !cut) return undefined;
      const head = cut ? window.slice(0, cut.index) : window;
      const nouns = head
        .split(/\s*,\s*(?:(?:or|and)\s+)?|\s+(?:or|and)\s+/)
        .map((w) => w.replace(/^\s*(?:an?|the)\s+/, "").replace(/[^\p{L}\p{N}'’ -]/gu, "").trim())
        .filter(Boolean);
      const list = [...new Set(nouns)];
      return list.length ? list : undefined;
    }
    case "commaList": {
      // The clauses of one printed list, cut at the extraction's `until`, split on the
      // commas alone (a clause keeps its own "and") with the closing "and" of the
      // list dropped. The extraction states the `count` of clauses the page prints; a
      // window that holds any other number reads nothing.
      const cut = spec.until ? new RegExp(spec.until).exec(window) : null;
      if (spec.until && !cut) return undefined;
      const items = (cut ? window.slice(0, cut.index) : window).split(",").map((s) => s.trim().replace(/^and\s+/, "")).filter(Boolean);
      return items.length && items.length === spec.count ? items : undefined;
    }
    case "actionCost":
      return takeActionCost(window, spec);
    case "rarityTier": {
      // rarity ladder word → camel key ("very rare" → "veryRare")
      const m = window.match(/\b(ubiquitous|common|uncommon|very rare|extremely rare|rare|legendary)\b/);
      if (!m) return undefined;
      return m[1].replace(/ (\w)/g, (_, c) => c.toUpperCase());
    }
    case "dice": {
      const m = window.match(/\d+d\d+/);
      return m ? m[0] : undefined;
    }
    case "rollFormula": {
      // A die as Foundry rolls it: a printed exploding mark ("NdM!") is
      // Foundry's `x` modifier, which `dice` reads past.
      const m = window.match(/(\d*)d(\d+)(\s*!)?/);
      return m ? `${m[1] || 1}d${m[2]}${m[3] ? "x" : ""}` : undefined;
    }
    case "num": {
      // A figure that may carry a decimal point as well as thousands
      // separators.
      const m = window.match(/-?\d[\d,]*(?:\.\d+)?|-?\.\d+/);
      return m ? num(m[0]) : undefined;
    }
    case "fractionWord": {
      // A share written in words: "half", "one quarter", "a third", "two
      // thirds" -> 0.5, 0.25, 1/3, 2/3.
      const m = window.match(/\b(?:(a|an|one|two|three|four|five)\s+)?(half|halves|thirds?|quarters?|fourths?|fifths?|sixths?|eighths?|tenths?)\b/);
      if (!m) return undefined;
      const den = { half: 2, halve: 2, third: 3, quarter: 4, fourth: 4, fifth: 5, sixth: 6, eighth: 8, tenth: 10 }[m[2].replace(/s$/, "")];
      const top = !m[1] || /^(a|an|one)$/.test(m[1]) ? 1 : WORD_INTS[m[1]];
      return top / den;
    }
    case "band": {
      const m = window.match(/(\d+)\s*[-–]\s*(\d+)/);
      return m ? [Number(m[1]), Number(m[2])] : undefined;
    }
    case "times": {
      // A multiplier written as a word or a count: "twice", "thrice", "ten
      // times", "3 times", "double", and the verb forms "doubled", "triples".
      const m = window.match(/\b(twice|double[ds]?|thrice|triple[ds]?)\b|\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+times\b/);
      if (!m) return undefined;
      if (m[1]) return /twice|double/.test(m[1]) ? 2 : 3;
      return /^\d+$/.test(m[2]) ? Number(m[2]) : WORD_INTS[m[2]];
    }
    case "roman": {
      // The first market-class numeral ("class ii" → 2). Longest first, so
      // "iii" is never read as "ii".
      const m = window.match(/\b(vi|iv|v|iii|ii|i)\b/);
      return m ? { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6 }[m[1]] : undefined;
    }
    case "bandEdges": {
      // Every band of a 2d6-style result column in reading order: "2-" is
      // open below, "12+" open above, "3 – 5" closed. Rows are keyed by
      // their ORDER; what each rung means is the consumer's procedure.
      const out = [];
      for (const m of window.matchAll(/(\d+)\s*[-–]\s*(\d+)|(\d+)\s*([-+])(?!\s*\d)/g)) {
        if (m[1]) out.push({ min: Number(m[1]), max: Number(m[2]) });
        else out.push(m[4] === "-" ? { min: null, max: Number(m[3]) } : { min: Number(m[3]), max: null });
      }
      return out.length ? out : undefined;
    }
    case "colorList": {
      // The COLOUR clause of a hair or eye sentence (RR 495-503) only. The
      // sentence opens with shape/texture words and then a colour lead-in
      // (colored / coloration / colour of / with); the list starts at that
      // lead-in, so cut there, then split on commas and the trailing and/or.
      const sentence = window.split(".")[0];
      // FIRST lead-in: a trailing clause that opens with its own lead-in (RR
      // 495) must extend the list, not replace it. A sentence with no lead-in at all keeps the
      // whole predicate — the shape/texture words drop out in the filter below.
      const LEAD = /\b(?:colou?red|colou?ration|varying|between|colou?rs?|of|with|either|usually|sometimes|but|occasionally|seen|a|an|striking|to)\b/gi;
      const lead = sentence.match(/\b(?:colou?red|colou?ration|colou?rs?\s+of|with)\b/i);
      const body = lead ? sentence.slice(lead.index) : sentence.replace(/^\s*(?:are|is)\b/i, "");
      // Split on commas and every connective, then strip lead-in vocabulary
      // from EACH part — a clause can carry a lead-in of its own (RR 495, 500).
      const parts = body
        .split(/,|\band\b|\bor\b|\bbut\b/)
        .map((s) =>
          s
            .replace(LEAD, " ")
            .replace(/[^a-z\- ]/gi, " ")
            .replace(/\s+/g, " ")
            .replace(/\s+in$/i, "")
            .trim()
        )
        .filter((s) => s && s.length < 24 && !NON_COLOUR.test(s));
      return parts.length ? [...new Set(parts)] : undefined;
    }
    case "phrase": {
      const s = window.split(".")[0].replace(/\s+/g, " ").trim();
      return s || undefined;
    }
    case "window": {
      // The raw span, periods and all — for anchors whose values live in
      // SEVERAL sentences (JJ build paragraphs); the consumer parses the
      // window mechanically.
      const s = window.replace(/\s+/g, " ").trim();
      return s || undefined;
    }
    case "sexWord": {
      // The sex word of a class description's opening clause (RR 56).
      const m = window.match(/\b(women|woman|female|men|man|male)\b/);
      if (!m) return undefined;
      return /wom|female/.test(m[1]) ? "female" : "male";
    }
    case "alignmentWord": {
      const m = window.match(/\b(lawful|neutral|chaotic)\b/);
      return m ? m[1] : undefined;
    }
    default:
      return rowTake(window, take, spec, extraction);
  }
}

/**
 * Where one row of a modifier list ends: a bullet glyph, or the signed figure
 * a row prints. A symbol font's bullet reaches the text layer as whatever code
 * its slot holds, a C1 control or a private-use character as often as U+2022.
 */
const ROW_EDGE = /[\u0080-\u009F\u2022\uE000-\uF8FF]|[-+]\s?\d+/g;

/** The longest row label kept; anything longer ran past its row into prose. */
const ROW_LABEL_MAX = 200;

/**
 * The wording of the modifier row an anchor sits in: the text between the row
 * edge before the anchor and the one after it, where an edge is a bullet or a
 * signed figure (`ROW_EDGE`). A list that prints its figure after the wording
 * and one that prints it before are both read this way. The row that ends the
 * page has no edge after it and runs to the end of the text. Undefined when no
 * edge opens the row inside `span`, or the row is longer than a row is.
 *
 * A small-caps initial reaches the text layer as its own lowercase run, so a
 * label opening with one is rejoined and capitalized.
 */
function rowLabel(text, at, len, span) {
  const head = text.slice(Math.max(0, at - span), at);
  let open = null;
  for (const m of head.matchAll(ROW_EDGE)) open = m;
  if (!open) return undefined;
  const start = at - head.length + open.index + open[0].length;
  const tail = text.slice(at + len, at + len + span);
  const close = tail.search(ROW_EDGE);
  const end = close >= 0 ? at + len + close : at + len + span >= text.length ? text.length : -1;
  if (end < 0) return undefined;
  const label = text
    .slice(start, end)
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^([a-z]) (?=[a-z])/, "$1");
  if (!label || label.length > ROW_LABEL_MAX) return undefined;
  return label[0].toUpperCase() + label.slice(1);
}

/**
 * The runs of a page's reading order that belong to the heading whose key is
 * `section.key`: everything after the heading up to the next run set at
 * `section.headH` or taller, or to the end of the page. Empty when no heading
 * on the page has the key, so a page that does not print it yields nothing.
 */
function sectionRuns(its, section) {
  const heading = findHeading(its, section.headH, section.key);
  if (!heading) return [];
  const next = its.findIndex((it, i) => i > heading.to && it.h >= section.headH);
  return its.slice(heading.to + 1, next < 0 ? undefined : next);
}

/**
 * Whether a section's text goes on past the page: the heading is on the page
 * and no run at `section.headH` or taller follows it, so its last paragraph can
 * be cut off at the foot and finished at the head of the next page.
 */
function sectionRunsOn(its, section) {
  const heading = findHeading(its, section.headH, section.key);
  return !!heading && !its.some((it, i) => i > heading.to && it.h >= section.headH);
}

/**
 * Where `find` (a phrase), `findRe` (a pattern, for a phrase that carries a
 * word the page sets and the extraction does not name) or `findKey` (the `printKey`
 * of one word, so the extraction holds the word's key and never the word) first
 * stands in `text` at or after its `occurrence`th place: `{idx, len}`, or null.
 */
function findIn(text, v) {
  if (v.findKey) return keyTokenAt(text, v.findKey, v.occurrence ?? 1);
  if (v.findRe) {
    const re = new RegExp(v.findRe, "g");
    let m;
    for (let n = v.occurrence ?? 1; n > 0; n--) if (!(m = re.exec(text))) return null;
    return { idx: m.index, len: m[0].length, match: m };
  }
  const find = v.find.toLowerCase();
  let idx = -1;
  for (let n = v.occurrence ?? 1; n > 0; n--) {
    idx = text.indexOf(find, idx + 1);
    if (idx < 0) return null;
  }
  return { idx, len: find.length };
}

/** The longest passage `takePassage` reads; a longer one has lost its bound. */
const PASSAGE_MAX = 1500;

/**
 * `take: "passage"`: the text from a value's anchor to its bound, in the page's
 * own case and with its whitespace collapsed. The anchor opens the passage. The
 * bound is the anchor of another value of the extraction (`untilKey`), for a run of
 * paragraphs each opening on its own term, or a count of sentences
 * (`sentences`), for the last of a run or a lone one; a sentence ends at a stop
 * before a capital, a quote or the end of the text. Nothing is read when the
 * bound is not found after the anchor, when the value names none, or when the
 * passage is longer than `PASSAGE_MAX`: an unbounded read would run into the
 * next paragraph or the page's furniture.
 *
 * @param {{untilKey?: string, sentences?: number}} v the value's spec
 * @param {{idx: number, len: number}} at the anchor's place in `cased`
 * @param {string} cased the flowed text, in the page's case
 * @param {{idx: number}|null} stop the `untilKey` value's anchor, found in the same text
 * @returns {string|undefined}
 */
function takePassage(v, at, cased, stop) {
  let end = null;
  if (v.untilKey) end = stop && stop.idx > at.idx ? stop.idx : null;
  else if (v.sentences > 0) {
    const ends = [...cased.slice(at.idx + at.len).matchAll(/[.!?]["”’)\]]*(?=\s+[\p{Lu}"“‘(]|\s*$)/gu)];
    const last = ends[v.sentences - 1];
    end = last ? at.idx + at.len + last.index + last[0].length : null;
  }
  if (end === null) return undefined;
  const passage = cased.slice(at.idx, end).replace(/\s+/g, " ").trim();
  return passage && passage.length <= PASSAGE_MAX ? passage : undefined;
}

/**
 * Put the figure a value's own token table (`words`) gives its captured word.
 * @param {unknown} value
 * @param {string|null} word
 * @param {Record<string, unknown>} out
 * @returns {boolean} whether the value is read this way
 */
function takeWord(value, word, out) {
  const { key, words } = /** @type {{key: string, words?: Record<string, number>}} */ (value);
  const figure = words?.[(word ?? "").trim()];
  if (figure !== undefined) out[key] = figure;
  return Boolean(words);
}

/**
 * `proseValues`: values the book states in running prose rather than a grid.
 * Each capture is an ANCHOR PHRASE (never containing the value) plus a `take`
 * micro-pattern applied to the text window after it (or before, with
 * `before: true`); repeated phrasings disambiguate by `occurrence` in reading
 * order. The page is flattened to two-column reading order (L then R at
 * `colSplit`), lowercased and whitespace-collapsed. With `section: {key, headH}` the text is bounded to the part of the page that
 * follows the heading whose `printKey` is `key` (`sectionRuns`), so a phrase
 * shared by several headings' paragraphs is read from the paragraph under the
 * one asked for. Phrases are matched on the lowercased page.
 *
 * A value with `take: "printed"` and `findRe` with `group: n` reads that
 * capture in the page's own case, so a name arrives as the page spells it.
 *
 * A value with `findKey` in place of `find` is anchored on a word named by its
 * `printKey`; with `take: "anchor"` it reads that word as printed, so the
 * extraction holds a key and the page supplies the word.
 *
 * A value with `take: "patronym"` names no phrase: it reads the whole
 * section's text (`takePatronym`). With `runOn: true` on the value and the
 * following page's items in `extraction.runOn`, a section that is still open at the
 * foot of its page (`sectionRunsOn`) also reads that page's runs up to its
 * first heading, so a paragraph the print breaks across the page is read whole.
 *
 * A value with `findRe` and `group: n` reads its `take` from capture group `n`
 * of the match (0 the whole match) instead of from the text after it, so a
 * phrase around the figure anchors it and the figure is the capture.
 *
 * A value with `words` reads its capture through that token table (a count
 * spelled out), and nothing where the table lacks the word.
 *
 * A value with `take: "passage"` reads the page's words from its anchor to its
 * bound (`takePassage`), and the extraction's `exclude` boxes keep a table set
 * between two halves of a paragraph out of the flow.
 */
export function extractProseValues(items, extraction) {
  const split = extraction.colSplit ?? 300;
  const { xMin = 20, xMax = 600 } = extraction.column ?? {};
  // `exclude`: boxes `{xMin, xMax, yMin, yMax}` whose runs are left out of the
  // flow, so a table set between two halves of a paragraph does not read as part of it.
  const inside = (i, b) => i.x >= (b.xMin ?? -Infinity) && i.x <= (b.xMax ?? Infinity) && i.y >= (b.yMin ?? -Infinity) && i.y <= (b.yMax ?? Infinity);
  const readingOrder = (pageItems) => pageItems
    .filter((i) => i.x >= xMin && i.x < xMax && i.y >= (extraction.yMin ?? 55) && i.y <= (extraction.yMax ?? 765) && !(extraction.exclude ?? []).some((b) => inside(i, b)))
    .sort((a, b) => ((a.x < split ? 0 : 1) - (b.x < split ? 0 : 1)) || (a.y - b.y) || (a.x - b.x));
  const flat = (runs) => runs.map((i) => i.str).join(" ").replace(/\s+/g, " ");
  let its = readingOrder(items);
  let tail = [];
  if (extraction.section) {
    if (extraction.runOn && sectionRunsOn(its, extraction.section)) {
      const later = readingOrder(extraction.runOn);
      const stop = later.findIndex((it) => it.h >= extraction.section.headH);
      tail = later.slice(0, stop < 0 ? undefined : stop);
    }
    its = sectionRuns(its, extraction.section);
  }
  const printed = flat(its);
  const text = printed.toLowerCase();
  // Anchors are found in the lowercased text and a label is cut from the page
  // as printed, so the two must index alike; a glyph whose lowercase form is
  // longer breaks that, and the label is then cut from the lowercased text.
  const cased = printed.length === text.length ? printed : text;
  const runOnPrinted = flat([...its, ...tail]);
  const runOnCased = runOnPrinted.length === runOnPrinted.toLowerCase().length ? runOnPrinted : runOnPrinted.toLowerCase();
  const out = {};
  for (const v of extraction.values) {
    if (v.take === "patronym") {
      const got = takePatronym(v.runOn ? runOnCased : cased);
      if (got) out[v.key] = got;
      continue;
    }
    const found = findIn(text, v);
    if (!found) continue; // absent, not undefined: page-span merges keep earlier pages' captures
    const { idx, len } = found;
    // `take: "anchor"`: the matched word itself, as the page prints it, with the
    // punctuation either side of it dropped. A word named by `findKey` is read
    // this way, so a label arrives from the Judge's page and never from an extraction.
    if (v.take === "anchor") {
      const word = cased.slice(idx, idx + len).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      if (word) out[v.key] = word;
      continue;
    }
    // `take: "passage"`: the page's own words from the anchor to where the
    // value's bound falls (`takePassage`).
    if (v.take === "passage") {
      const stopSpec = v.untilKey ? extraction.values.find((o) => o.key === v.untilKey) : null;
      const got = takePassage(v, found, cased.length === text.length ? cased : text, stopSpec ? findIn(text, stopSpec) : null);
      if (got) out[v.key] = got;
      continue;
    }
    // `take: "printed"` with `group`: that capture as the page spells it, for a
    // name the extraction must not hold. Read from the page's own case at the
    // match, when the lowercased text indexes alike.
    if (v.take === "printed") {
      const at = new RegExp(v.findRe, "iy");
      at.lastIndex = idx;
      const word = cased.length === text.length && v.group != null ? at.exec(cased)?.[v.group]?.replace(/\s+/g, " ").trim() : "";
      if (word) out[v.key] = word;
      continue;
    }
    // `words`: the capture is a word of the value's own token table, which gives its figure.
    const captured = v.group != null ? String(found.match?.[v.group] ?? "") : null;
    if (takeWord(v, captured, out)) continue;
    const span = v.span ?? 90;
    const window = captured ?? (v.before ? text.slice(Math.max(0, idx - span), idx) : text.slice(idx + len, idx + len + span));
    // `runins` is read from the page's own case; every other take reads the
    // lowercased window.
    const casedWindow = captured ?? (v.before ? cased.slice(Math.max(0, idx - span), idx) : cased.slice(idx + len, idx + len + span));
    let val = v.take === "runins" ? takeRunins(casedWindow.trim()) : takeProse(window, v.take ?? "int", v, extraction);
    if (v.before && captured === null && val !== undefined) {
      // before-windows want the LAST match, not the first
      let last;
      const re = { pct: /(\d+)\s*%/g, gp: /(-?[\d,]+)\s*gp/g, int: /-?\d[\d,]*/g, num: /-?\d[\d,]*(?:\.\d+)?/g, signedInt: /[-+]\s?\d+/g, signed: /[-+]\s?\d+/g }[v.take ?? "int"];
      if (re) {
        for (const m of window.matchAll(re)) last = m[1] ?? m[0];
        if (last !== undefined) val = Number(String(last).replace(/[,\s]/g, ""));
      }
    }
    if (val === undefined) continue;
    out[v.key] = val;
    // `label: true`: the row's own wording rides beside its figure, as
    // `<key>Label`. It is the reader's page and never a string of this repo.
    if (v.label) {
      const label = rowLabel(cased, idx, len, v.labelSpan ?? ROW_LABEL_MAX);
      if (label) out[`${v.key}Label`] = label;
    }
  }
  return out;
}


/**
 * `indentTree`: every row of a printed taxonomy, with its depth taken from
 * how far the cell is indented.
 *
 * This shape names nothing: the extraction carries only geometry — where the
 * region starts, which x-bands hold which column, and the indent step that
 * turns a cell's x into its place in the tree. What the rows SAY is read from
 * the reader's own book.
 *
 * Depth is `round((x - baseX) / step)`, so a cell one step in is a child of
 * the last cell one step out. Rows whose first run sits left of `baseX` — a
 * heading, a drop-cap, a footnote marker — are dropped, as are runs taller
 * than `bodyMaxH`, which is what keeps the section title and the page
 * furniture out of the tree. A run after the first that opens with a bracket is
 * no part of a column's cell where the column names a cell for it (`aside`).
 *
 * @returns {{rows: {depth: number, parent: number|null, …columns}[]}}
 */
export function extractIndentTree(items, extraction) {
  const { baseX = 0, step = 36, bodyMaxH = 10, yMin = 0, yMax = Infinity } = extraction;
  const body = items.filter((it) => it.h < bodyMaxH && it.y >= yMin && it.y <= yMax);
  const rows = rowsByY(body, extraction.rowTol ?? 3);
  const out = [];
  // One open ancestor per depth, so a row's parent is whatever last stood one
  // step to its left — which is what an indent MEANS on a printed tree.
  const openAt = [];
  for (const r of rows) {
    const cells = {};
    for (const col of extraction.columns ?? []) {
      const runs = r.items.filter((it) => it.x >= col.xMin && it.x <= col.xMax);
      const cut = col.aside ? runs.findIndex((it, i) => i > 0 && it.str.trimStart().startsWith("(")) : -1;
      const parts = cut < 0 ? [[col.key, runs]] : [[col.key, runs.slice(0, cut)], [col.aside, runs.slice(cut)]];
      for (const [key, own] of parts) {
        const text = own.map((it) => it.str).join("").replace(/\s+/g, " ").trim();
        if (text) cells[key] = text;
      }
    }
    const first = r.items.find((it) => it.x >= baseX - 1);
    if (!first || !Object.keys(cells).length) continue;
    const depth = Math.max(0, Math.round((first.x - baseX) / step));
    openAt.length = depth;
    const parent = depth > 0 ? (openAt[depth - 1] ?? null) : null;
    openAt[depth] = out.length;
    out.push({ depth, parent, ...cells });
  }
  return { rows: out };
}

/** @typedef {import("./prose-rows.mjs").StatedRow} StatedRow */
/** @typedef {import("./prose-rows.mjs").Run[]} Runs */

/**
 * `statedRows`: paragraphs read by position, a row each, over the pages of the extraction's span (`prose-rows.mjs`).
 * @type {(items: Runs, extraction: {rows: StatedRow[], span?: Runs[], set?: object, locate?: string}) => object}
 */
const extractStatedRows = (items, extraction) => readStatedRows(extraction.span ?? [items], extraction, slugLabel);

/**
 * `statedRow`: the one paragraph of a value block, read the same way; empty where it does not read.
 * @type {(items: Runs, extraction: {row: StatedRow, locate?: string}) => object}
 */
const extractStatedRow = (items, extraction) => readStatedRow([items], extraction.row, slugLabel, extraction.locate ?? "") ?? {};

/**
 * `paragraphs`: the running text of the pages of the extraction's span, a paragraph an entry (`prose-paragraphs.mjs`).
 * @type {(items: import("./extract.mjs").Item[], extraction: {bodyH: number, from?: number, boxes?: import("./prose-paragraphs.mjs").Box[], span?: import("./extract.mjs").Item[][]}) => object}
 */
const extractParagraphs = (items, extraction) => readParagraphs(extraction.span ?? [items], extraction);

const SHAPES = { indentTree: extractIndentTree, gridRows: extractGridRows, pairs: extractPairs, nameList: extractNameList, bandGrid: extractBandGrid, harvestPairs: extractHarvestPairs, bandList: extractBandList, proseValues: extractProseValues, statedRows: extractStatedRows, statedRow: extractStatedRow, pageCells: extractPageCells, paragraphs: extractParagraphs };

/**
 * A page set on its side, as the table's reading frame sees it: `"cw"` for text
 * that reads downward (the page's top is the table's left), `"ccw"` for text
 * that reads upward. Each item's start moves to `x` along its reading
 * direction and `y` down the table's rows; a run's width and height are kept.
 * The frame comes from the page box the items carry (`pageItems`), never from
 * where the items fall, so a table's columns are the same numbers on every page
 * turned the same way.
 */
function turnItems(items, turn) {
  const box = items.box;
  if (!box) throw new Error("table-extract: a turned extraction needs the page box that pageItems puts on its items");
  if (turn !== "cw" && turn !== "ccw") throw new Error(`table-extract: unknown turn "${turn}"`);
  return items.map((it) => (turn === "cw" ? { ...it, x: it.y, y: box.width - it.x } : { ...it, x: box.height - it.y, y: it.x }));
}

/** The top face of percentile dice, printed "00". */
const PERCENTILE = 100;

/**
 * Rows whose first band has no least figure and whose last has no greatest, however the page words that.
 * @param {Record<string, unknown>[]} rows
 * @returns {Record<string, unknown>[]}
 */
function openBands(rows) {
  return rows.map(({ label, ...row }, i) => {
    const figures = [...String(label).matchAll(/\d+/gu)].map(Number);
    return { ...row, ...(i > 0 ? { min: figures[0] } : {}), ...(i < rows.length - 1 ? { max: figures.at(-1) } : {}) };
  });
}

/**
 * A read grid as rolled lists of the die bands its labels print (`emit.bands`). A row with no band is left out,
 * and a lone "00" that closes a list is the top face of percentile dice. A list thrown with modifiers (`emit.dice`,
 * the prose value that names its roll) is open at both ends, its labels read by their figures alone (`openBands`).
 * @param {Record<string, Record<string, unknown>>} raw
 * @param {{emit: {bands: "rows" | "columns", dice?: object}, cellColumns: {key: string}[]}} extraction
 * @param {unknown} items the page's runs
 * @returns {Record<string, unknown>}
 */
function bandLists(raw, { emit, cellColumns }, items) {
  const wordsOf = (/** @type {unknown} */ cell) => (typeof cell === "string" ? cell : "");
  const read = emit.dice ? openBands(Object.values(raw)) : Object.values(raw).filter((row) => row.min !== undefined);
  const rows = read.map((row, i) => (i && row.max === 0 ? { ...row, min: PERCENTILE, max: PERCENTILE } : row));
  const listOf = (/** @type {string} */ key, /** @type {{key: string}[]} */ beside) => rows.map((row) => ({ min: row.min, max: row.max, text: wordsOf(row[key]), ...Object.fromEntries(beside.map((column) => [column.key, wordsOf(row[column.key])])) }));
  if (emit.bands === "columns") return Object.fromEntries(cellColumns.map(({ key }) => [key, listOf(key, [])]));
  const [first, ...beside] = cellColumns;
  return { rows: listOf(first.key, beside), ...(emit.dice ? extractProseValues(items, { values: [emit.dice] }) : {}) };
}

/**
 * Shape the raw keyed extraction into the ruledata table's JSON, per
 * `extraction.emit`: `{container:"rows", keyField}` → `{rows:[{<keyField>, …}]}`
 * (each spec key becomes a row); `{wrap:"byMarketClass"}` → `{byMarketClass:
 * <keyed>}`; `{field: "text"}` → each key's one value under that field; `{bands:"rows"}` → `{rows:[{min, max, text, …}]}`, a rolled list whose
 * text is the first column and whose other columns stand beside it;
 * `{bands:"columns"}` → one rolled list per column, by its key; absent → the keyed object as-is.
 *
 * `extraction.turn` (`"cw"` or `"ccw"`) first maps the items of a page printed
 * sideways, and of a `span`'s pages, into the table's reading frame
 * (`turnItems`), so every shape and every x and y the extraction states are in
 * that frame. It changes no reader.
 */
export function extractTable(items, extraction) {
  const fn = SHAPES[extraction.shape];
  if (!fn) throw new Error(`table-extract: unknown shape "${extraction.shape}"`);
  if (extraction.turn) {
    items = turnItems(items, extraction.turn);
    if (extraction.span) extraction = { ...extraction, span: extraction.span.map((pg) => turnItems(pg, extraction.turn)) };
  }
  const raw = fn(items, extraction);
  if (extraction.emit?.container) {
    const kf = extraction.emit.keyField;
    return { [extraction.emit.container]: extraction.rows.map((s) => (kf ? { [kf]: s.key, ...raw[s.key] } : raw[s.key])) };
  }
  if (extraction.emit?.bands) return bandLists(raw, extraction, items);
  if (extraction.emit?.field) return Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, { [extraction.emit.field]: value }]));
  if (extraction.emit?.wrap) return { [extraction.emit.wrap]: raw };
  if (extraction.emit?.path) {
    // Nest the keyed result at a path, deep-merging any static structure
    // (module labels etc. — structure, never book values).
    let out = raw;
    for (const key of [...extraction.emit.path].reverse()) out = { [key]: out };
    const merge = (a, b) => {
      for (const [k, v] of Object.entries(b)) a[k] = v && typeof v === "object" && !Array.isArray(v) ? merge(a[k] ?? {}, v) : v;
      return a;
    };
    return extraction.emit.merge ? merge(out, extraction.emit.merge) : out;
  }
  if (extraction.emit?.wrapCulture) {
    const { cultureId, ...meta } = extraction.emit.wrapCulture;
    return { list: { [cultureId]: { ...meta, ...raw } } };
  }
  return raw;
}
