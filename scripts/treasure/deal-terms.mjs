// @ts-check
/**
 * What a Judge changes about one deal before it is thrown, on plain data: the
 * chance and the count of a clause of a treasure type's row. An edit names its
 * clause by column and place and holds only the figures that differ from the
 * imported row.
 */
import { parseDice } from "./hoard-logic.mjs";

/** @typedef {{chance?: number | null, count?: string | null, noun?: string | null, errata?: string}} Clause One clause as the imported row states it; a null chance is always there. */
/** @typedef {Record<string, Clause[] | undefined>} Terms A row's clauses by column. */
/** @typedef {{column: string, clause: number, chance?: number | null, count?: string, hand?: true}} DealEdit `hand` marks a figure changed for this deal alone. */
/** @typedef {{chance: number | null, count: string}} Figures */
/** @typedef {{column: string, clause: number, noun: string | null, stated: Figures, opened: Figures, errata?: string}} BoardRow `stated` as imported, `opened` with the saved changes. */
/** @typedef {{column: string, noun: string | null, from: Figures, to: Figures, hand: boolean}} Change */

const PERCENT = 100;

/**
 * @param {Clause} clause
 * @returns {Figures}
 */
const figuresOf = (clause) => ({ chance: clause.chance ?? null, count: clause.count ?? "" });

/**
 * A clause's figures once an edit is laid over them.
 * @param {Figures} figures
 * @param {DealEdit | undefined} edit
 * @returns {Figures}
 */
const edited = (figures, edit) => ({ chance: edit?.chance === undefined ? figures.chance : edit.chance, count: edit?.count ?? figures.count });

/**
 * @param {DealEdit[]} edits
 * @param {string} column
 * @param {number} clause
 */
const editAt = (edits, column, clause) => edits.find((edit) => edit.column === column && edit.clause === clause);

/**
 * One board row for each clause of a treasure type.
 * @param {Terms | null | undefined} terms
 * @param {DealEdit[]} [saved]
 * @returns {BoardRow[]}
 */
export function boardRows(terms, saved = []) {
  return Object.entries(terms ?? {}).flatMap(([column, clauses]) => (clauses ?? []).map((term, clause) => {
    const stated = figuresOf(term);
    const opened = edited(stated, editAt(saved, column, clause));
    return { column, clause, noun: term.noun ?? null, stated, opened, ...(term.errata && opened.count === stated.count ? { errata: term.errata } : {}) };
  }));
}

/** @type {(value: unknown) => string} What a field holds, as text. */
const fieldText = (value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");

/**
 * The chance a field holds: blank is no throw at all, anything but a percentage is no answer.
 * @param {unknown} value
 * @returns {number | null | undefined}
 */
function chanceSaid(value) {
  const text = fieldText(value);
  if (text === "") return null;
  const n = Number(text);
  return Number.isInteger(n) && n >= 0 && n <= PERCENT ? n : undefined;
}

/**
 * The edits a board's fields answer, against the imported row. A field that does not read leaves the figure it opened on.
 * @param {BoardRow[]} rows
 * @param {(name: "chance" | "count", index: number) => unknown} valueOf
 * @returns {DealEdit[]}
 */
export function saidEdits(rows, valueOf) {
  /** @type {DealEdit[]} */
  const out = [];
  for (const [i, { column, clause, stated, opened }] of rows.entries()) {
    const said = chanceSaid(valueOf("chance", i));
    const chance = said === undefined ? opened.chance : said;
    const typed = fieldText(valueOf("count", i));
    const count = parseDice(typed) ? typed : opened.count;
    if (chance === stated.chance && count === stated.count) continue;
    out.push({
      column, clause,
      ...(chance === stated.chance ? {} : { chance }),
      ...(count === stated.count ? {} : { count }),
      ...(chance === opened.chance && count === opened.count ? {} : { hand: true }),
    });
  }
  return out;
}

/**
 * The clauses of the columns the edits touch, changed, and what each edit changed.
 * @param {Terms | null | undefined} terms
 * @param {DealEdit[]} edits
 * @returns {{terms: Terms, changes: Change[]}} an edit that names no clause of the row changes nothing
 */
export function withEdits(terms, edits) {
  /** @type {Terms} */
  const out = {};
  /** @type {Change[]} */
  const changes = [];
  for (const edit of edits) {
    const list = out[edit.column] ?? terms?.[edit.column]?.map((term) => ({ ...term }));
    const term = list?.[edit.clause];
    if (!list || !term) continue;
    const from = figuresOf(term);
    const to = edited(from, edit);
    const { errata, ...plain } = term;
    list[edit.clause] = { ...plain, chance: to.chance, count: to.count || null, ...(errata && to.count === from.count ? { errata } : {}) };
    out[edit.column] = list;
    changes.push({ column: edit.column, noun: term.noun ?? null, from, to, hand: edit.hand === true });
  }
  return { terms: out, changes };
}

/**
 * What a deal list's monsters are worth in experience, as their sheets state it.
 * @param {{actorId: string | null, count: number}[]} monsters
 * @param {(actorId: string) => number | null | undefined} xpOf
 * @returns {number}
 */
export const listXp = (monsters, xpOf) => monsters.reduce((sum, row) => sum + (row.actorId ? (xpOf(row.actorId) ?? 0) * row.count : 0), 0);
