/**
 * Drafts the spans of a treasure-type cell (`transforms/hoard-cells.mjs`) from
 * its text, for an author stating a printing's cells by position and for the
 * suites that build invented rows. A cell is cut into its clauses where the
 * page separates them (a semicolon, a plus, a comma before a figure), a
 * trailing bracketed figure is covered, and each clause is read as an optional
 * chance, then a count and a noun in either order. A clause with no count
 * states none. The draft is only a proposal: `hoardCellProblems` proves it
 * against the text, and the author reads each one against the page.
 *
 * `draftCell(text)` is the draft of one cell and `stateRow(row)` a type row
 * with its `terms` read through the drafts. The map in
 * `table-extractions-treasure-cells.mjs` is the drafts of every cell of the
 * five printed grids, each proven against its page by
 * `check-treasure-tables.mjs`.
 */
import { hoardTerms, hoardTokenRuns } from "../../scripts/importer/transforms/hoard-cells.mjs";
import { parseDice } from "../../scripts/treasure/hoard-logic.mjs";

const NOTE = /\s*\(\s*(?:[\d,.]+\s+[^\s\d()]*|[\d,.]+(?:[^\s\d(),.][^\s\d()]*)?)\s*\)\s*$/;
const SEPARATOR = /\s*(?:;|,(?=\s+\d)|\s\+\s)\s*/g;
const LABELS = new Set(["category", "avgValue", "terms"]);

/**
 * The draft of one cell's spans, `{read, cover?}`; null for a cell with no tokens.
 * @param {string} cell the cell's text
 */
export function draftCell(cell) {
  const text = String(cell ?? "").replaceAll(/\s+/g, " ").trim();
  const runs = hoardTokenRuns(text);
  if (!runs.length) return null;
  const note = NOTE.exec(text);
  const bodyEnd = note ? note.index : text.length;
  const parts = [];
  let at = 0;
  for (const m of text.slice(0, bodyEnd).matchAll(SEPARATOR)) {
    parts.push([at, m.index]);
    at = m.index + m[0].length;
  }
  parts.push([at, bodyEnd]);
  const read = [];
  const cover = [];
  const within = (a, b) => runs.map((r, i) => (r.from >= a && r.to <= b ? i : -1)).filter((i) => i >= 0);
  for (const [a, b] of parts) {
    let idx = within(a, b);
    if (!idx.length) continue;
    const clause = {};
    if (/^\d{1,3}%$/.test(runs[idx[0]].token)) {
      clause.chance = [idx[0], idx[0] + 1];
      const never = Number.parseInt(runs[idx[0]].token, 10) === 0;
      idx = idx.slice(1);
      if (never) {
        read.push(clause);
        if (idx.length) cover.push([idx[0], idx.at(-1) + 1]);
        continue;
      }
    }
    if (idx.length) {
      const last = idx.at(-1);
      if (parseDice(runs[idx[0]].token)) {
        clause.count = [idx[0], idx[0] + 1];
        if (idx.length > 1) clause.noun = [idx[1], last + 1];
      } else if (idx.length > 1 && parseDice(runs[last].token)) {
        clause.count = [last, last + 1];
        clause.noun = [idx[0], idx.at(-2) + 1];
        clause.first = 1;
      } else clause.noun = [idx[0], last + 1];
    }
    read.push(clause);
  }
  if (note) {
    const tail = within(bodyEnd, text.length);
    if (tail.length) cover.push([tail[0], tail.at(-1) + 1]);
  }
  return { read, ...(cover.length ? { cover } : {}) };
}

/**
 * A type row with its `terms` stated from its cells' drafts, for an invented row
 * in a suite: every column but the labels is a cell, and a cell whose draft
 * does not read is left out of `terms`.
 * @param {object} row the type row's cells
 */
export function stateRow(row) {
  const terms = {};
  for (const column of Object.keys(row ?? {})) {
    if (LABELS.has(column)) continue;
    const text = String(row?.[column] ?? "").replaceAll(/\s+/g, " ").trim();
    const read = hoardTerms(text, draftCell(text));
    if (read) terms[column] = read;
  }
  return { ...row, terms };
}
