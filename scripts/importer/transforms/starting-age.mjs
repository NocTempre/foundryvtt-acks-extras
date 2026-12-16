/**
 * Stage 2 transform: the stored Character Starting Age table (RR 19, the
 * registry's `chargen.startingAge`) to the starting-age formula of each class
 * document. It reads the stored rows and the class documents' own names; it
 * opens no book and matches no word.
 *
 * The extraction stores a row's three bands raw, as `label1`/`formula1` to
 * `label3`/`formula3`. A class is matched to a label by `printKey`, the fold
 * the importer compares printed names by. A band whose label is empty, or
 * whose formula is not a dice formula (digits, `d`, `+` and `-` only), is left
 * out, so a cell that did not read never reaches a class.
 */
import { printKey } from "../printed-name.mjs";

/** The three label/formula bands of a stored row, as the extraction names their cells. */
const BANDS = Object.freeze([1, 2, 3].map((n) => [`label${n}`, `formula${n}`]));

/** A dice formula: terms of a whole number or `NdM`, joined by `+` or `-`. */
const FORMULA = /^(?:\d*d\d+|\d+)(?: ?[+-] ?(?:\d*d\d+|\d+))*$/;

/**
 * One stored formula cell as a Foundry-rollable formula, its figures and signs
 * as printed with the whitespace and the typographic minus normalised, or null
 * for a cell that is not a dice formula.
 *
 * @param {unknown} cell
 * @returns {string|null}
 */
export function startingAgeFormula(cell) {
  if (typeof cell !== "string") return null;
  const text = cell.replaceAll(/[−–—]/g, "-").replaceAll(/\s+/g, " ").trim();
  return FORMULA.test(text) ? text : null;
}

/**
 * Every class label of the stored table with the formula beside it, in the
 * page's reading order (row by row, band by band). A row the extraction found
 * nothing for, and a band that does not read as a label and a formula, give none.
 *
 * @param {Record<string, Record<string, unknown>>|null|undefined} table the stored table, `{row: {label1, formula1, ...}}`
 * @returns {{label: string, formula: string}[]}
 */
export function startingAgeEntries(table) {
  if (!table || typeof table !== "object") return [];
  const out = [];
  for (const row of Object.values(table)) {
    if (!row || typeof row !== "object") continue;
    for (const [labelKey, formulaKey] of BANDS) {
      const label = typeof row[labelKey] === "string" ? row[labelKey].trim() : "";
      const formula = startingAgeFormula(row[formulaKey]);
      if (printKey(label) && formula) out.push({ label, formula });
    }
  }
  return out;
}

/**
 * The writes the stored table asks of a set of class documents, as plain data:
 * no document is read or written here. A class is matched by the `printKey` of
 * its own name; one whose `startingAge` is already filled (typed by hand or
 * written by an earlier import) is held as it is, never rewritten.
 *
 * @param {object} o
 * @param {Record<string, Record<string, unknown>>|null|undefined} o.table the stored table
 * @param {{id: string, name: string, startingAge: string}[]} o.classes the class documents to match
 * @returns {{patches: {id: string, startingAge: string}[], held: number, unmatched: string[], read: number}} the classes to write, the matched classes already holding a formula, the table's labels no class carried, and how many labels the table read
 */
export function planStartingAge({ table, classes }) {
  const entries = startingAgeEntries(table);
  const byKey = new Map();
  for (const c of classes) {
    const key = printKey(c.name);
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), c]);
  }
  const patches = [];
  const unmatched = [];
  let held = 0;
  for (const { label, formula } of entries) {
    const hits = byKey.get(printKey(label)) ?? [];
    if (!hits.length) unmatched.push(label);
    for (const c of hits) {
      if (c.startingAge) held++;
      else if (patches.every((p) => !(p.id === c.id))) patches.push({ id: c.id, startingAge: formula });
    }
  }
  return { patches, held, unmatched, read: entries.length };
}
