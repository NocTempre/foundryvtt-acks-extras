/**
 * The hoard generator's engine: a treasure type's row of cells becomes the
 * cards a pot deals (JJ ch. 4, "Treasure Type" and "Treasure Sub-types"). Pure:
 * no Foundry, no registry. Every table, every cite, every kind name, every
 * unit and every die arrives as an argument, because every one of them is
 * printed and is read from the Judge's own copy (`ip-doctrine.md`). The module
 * knows the procedure: a cell holds clauses, each a chance, a count and a noun
 * the import read out of the page's text (a row's `terms`, by column; the
 * engine reads no cell text); a chance is a percentile throw; a count is
 * rolled, then each unit is thrown on a band list; a lot of coin, or one gem
 * or piece of jewelry, may be swapped for a special treasure, whose number and
 * worth are rolled in their turn.
 *
 * Nothing is guessed. A clause with no count, a cell with no terms, a noun no
 * kind names, a band list that does not tile the die it is rolled on, a die
 * that was not supplied, a roll the die cannot make: each is a typed
 * `{error: {code, ...}}` the caller localizes, and the rest of the hoard is
 * still dealt.
 *
 * ## Contracts
 *
 * - **Roller**: `roll(expr) -> {total, sides}`. `expr` is `NdM`, `NdM+K` or
 *   `dM-K`; `sides` is the faces of the die actually thrown, so a roller that
 *   threw the wrong die is caught here (`rollerFrom` builds one from an rng).
 * - **Kinds**: `[{key, names, pool, column?, label?, tableRef?, values?, die?}]`.
 *   `pool` is `coins|gems|jewelry|magic`; `names` are the nouns the import
 *   prints for the kind (matched whole, case and accent folded, plural forms
 *   listed by the caller); `column` is the treasure-type column the kind
 *   belongs to; a gem or jewelry kind names its band list in `values` and the
 *   dice it is thrown with in `die`; a magic kind's `tableRef` is the noun the
 *   placeholder is rolled by (`magic-deal-logic.mjs`), null for a kind that
 *   prints none.
 * - **Tables**: `{type: {rows, cite}, values: {<key>: band table},
 *   special?: {<kind key>: band table}}`; a band table is `{bands, die, cite,
 *   per?, keep?}` with bands `{min|lo, max|hi, ...}`. `per` is a coin list's
 *   lot size, `keep` the result texts that leave a lot as it was. A special
 *   band's `terms` state its result: `{count, kind}` for more coin, gems or
 *   jewelry, or `{count, noun, worth, coin?, weight6?, per?, perGp?, limp?}`
 *   for goods, the amounts read by `throwAmount`.
 * - **Units**: `{coin}`, the multiplier the coin columns are counted in, a
 *   number or a map by coin key.
 */

import { rollDice } from "../lib/template-logic.mjs";
import { parseDice } from "../lib/dice-parts.mjs";

export { parseDice } from "../lib/dice-parts.mjs";

/** Columns of a type row that are labels or the row's stated terms, not cells to roll. */
const LABEL_KEYS = new Set(["category", "avgValue", "terms"]);

/** Faces of the percentile die a cell's chance is thrown on. */
const PERCENTILE = "1d100";

/**
 * @typedef {{code: string, where?: string, [detail: string]: unknown}} Problem a typed refusal the caller words
 * @typedef {{error: Problem}} Failure
 * @typedef {{total: number, sides: number | null, min: number, max: number, expr: string, error?: undefined}} Thrown
 * @typedef {(expr: string | number) => {total: number | null, sides: number | null} | null} Roller
 * @typedef {{key: string, names?: string[], pool: "coins" | "gems" | "jewelry" | "magic", column?: string | null, label?: string, tableRef?: string | null, typeList?: boolean, values?: string, die?: string}} Kind
 * @typedef {{count: string, kind?: string, noun?: string, worth?: string, coin?: string, weight6?: number, per?: string, perGp?: string, limp?: boolean, or?: {count: string, kind: string}}} SpecialTerms
 * @typedef {{min?: number, max?: number, lo?: number, hi?: number, __missing?: boolean, value?: string | number, valueGp?: number, type?: string, result?: string, text?: string, terms?: SpecialTerms}} Band
 * @typedef {{bands: (Band | null)[], die?: string, cite?: string | null, per?: number, keep?: string[]}} BandTable
 * @typedef {{chance: number | null, count: string | null, noun: string | null, column: string, nounFirst?: boolean, lists?: string[], each?: boolean, errata?: string}} Term
 * @typedef {{chance?: number | null, count?: string | number | null, noun?: string | null, nounFirst?: boolean, lists?: string[], each?: boolean, errata?: string}} StatedTerm
 * @typedef {Record<string, string | number | null | undefined> & {terms?: Record<string, (StatedTerm | null)[]>}} TypeRow
 * @typedef {{type?: {rows?: Partial<Record<string, TypeRow>>, cite?: string | null}, values?: Partial<Record<string, BandTable>>, special?: Partial<Record<string, BandTable>>}} Tables
 * @typedef {{pool: "coins", coin: {key: string, count: number}, label: string, cite: string | null}} CoinCard
 * @typedef {{pool: "gems" | "jewelry", valueGp: number, label: string, cite: string | null, either?: {label: string, count: number, valueGp: number}}} ValuedCard
 * @typedef {{pool: "magic", tableRef: string | null, typeList?: boolean, lists?: string[], label: string, cite: string | null}} MagicCard
 * @typedef {{pool: "special", label: string, cite: string | null, count?: number, worth?: number, per?: number, perGp?: number, coin?: string, weight6?: number, limp?: boolean}} SpecialCard
 * @typedef {CoinCard | ValuedCard | MagicCard | SpecialCard} Card
 * @typedef {{where: string, hit?: boolean, made?: number, [fact: string]: unknown}} AuditRow
 * @typedef {(failure: Failure, where: string) => void} Fail
 */

/** @type {(code: string, rest?: Record<string, unknown>) => Failure} */
const err = (code, rest = {}) => ({ error: { code, ...rest } });

/** A string folded for matching: case, accents, runs of space and edge punctuation. */
export const fold = (s) =>
  String(s ?? "")
    .normalize("NFKD")
    .replaceAll(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replaceAll(/\s+/g, " ")
    .replaceAll(/^[\s.,;:]+|[\s.,;:]+$/g, "");

/**
 * A roller from an rng (`() => [0, 1)`), thrown with the shared dice
 * routine; the production roller is any function of the same contract.
 * @param {() => number} rng
 * @returns {Roller}
 */
export function rollerFrom(rng) {
  return (expr) => {
    const p = parseDice(expr);
    if (!p || p.sides == null) return null;
    return { total: rollDice(expr, rng), sides: p.sides };
  };
}

/**
 * Throw `expr` on the injected roller and hold the result to the die: the
 * faces it reports are the faces asked for, and the total lies in the
 * expression's range. A bare whole number is returned unthrown.
 *
 * @param {Roller} roll
 * @param {string | number} expr
 * @returns {Thrown | Failure}
 */
export function rollChecked(roll, expr) {
  const p = parseDice(expr);
  if (!p) return err("die-unreadable", { expr });
  if (p.sides == null) return { total: p.mod, sides: null, min: p.min, max: p.max, expr: String(expr) };
  const r = roll(expr);
  if (!r || !Number.isInteger(r.total)) return err("roll-failed", { expr });
  if (r.sides !== p.sides) return err("die-mismatch", { expr, expected: p.sides, got: r.sides ?? null });
  if (r.total < p.min || r.total > p.max) return err("roll-out-of-range", { expr, total: r.total, min: p.min, max: p.max });
  return { total: r.total, sides: p.sides, min: p.min, max: p.max, expr: String(expr) };
}

/**
 * A band list's rows as `{min, max, row}`, ascending, held to the die it is
 * rolled on: contiguous (no gap, no overlap, a missing-row placeholder is a
 * gap), covering `range`, and with `exact` set ending where the range ends. A
 * list shared by several dice (each a sub-range of it) is not `exact`.
 *
 * @param {(Band | null)[] | undefined} bands rows with `min|lo` and `max|hi`
 * @param {{min: number, max: number}} range what the die can throw
 * @param {{exact?: boolean}} [opts]
 * @returns {{bands: {min: number, max: number, row: Band}[], error?: undefined} | Failure}
 */
export function checkBands(bands, range, { exact = false } = {}) {
  if (!Array.isArray(bands) || !bands.length) return err("bands-empty");
  const rows = [];
  for (const [i, row] of bands.entries()) {
    const min = row?.min ?? row?.lo;
    const max = row?.max ?? row?.hi;
    if (row?.__missing || !Number.isInteger(min) || !Number.isInteger(max) || min > max) return err("band-bad-edge", { index: i });
    rows.push({ min, max, row });
  }
  rows.sort((a, b) => a.min - b.min);
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].min > rows[i - 1].max + 1) return err("band-gap", { after: rows[i - 1].max });
    if (rows[i].min <= rows[i - 1].max) return err("band-overlap", { at: rows[i].min });
  }
  const first = rows[0].min;
  const last = rows.at(-1).max;
  if (first > range.min || (exact && first < range.min)) return err("band-start", { first, die: range });
  if (last < range.max) return err("band-short", { top: last, die: range });
  if (exact && last > range.max) return err("band-over", { top: last, die: range });
  return { bands: rows };
}

/**
 * Throw `die` and read the band it lands in. The die is the caller's: a table
 * with no die supplied is `die-unknown`, never derived from its top band.
 *
 * @param {BandTable | null | undefined} table
 * @param {string | undefined} die dice expression the list is rolled on
 * @param {Roller} roll
 * @param {{exact?: boolean}} [opts]
 * @returns {{row: Band, roll: Thrown, error?: undefined} | Failure}
 */
export function rollOnBands(table, die, roll, { exact = false } = {}) {
  if (!die) return err("die-unknown");
  const p = parseDice(die);
  if (!p || p.sides == null) return err("die-unreadable", { expr: die });
  const checked = checkBands(table?.bands, p, { exact });
  if (checked.error) return checked;
  const r = rollChecked(roll, die);
  if (r.error) return r;
  const hit = checked.bands.find((b) => r.total >= b.min && r.total <= b.max);
  return hit ? { row: hit.row, roll: r } : err("band-gap", { at: r.total });
}

/** A cell with nothing in it: blank or a bare dash. */
const EMPTY_RE = /^[-–—\s]*$/;

/**
 * The item lists a clause's noun names, where it names several: `{lists, each?}`, else nothing.
 * @type {(one: StatedTerm) => {lists?: string[], each?: boolean}}
 */
const listsOf = (one) => {
  const lists = (Array.isArray(one.lists) ? one.lists : []).filter(Boolean);
  return lists.length > 0 ? { lists, ...(one.each === true ? { each: true } : {}) } : {};
};

/**
 * The clauses of one cell of a treasure-type row, from the row's stated
 * `terms[column]` (`{chance, count, noun, nounFirst?}` each; `chance` null
 * for a clause thrown for no chance, `noun` null where the column names it, a
 * zero `chance` a clause that never fires). A blank cell with no terms is a
 * cell with nothing in it. A clause that does not read is refused alone: its
 * typed error joins `errors` and the other clauses of the cell still read. A
 * clause with no count (the page prints none, and no Judge has given one) is
 * refused as `count-blank`, never read as one. The cell-level `error` is
 * returned where the cell has no stated terms, or where no clause reads.
 *
 * @param {TypeRow | undefined} row a type row: its cell texts and `terms`
 * @param {string} column the cell's column key
 * @returns {{terms: Term[], errors?: Problem[], error?: undefined} | Failure}
 *   each term is `{chance, count, noun, column}`, plus `nounFirst: true` where
 *   the clause printed its noun before its count, and `lists` (with `each`)
 *   where its noun names several item lists; each of `errors` is the
 *   clause's error with its `column` and place in the cell (`clause`)
 */
export function readTerms(row, column) {
  const stored = row?.terms?.[column];
  if (!Array.isArray(stored)) return EMPTY_RE.test(String(row?.[column] ?? "")) ? { terms: [] } : err("terms-missing", { column });
  /** @type {Term[]} */
  const terms = [];
  /** @type {Problem[]} */
  const errors = [];
  stored.forEach((one, clause) => {
    const refuse = (/** @type {string} */ code, rest = {}) => errors.push({ ...err(code, rest).error, column, clause });
    if (!one || typeof one !== "object") return refuse("unreadable");
    const chance = one.chance ?? null;
    if (chance !== null && !(Number.isInteger(chance) && chance >= 0 && chance <= 100)) return refuse("bad-chance");
    if (chance === 0) { terms.push({ chance: 0, count: null, noun: null, column }); return; }
    const count = one.count === undefined || one.count === null ? "" : String(one.count).trim();
    if (!count) return refuse("count-blank");
    const noun = typeof one.noun === "string" && one.noun.trim() ? one.noun.trim() : null;
    terms.push({ chance, count, noun, ...(one.nounFirst === true ? { nounFirst: true } : {}), ...listsOf(one), ...(one.errata ? { errata: one.errata } : {}), column });
  });
  if (!terms.length && errors.length) return { error: errors[0] };
  return { terms, ...(errors.length ? { errors } : {}) };
}

/**
 * Which kind a noun names, matched whole against the names the import
 * printed, never against a word this module knows. A clause with no noun takes
 * the one kind its column holds; a noun whose kind belongs to another column
 * is a disagreement, not a choice.
 *
 * @param {string | null} noun
 * @param {Kind[] | undefined} kinds
 * @param {string | null} [column]
 * @returns {{kind: Kind, error?: undefined} | Failure}
 */
export function resolveNoun(noun, kinds, column = null) {
  const col = column == null ? null : fold(column);
  if (noun == null) {
    const held = (kinds ?? []).filter((k) => col != null && k.column != null && fold(k.column) === col);
    if (held.length === 1) return { kind: held[0] };
    return err(held.length ? "noun-missing" : "unknown-noun", { noun: null, column });
  }
  const hits = (kinds ?? []).filter((k) => (k.names ?? []).some((n) => fold(n) === fold(noun)));
  if (!hits.length) return err("unknown-noun", { noun, column });
  if (hits.length > 1) return err("ambiguous-noun", { noun, kinds: hits.map((k) => k.key) });
  const [kind] = hits;
  if (col != null && kind.column != null && fold(kind.column) !== col) return err("column-mismatch", { noun, column, kindColumn: kind.column });
  return { kind };
}

/**
 * A band's value text (`1,000`) as a number, or null.
 * @param {string | number | null | undefined} v
 * @returns {number | null}
 */
function parseFigure(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = (v ?? "").replaceAll(/\s+/gu, "");
  return /^\d{1,3}(,\d{3})+(\.\d+)?$|^\d+(\.\d+)?$/.test(s) ? Number(s.replaceAll(",", "")) : null;
}

const THROWN_VALUE_RE = /^(\d*d\d+(?:[+-]\d+)?)(?:[×x*](\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?))?$/i;

/**
 * A band's value cell read as `{figure}` (a plain figure) or `{expr, times}` (a
 * dice expression, alone or multiplied by a plain figure, the sign `×`, `x`, `X`
 * or `*` with spaces optional). Null for anything else. The dice and the
 * multiplier come from the cell; none is written here.
 * @param {string | number | null | undefined} v
 * @returns {{figure: number, expr?: undefined, times?: undefined} | {expr: string, times: number, figure?: undefined} | null}
 */
function parseValueCell(v) {
  const figure = parseFigure(v);
  if (figure != null) return { figure };
  if (typeof v !== "string") return null;
  const m = THROWN_VALUE_RE.exec(v.replaceAll(/\s+/g, ""));
  if (!m || !parseDice(m[1])) return null;
  return { expr: m[1], times: m[2] == null ? 1 : Number(m[2].replaceAll(",", "")) };
}

/** @type {(units: number | Record<string, number> | undefined, key: string) => number | undefined} */
const unitOf = (units, key) => (typeof units === "number" ? units : units?.[key]);
/** @type {(kind: Kind) => string} */
const labelOf = (k) => k.label ?? k.names?.[0] ?? k.key;

/**
 * An amount thrown: figures and dice joined by `×` and `+`, a die with its own
 * bonus in brackets where it is multiplied (`(1d6+1) × 10`).
 *
 * @param {string} text
 * @param {Roller} roll
 * @returns {{total: number, error?: undefined} | Failure}
 */
export function throwAmount(text, roll) {
  let total = 0;
  for (const product of text.replaceAll(/\s+/gu, "").split(/\+(?![^()]*\))/u)) {
    let made = 1;
    for (const factor of product.split(/[×x*]/iu)) {
      const bare = factor.replaceAll(/[()]/gu, "");
      const figure = parseFigure(bare);
      const r = figure === null ? rollChecked(roll, bare) : { total: figure };
      if (r.error) return r;
      made *= r.total;
    }
    total += made;
  }
  return { total };
}

/**
 * Deal one treasure type: every cell's chance and count are thrown on the
 * injected roller, each unit of gems and jewelry on its band list, magic as a
 * placeholder per unit, then (when `tables.special` is supplied and `special`
 * is not false) each lot of coin and each gem or piece of jewelry on its
 * special list. Cards are `{pool, coin|valueGp|tableRef, label, cite}`; a magic
 * card also carries `typeList: true` when its kind does, and `lists` where its
 * clause names several item lists: the ones to pick from, or, for a clause that
 * deals its count from each, the one this card is of.
 *
 * @param {object} args
 * @param {string} args.type the row key of `tables.type.rows`
 * @param {Tables | undefined} args.tables see the file header
 * @param {Kind[]} args.kinds see the file header
 * @param {Roller} args.roll
 * @param {{coin?: number | Record<string, number>}} [args.units]
 * @param {boolean} [args.special] false turns special substitution off
 * @returns {{cards: Card[], audit: AuditRow[], errors: Problem[]}} `audit` lists
 *   each throw with its die, range, result and the cite of its table
 */
export function dealHoard({ type, tables, kinds, roll, units = {}, special = true }) {
  /** @type {Card[]} */
  const cards = [];
  /** @type {AuditRow[]} */
  const audit = [];
  /** @type {Problem[]} */
  const errors = [];
  /** @type {Fail} */
  const fail = (e, where) => errors.push({ ...e.error, where });
  const row = tables?.type?.rows?.[type];
  if (!row) return { cards, audit, errors: [{ code: "unknown-type", type }] };
  const typeCite = tables.type.cite ?? null;
  /** @type {{card: Card, kind: Kind}[]} */
  const thrown = []; // cards with the kind each came from, for the special pass

  /** @type {(expr: string | number, where: string, cite: string | null, extra?: Record<string, unknown>) => Thrown | Failure} */
  const throwOn = (expr, where, cite, extra = {}) => {
    const r = rollChecked(roll, expr);
    if (r.error) return r;
    // A count stated as a figure is thrown on no die, and is listed all the same.
    if (r.sides != null || extra.count) audit.push({ where, expr, sides: r.sides, min: r.min, max: r.max, total: r.total, cite, ...extra });
    return r;
  };

  for (const column of Object.keys(row)) {
    if (LABEL_KEYS.has(column)) continue;
    const where = `${type}.${column}`;
    const parsed = readTerms(row, column);
    if (parsed.error) { fail(parsed, where); continue; }
    for (const refused of parsed.errors ?? []) fail({ error: refused }, where);
    for (const term of parsed.terms) {
      if (term.chance === 0) { audit.push({ where, chance: 0, hit: false, cite: typeCite }); continue; }
      const noun = resolveNoun(term.noun, kinds, column);
      if (noun.error) { fail(noun, where); continue; }
      const kind = noun.kind;
      const said = term.noun ? { noun: term.noun } : {};
      if (term.chance != null) {
        const c = throwOn(PERCENTILE, where, typeCite, { chance: term.chance, ...said });
        if (c.error) { fail(c, where); continue; }
        const hit = c.total <= term.chance;
        audit.at(-1).hit = hit;
        if (!hit) continue;
      }
      if (term.each && kind.pool === "magic") {
        // One chance for the clause, then a count of its own for each list.
        for (const list of term.lists) {
          const own = throwOn(term.count, where, typeCite, { count: true, list, ...said });
          if (own.error) {
            fail(own, where);
            break;
          }
          for (let i = 0; i < own.total; i++) cards.push({ pool: "magic", tableRef: kind.tableRef ?? null, lists: [list], label: labelOf(kind), cite: typeCite });
        }
        continue;
      }
      const n = throwOn(term.count, where, typeCite, { count: true, ...said, ...(term.errata ? { errata: term.errata } : {}) });
      if (n.error) { fail(n, where); continue; }
      const count = n.total;

      if (kind.pool === "coins") {
        const unit = unitOf(units.coin, kind.key);
        if (!Number.isFinite(unit) || unit <= 0) { fail(err("unit-missing", { key: kind.key }), where); continue; }
        audit.at(-1).made = count * unit;
        const card = { pool: "coins", coin: { key: kind.key, count: count * unit }, label: labelOf(kind), cite: typeCite };
        cards.push(card);
        thrown.push({ card, kind });
      } else if (kind.pool === "gems" || kind.pool === "jewelry") {
        const values = tables.values?.[kind.values];
        if (!values) { fail(err("table-missing", { table: kind.values ?? null }), where); continue; }
        for (const card of dealValued({ kind, count, values, where, roll, audit, fail })) {
          cards.push(card);
          thrown.push({ card, kind });
        }
      } else if (kind.pool === "magic") {
        for (let i = 0; i < count; i++) cards.push({ pool: "magic", tableRef: kind.tableRef ?? null, ...(kind.typeList ? { typeList: true } : {}), ...(term.lists ? { lists: term.lists } : {}), label: labelOf(kind), cite: typeCite });
      } else fail(err("unknown-pool", { pool: kind.pool ?? null }), where);
    }
  }

  if (special && tables.special) dealSpecial({ cards, thrown, tables, kinds, roll, audit, fail });
  return { cards, audit, errors };
}

/**
 * That many gems or pieces of jewelry of one kind, each thrown on the kind's value list.
 * @param {object} args
 * @param {Kind} args.kind
 * @param {number} args.count
 * @param {BandTable} args.values
 * @param {string} args.where
 * @param {Roller} args.roll
 * @param {AuditRow[]} args.audit
 * @param {Fail} args.fail
 * @param {Record<string, unknown>} [args.extra] facts each audit row carries
 * @returns {ValuedCard[]} their cards
 */
function dealValued({ kind, count, values, where, roll, audit, fail, extra = {} }) {
  /** @type {ValuedCard[]} */
  const cards = [];
  for (let i = 0; i < count; i++) {
    const hit = rollOnBands(values, kind.die, roll);
    if (hit.error) {
      fail(hit, where);
      break;
    }
    const cell = parseValueCell(hit.row.value ?? hit.row.valueGp);
    if (!cell) {
      fail(err("bad-value", { value: hit.row.value ?? null }), where);
      continue;
    }
    const thrownValue = cell.expr ? rollChecked(roll, cell.expr) : null;
    if (thrownValue?.error) {
      fail(thrownValue, where);
      continue;
    }
    const valueGp = thrownValue ? thrownValue.total * cell.times : cell.figure;
    const cite = values.cite ?? null;
    audit.push({ where, expr: kind.die, sides: hit.roll.sides, min: hit.roll.min, max: hit.roll.max, total: hit.roll.total, cite, valueGp, ...extra });
    if (thrownValue) audit.push({ where, expr: thrownValue.expr, sides: thrownValue.sides, min: thrownValue.min, max: thrownValue.max, total: thrownValue.total, cite, valueGp, value: true, ...extra });
    cards.push({ pool: kind.pool === "gems" ? "gems" : "jewelry", valueGp, label: hit.row.type ?? labelOf(kind), cite });
  }
  return cards;
}

/**
 * What one special result's terms deal: its number and worth thrown once for
 * the lot, then the goods, coin, gems or jewelry it names.
 * @param {object} args
 * @param {SpecialTerms} args.terms
 * @param {string} args.text the result as printed
 * @param {string | null} args.cite
 * @param {string} args.where
 * @param {Tables} args.tables
 * @param {Kind[]} args.kinds
 * @param {Roller} args.roll
 * @param {AuditRow[]} args.audit
 * @param {Fail} args.fail
 * @param {boolean} [args.offered] whether the result is only offered beside the lot, which stays
 * @returns {Card[] | null} null where the terms do not read
 */
function dealTerms({ terms, text, cite, where, tables, kinds, roll, audit, fail, offered = false }) {
  /** @type {{count: number, worth?: number, per?: number, perGp?: number}} */
  const amounts = { count: 0 };
  for (const part of /** @type {const} */ (["count", "worth", "per", "perGp"])) {
    const stated = terms[part];
    if (!stated && part !== "count") continue;
    const amount = throwAmount(stated ?? "", roll);
    if (amount.error) {
      fail(amount, where);
      return null;
    }
    amounts[part] = amount.total;
  }
  const { count, worth } = amounts;
  const { noun = "", kind: key, coin = "gp", weight6 = 0, limp = false } = terms;
  audit.push({ where, special: true, cite, goods: { result: text, count, countText: terms.count, ...(terms.worth ? { worth, worthText: terms.worth, coin } : {}), ...(offered ? { offered } : {}) } });
  if (!key) return [{ pool: "special", label: noun, ...amounts, coin, weight6, limp, cite }];
  const kind = kinds.find((k) => k.key === key && k.pool !== "magic");
  if (!kind) {
    fail(err("unknown-noun", { noun: key }), where);
    return null;
  }
  if (kind.pool === "coins") return [{ pool: "coins", coin: { key, count }, label: labelOf(kind), cite }];
  const values = tables.values?.[kind.values ?? ""];
  if (!values) {
    fail(err("table-missing", { table: kind.values ?? null }), where);
    return null;
  }
  return dealValued({ kind, count, values, where, roll, audit, fail, extra: { special: true } });
}

/**
 * Swap lots for special treasures in place: each lot of a coin card (its
 * list's `per` coins; a remainder short of a lot is not one), and each gem or
 * piece of jewelry, throws on its kind's special list. A result in the list's
 * `keep` leaves the lot as it was; where it prints other gems or jewelry to take
 * instead (`terms.or`), they are thrown too and the card offers them as `either`.
 * Any other takes the lot's place: coin joins
 * its coin card, gems and jewelry are valued on their own list and not swapped
 * again, and goods are one `special` card with the number and the worth of each
 * thrown once for the lot. A result with no `terms` is a card of its text, and
 * one whose terms do not read leaves the lot and is an error.
 * @param {object} args
 * @param {Card[]} args.cards changed in place
 * @param {{card: Card, kind: Kind}[]} args.thrown the cards to throw for, each with its kind
 * @param {Tables} args.tables
 * @param {Kind[]} args.kinds
 * @param {Roller} args.roll
 * @param {AuditRow[]} args.audit
 * @param {Fail} args.fail
 */
function dealSpecial({ cards, thrown, tables, kinds, roll, audit, fail }) {
  /** @type {(lot: ValuedCard, terms: SpecialTerms, said: {text: string, cite: string | null, where: string}) => void} */
  const offer = (lot, terms, said) => {
    const others = (dealTerms({ terms, ...said, tables, kinds, roll, audit, fail, offered: true }) ?? []).filter((one) => "valueGp" in one);
    const kind = kinds.find((k) => k.key === terms.kind);
    if (kind && others.length > 0) lot.either = { label: labelOf(kind), count: others.length, valueGp: others.reduce((sum, one) => sum + one.valueGp, 0) };
  };
  /** @type {(list: BandTable, where: string, lot: {card: Card, kind: Kind}, replace: () => void) => void} */
  const swap = (list, where, { card: lot, kind }, replace) => {
    const hit = rollOnBands(list, list.die, roll, { exact: true });
    if (hit.error) {
      fail(hit, where);
      return;
    }
    const cite = list.cite ?? null;
    audit.push({ where, expr: list.die, sides: hit.roll.sides, min: hit.roll.min, max: hit.roll.max, total: hit.roll.total, cite, special: true, name: labelOf(kind) });
    const { result, text = "", terms } = hit.row;
    const said = result ?? text;
    if (!said) return;
    if ((list.keep ?? []).some((k) => fold(k) === fold(said))) {
      if (terms?.or && "valueGp" in lot) offer(lot, terms.or, { text: said, cite, where });
      return;
    }
    const made = terms ? dealTerms({ terms, text: said, cite, where, tables, kinds, roll, audit, fail }) : [/** @type {Card} */ ({ pool: "special", label: said, cite })];
    if (!made) return;
    replace();
    for (const card of made) {
      const have = card.pool === "coins" ? cards.find((c) => c.pool === "coins" && c.coin.key === card.coin.key) : undefined;
      if (card.pool === "coins" && have?.pool === "coins") have.coin.count += card.coin.count;
      else cards.push(card);
    }
  };

  for (const one of thrown) {
    const { card, kind } = one;
    const list = tables.special?.[kind.key];
    const where = `special.${kind.key}`;
    if (!list) {
      fail(err("table-missing", { table: kind.key }), where);
      continue;
    }
    if (card.pool === "coins") {
      const { per = 0 } = list;
      if (!per || per <= 0) {
        fail(err("lot-unit-missing", { key: kind.key }), where);
        continue;
      }
      const lots = Math.floor(card.coin.count / per);
      for (let i = 0; i < lots; i++) {
        swap(list, where, one, () => {
          card.coin.count -= per;
        });
      }
    } else {
      swap(list, where, one, () => {
        cards.splice(cards.indexOf(card), 1);
      });
    }
  }
  cards.splice(0, cards.length, ...cards.filter((card) => card.pool !== "coins" || card.coin.count > 0));
}
