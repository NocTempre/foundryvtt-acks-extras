// @ts-check
/**
 * The record of a deal as the Judges' card reads it: for each hoard, every
 * chance thrown against its figure, what each count came to, the worth of each
 * gem and piece of jewelry, the special lists, and the lists each magic item was
 * found on. Built from the deal's audit rows (`hoard-logic.mjs` `dealHoard`,
 * `magic-deal-logic.mjs` `rollMagicTruths`); nothing is thrown here.
 */

import { COIN_NAME_KEY } from "./constants.mjs";
import { columnKey } from "./hoard-map.mjs";

/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {import("../lib/roll-card.mjs").RollCardSection} RollCardSection */
/** @typedef {import("./deal-terms.mjs").Change} Change */
/**
 * @typedef {object} AuditRow
 * @property {string} where `<letter>.<column>`, or `special.<column>` for a special list
 * @property {string | null} [expr]
 * @property {number} [total]
 * @property {number} [chance]
 * @property {boolean} [hit]
 * @property {boolean} [count]
 * @property {string} [errata] the erratum the count follows
 * @property {string} [noun]
 * @property {number} [made] the coins a count came to
 * @property {number} [valueGp]
 * @property {boolean} [value] the throw of a worth its list states as dice
 * @property {boolean} [special]
 * @property {string} [name] the imported name of the kind a special list was thrown for
 * @property {{result: string, count: number, countText: string, worth?: number, worthText?: string, coin?: string, offered?: boolean}} [goods] what a throw on a special list came to
 * @property {boolean} [magic]
 * @property {boolean} [pick]
 * @property {boolean} [inner]
 * @property {string | null} [start]
 * @property {string | null} [list]
 * @property {string | null} [caption]
 * @property {string} [item]
 * @property {import("../magic-items/contents-logic.mjs").Contents} [contents] what a rolled scroll or map holds
 */
/** @typedef {{letter: string, cite?: string | null, audit?: AuditRow[], changes?: Change[]}} Dealt */
/** @typedef {{loc: (key: string, data?: Record<string, unknown>) => string, number: (n: number) => string, contentRows?: (contents: import("../magic-items/contents-logic.mjs").Contents) => RollCardRow[]}} Words */

const NO_THROW = "—";

/**
 * A column's word.
 * @param {string} column
 * @param {Words} words
 * @returns {string}
 */
const columnName = (column, { loc }) => loc(columnKey(column));

/**
 * A clause's name: its column, and its own words where the column holds several kinds.
 * @param {string} column
 * @param {string | null | undefined} noun
 * @param {Words} words
 */
const clauseName = (column, noun, words) => (noun ? words.loc("record.clause", { column: columnName(column, words), noun }) : columnName(column, words));

/** @param {Pick<AuditRow, "where">} row */
const columnOf = (row) => row.where.slice(row.where.indexOf(".") + 1);

/** @type {(row: Pick<AuditRow, "where" | "name">, words: Words) => string} The name a special list is headed by: a coin's word, else the kind's imported name. */
const listName = (row, words) => (row.name && !Object.hasOwn(COIN_NAME_KEY, columnOf(row)) ? row.name : columnName(columnOf(row), words));

/**
 * The rows of a hoard's own columns. A chance of nothing is not listed.
 * @param {AuditRow[]} audit
 * @param {Words} words
 * @returns {RollCardRow[]}
 */
function columnRows(audit, words) {
  const { loc, number } = words;
  /** @type {{first: AuditRow, counts: AuditRow[], worths: number[]}[]} */
  const clauses = [];
  for (const row of audit) {
    if (row.magic || row.special || row.value || row.chance === 0) continue;
    const open = clauses.at(-1);
    if (row.chance !== undefined) clauses.push({ first: row, counts: [], worths: [] });
    else if (row.valueGp !== undefined) open?.worths.push(row.valueGp);
    else if (open?.first.where === row.where && open.first.noun === row.noun && open.first.hit && (open.counts.length === 0 || row.list)) open.counts.push(row);
    else clauses.push({ first: row, counts: [row], worths: [] });
  }
  return clauses.map(({ first, counts, worths }) => {
    const thrown = first.chance ?? null;
    const made = counts.reduce((sum, row) => sum + (row.made ?? row.total ?? 0), 0);
    const detail = [
      counts.some((row) => String(row.total) !== row.expr) ? loc("record.count", { dice: counts[0]?.expr, totals: counts.map((row) => row.total).join(", ") }) : "",
      worths.length > 0 ? loc("record.worths", { worths: worths.map(number).join(", ") }) : "",
    ].filter(Boolean).join(". ");
    return {
      name: clauseName(columnOf(first), first.noun, words),
      total: thrown === null ? NO_THROW : first.total ?? NO_THROW,
      ...(thrown === null ? { targetText: loc("record.always") } : { target: thrown, targetSuffix: "-" }),
      ...(detail ? { detail } : {}),
      ...(counts[0]?.errata ? { errata: { id: counts[0].errata, says: loc("record.errata") } } : {}),
      outcome: made > 0 ? number(made) : loc("record.nothing"),
      emphasis: made > 0 ? "success" : "muted",
    };
  });
}

/**
 * What the gems or jewelry a special result gave are worth: the valued rows that follow it.
 * @param {AuditRow[]} rows
 * @param {number} at the result's own place
 * @returns {number[]}
 */
function worthsAfter(rows, at) {
  /** @type {number[]} */
  const worths = [];
  for (const row of rows.slice(at + 1)) {
    if (row.valueGp === undefined) break;
    if (!row.value) worths.push(row.valueGp);
  }
  return worths;
}

/** @typedef {{goods: NonNullable<AuditRow["goods"]>, counts: number[], each: number[], worths: number[]}} Lots The lots of one list that came to the same result. */

/**
 * One special result: the page's words, how many came of all its lots, and the dice behind the number and the worth.
 * @param {Lots} lots
 * @param {Words} words
 * @returns {RollCardRow}
 */
function goodsRow({ goods: { result, countText, worthText, coin, offered }, counts, each, worths }, { loc, number }) {
  const said = (/** @type {number[]} */ list) => list.map(number).join(", ");
  const thrown = (/** @type {string | undefined} */ text, /** @type {number[]} */ list) => list.some((n) => number(n) !== text);
  const detail = [
    thrown(countText, counts) ? loc("record.count", { dice: countText, totals: said(counts) }) : "",
    thrown(worthText, each) ? loc("record.each", { dice: worthText, total: said(each), coin }) : "",
    worths.length > 0 ? loc("record.worths", { worths: said(worths) }) : "",
    offered ? loc("record.offered") : "",
  ].filter(Boolean).join(". ");
  return { name: result, total: number(counts.reduce((sum, n) => sum + n, 0)), ...(detail ? { detail } : {}) };
}

/**
 * A table for each special list thrown on: its lots, then one row for each result they came to.
 * @param {AuditRow[]} audit
 * @param {Words} words
 * @returns {RollCardSection[]}
 */
function specialSections(audit, words) {
  /** @type {Map<string, AuditRow[]>} */
  const lists = new Map();
  for (const row of audit) if (row.special) lists.set(row.where, [...(lists.get(row.where) ?? []), row]);
  return [...lists].map(([where, rows]) => {
    const [head = { where }] = rows;
    const thrown = rows.filter((row) => !row.goods && row.valueGp === undefined);
    /** @type {Map<string, Lots>} */
    const results = new Map();
    for (const [at, { goods }] of rows.entries()) {
      if (!goods) continue;
      const lots = results.get(goods.result) ?? { goods, counts: [], each: [], worths: [] };
      results.set(goods.result, lots);
      lots.counts.push(goods.count);
      if (goods.worth !== undefined) lots.each.push(goods.worth);
      lots.worths.push(...worthsAfter(rows, at));
    }
    return {
      title: words.loc("record.special", { column: listName(head, words) }),
      rows: [
        { name: words.loc("record.lots"), total: thrown.length, detail: words.loc("record.count", { dice: thrown[0]?.expr, totals: thrown.map((row) => row.total).join(", ") }) },
        ...[...results.values()].map((lots) => goodsRow(lots, words)),
      ],
    };
  });
}

/**
 * One row for each magic item rolled, with every list on the way to it.
 * @param {AuditRow[]} audit
 * @param {Words} words
 * @returns {RollCardRow[]}
 */
function magicRows(audit, { loc, contentRows }) {
  /** @type {AuditRow[][]} */
  const walks = [];
  for (const row of audit) {
    if (!row.magic) continue;
    const last = walks.at(-1)?.at(-1);
    const begins = row.pick === true || !last || (!last.pick && !row.inner && row.list === row.start);
    if (begins) walks.push([row]);
    else walks.at(-1)?.push(row);
  }
  return walks.flatMap((steps) => {
    const last = steps.at(-1);
    const row = {
      name: last?.item ?? loc("record.unnamed"),
      total: last?.total ?? NO_THROW,
      detail: steps.map((step) => loc("record.step", { list: step.caption ?? step.list, dice: step.expr, total: step.total })).join(", "),
    };
    return [row, ...(last?.contents && contentRows ? contentRows(last.contents) : [])];
  });
}

/**
 * What was changed about a hoard's figures before it was dealt, a saved change apart from one made by hand.
 * @param {Change[]} changes
 * @param {Words} words
 * @returns {{kept: string[], hand: string[]}}
 */
function changeWords(changes, words) {
  const { loc } = words;
  /** @type {{kept: string[], hand: string[]}} */
  const said = { kept: [], hand: [] };
  const chance = (/** @type {number | null} */ n) => (n === null ? loc("record.always") : loc("record.percent", { n }));
  for (const { column, noun, from, to, hand } of changes) {
    const name = clauseName(column, noun, words);
    const list = said[hand ? "hand" : "kept"];
    if (from.chance !== to.chance) list.push(loc("record.changedChance", { name, from: chance(from.chance), to: chance(to.chance) }));
    if (from.count !== to.count) list.push(loc("record.changedCount", { name, from: from.count || NO_THROW, to: to.count }));
  }
  return said;
}

/**
 * The card's sections and small print for the hoards of one deal.
 * @param {Dealt[]} dealt
 * @param {Words & {changeLines: (said: {kept: string[], hand: string[]}) => string[]}} words
 * @returns {{sections: RollCardSection[], lines: string[]}}
 */
export function dealRecord(dealt, words) {
  const { loc } = words;
  /** @type {RollCardSection[]} */
  const sections = [];
  /** @type {string[]} */
  const lines = [];
  for (const { letter, cite, audit = [], changes = [] } of dealt) {
    const type = loc("search.letter", { letter });
    const rows = columnRows(audit, words);
    if (rows.length > 0) sections.push({ title: type, ...(cite ? { titleTooltip: cite } : {}), rows });
    sections.push(...specialSections(audit, words));
    const found = magicRows(audit, words);
    if (found.length > 0) sections.push({ title: loc("record.magic", { type }), rows: found });
    lines.push(...words.changeLines(changeWords(changes, words)).map((line) => loc("record.changed", { type, line })));
  }
  return { sections, lines };
}
