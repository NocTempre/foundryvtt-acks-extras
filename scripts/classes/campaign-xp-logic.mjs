// @ts-check
/**
 * What a month of campaign income teaches (RR pp. 423-425). A month's income is
 * added up, the character's threshold is taken from it once, and the rest is
 * experience; a stronghold built, a hijink done and a breakthrough are taught
 * whole. Every figure is the imported one or a hand's. Foundry-free.
 */
import { roundHalfEven } from "../lib/hp-logic.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { numOrNull } from "../lib/util.mjs";

/** What a month brings in, held to the threshold. `wage` is what a vassal henchman's hire takes off a domain's income; `profit` is a trading venture's whole. */
export const INCOME_KEYS = Object.freeze(/** @type {const} */ (["domain", "wage", "hijinks", "profit", "research", "assisting", "divine", "other"]));

/** What is taught whole: the gold of hijinks done, a breakthrough's points, the gold of a stronghold finished and what administering a domain adds to its part over the threshold. */
export const WHOLE_KEYS = Object.freeze(/** @type {const} */ (["crew", "breakthrough", "construction", "administered"]));

/** What a venture's profit is parted by: the percentage of it this character owns, and how many run it, blank for one who does not. */
export const VENTURE_KEYS = Object.freeze(/** @type {const} */ (["owned", "operators"]));

/** Every figure of a month a hand may set. */
export const MONTH_KEYS = Object.freeze([...INCOME_KEYS, ...VENTURE_KEYS, ...WHOLE_KEYS, "threshold"]);

/** How many months a character's record keeps. */
const MONTHS_KEPT = 24;

/** A percentage's whole. */
const WHOLE = 100;

/** @typedef {Record<string, number>} Figures a month's figures by key; an absent one is nothing */
/** @typedef {{key: string, at: number, gp: number, degree?: number}} Income one thing a character earned, and the world time it was earned; a breakthrough's is the research cost and its `degree` */
/** @typedef {{at: number, paid: number, typed: Figures}} MonthRecord `at` is the month's first second, `paid` the experience it has given, `typed` what a hand set */
/** @typedef {{from: number | null, months: MonthRecord[]}} CampaignRecord `from` is the first month the record answers for */
/** @typedef {{gpPerXp?: number, henchmanGpPerXp?: number, hijinkPercent?: number, ownersPercent?: number, operatorsPercent?: number, assistantPercent?: number}} Rates */
/** @typedef {{income: number, threshold: number | null, over: number, whole: number, xp: number, missing: string[]}} Taught `missing` names the imported figures the month needed and had none of */

/**
 * A record of figures, holding only what is a number.
 * @param {unknown} raw
 * @returns {Figures}
 */
function cleanFigures(raw) {
  /** @type {Figures} */
  const out = {};
  for (const key of MONTH_KEYS) {
    const n = isRecord(raw) ? numOrNull(raw[key]) : null;
    if (n !== null) out[key] = n;
  }
  return out;
}

/**
 * The stored record as this file reads it.
 * @param {unknown} raw
 * @returns {CampaignRecord}
 */
export function cleanRecord(raw) {
  const { from, months } = isRecord(raw) ? raw : {};
  return {
    from: numOrNull(from),
    months: (Array.isArray(months) ? months : []).flatMap((row) => {
      const { at: stored, paid, typed } = /** @type {Record<string, unknown>} */ (isRecord(row) ? row : {});
      const at = numOrNull(stored);
      return at === null ? [] : [{ at, paid: Math.max(0, numOrNull(paid) ?? 0), typed: cleanFigures(typed) }];
    }),
  };
}

/**
 * The record with one month's row in place of the one it held.
 * @param {CampaignRecord} record
 * @param {MonthRecord} month
 * @returns {CampaignRecord}
 */
export function withMonth({ from, months }, month) {
  const rows = [...months.filter((row) => row.at !== month.at), month].toSorted((a, b) => a.at - b.at);
  return { from: Math.min(from ?? month.at, month.at), months: rows.slice(-MONTHS_KEPT) };
}

/**
 * Incomes added up by the month they fall in.
 * @param {Income[]} incomes
 * @param {(time: number) => number | null} startOf the first second of the month holding a time
 * @returns {Map<number, Figures>}
 */
export function byMonth(incomes, startOf) {
  /** @type {Map<number, Figures>} */
  const months = new Map();
  for (const { key, at, gp } of incomes) {
    const start = startOf(at);
    if (start === null || !Number.isFinite(gp)) continue;
    const figures = months.get(start) ?? {};
    figures[key] = (figures[key] ?? 0) + gp;
    months.set(start, figures);
  }
  return months;
}

/**
 * The ended months a press looks at, oldest first: each with an income or a hand's figures,
 * from the first the record answers for. A character with no record starts at the month just ended.
 * @param {Map<number, Figures>} incomes
 * @param {CampaignRecord} record
 * @param {{current: number, last: number}} now the first second of this month and of the one before
 * @returns {number[]}
 */
export function endedMonths(incomes, { from, months }, { current, last }) {
  const starts = new Set([...incomes.keys(), ...months.map((row) => row.at)]);
  return [...starts].filter((at) => at >= (from ?? last) && at < current).toSorted((a, b) => a - b);
}

/**
 * This character's part of a venture's profit.
 * @param {Figures} figures
 * @param {Rates} rates
 * @returns {number | null} null where the parts were not imported
 */
function ventureShare({ profit = 0, owned = 0, operators = 0 }, { ownersPercent, operatorsPercent }) {
  if (profit <= 0 || (owned <= 0 && operators <= 0)) return 0;
  if (ownersPercent === undefined || operatorsPercent === undefined) return null;
  return (profit * ((ownersPercent * owned) / WHOLE + (operators > 0 ? operatorsPercent / operators : 0))) / WHOLE;
}

/**
 * What a month teaches. An assistant's research counts last over the threshold, at the assistant's part.
 * @param {Figures} figures
 * @param {{threshold: number | null, rates: Rates, henchman: boolean}} book
 * @returns {Taught}
 */
export function taughtBy(figures, { threshold: printed, rates, henchman }) {
  /** @type {string[]} */
  const missing = [];
  /** @type {(value: number | null | undefined, what: string) => number} */
  const need = (value, what) => {
    if (typeof value === "number") return value;
    missing.push(what);
    return 0;
  };
  const got = (/** @type {string} */ key) => Math.max(0, figures[key] ?? 0);
  const assisting = got("assisting");
  const income = Math.max(0, got("domain") - got("wage")) + got("hijinks") + need(ventureShare(figures, rates), "venture") + got("research") + got("divine") + got("other") + assisting;
  const threshold = figures["threshold"] ?? printed;
  const over = income > 0 && (threshold !== null || need(threshold, "threshold") !== 0) ? Math.max(0, income - (threshold ?? 0)) : 0;
  const aided = Math.min(assisting, over);
  const assisted = aided > 0 ? (aided * need(rates.assistantPercent, "assistant")) / WHOLE : 0;
  const gpEach = henchman ? rates.henchmanGpPerXp : rates.gpPerXp;
  const built = got("construction") > 0 ? got("construction") / (need(gpEach, "construction") || Infinity) : 0;
  const crew = got("crew") > 0 ? (got("crew") * need(rates.hijinkPercent, "crew")) / WHOLE : 0;
  const administered = over > 0 ? (got("administered") * over) / income : 0;
  const whole = built + crew + got("breakthrough") + administered;
  return { income, threshold, over, whole, xp: roundHalfEven(over - aided + assisted + whole), missing };
}

/**
 * The threshold of a class level: 0th level is held to the first row, a level past the table to its last.
 * @param {unknown} table the imported rows, `{level3: {gp}}`
 * @param {number} level
 * @returns {number | null}
 */
export function thresholdAt(table, level) {
  const rows = isRecord(table) ? table : {};
  const last = Math.max(1, ...Object.keys(rows).map((key) => Number(key.replace("level", "")) || 0));
  const row = rows[`level${Math.min(last, Math.max(1, Math.floor(level) || 0))}`];
  return isRecord(row) && typeof row["gp"] === "number" ? row["gp"] : null;
}

/**
 * The figures a hand moved off what the world came to.
 * @param {Figures} said every figure of the board
 * @param {Figures} worked
 * @returns {Figures}
 */
export const movedFigures = (said, worked) => Object.fromEntries(Object.entries(said).filter(([key, value]) => value !== (worked[key] ?? 0)));
