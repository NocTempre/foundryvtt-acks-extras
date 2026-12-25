// @ts-check
/**
 * The tables of a realm's senate (RR 355-359), from the staging records of the
 * `senate` document. Every size, die, sum, band and modifier is the page's; a
 * figure not read is blank.
 */
import { BALLOTS, VOTE_PARTS } from "../../factions/senate-logic.mjs";

/** The document the tables join. */
export const SENATE_DOC_ID = "senate";

/** @type {Readonly<Record<string, string[]>>} */
const SOURCES = Object.freeze({
  sizes: ["sizeGrid"],
  seats: ["seatGrid"],
  offices: ["officeGrid"],
  objectives: ["objectiveGrid"],
  votes: ["votingGrid"],
  modifiers: ["modifierGrid"],
  figures: ["benefitProse", "buildProse", "foundProse", "voteProse", "bribeProse", "endProse", "againProse"],
});

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [SENATE_DOC_ID]: SOURCES });

/** @typedef {Record<string, string | number | null | undefined>} Cells */
/** @typedef {Record<string, unknown>} Raw */

const text = (/** @type {unknown} */ value) => (typeof value === "string" ? value.trim() : "");
const numbers = (/** @type {unknown} */ value) => (text(value).match(/\d[\d,]*/gu) ?? []).map((n) => Number(n.replaceAll(",", "")));
const rowsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => Object.values(/** @type {Record<string, Cells> | undefined} */ (raw[id]) ?? {});

/**
 * The span a row's label prints, the first row open below and the last open above.
 * @param {Cells} row
 * @param {number} i
 * @param {Cells[]} all
 */
function spanOf(row, i, all) {
  const [low = null, high = low] = numbers(row["label"]);
  return { min: i === 0 && numbers(row["label"]).length === 1 ? null : low, max: i === all.length - 1 ? null : high };
}

/** A printed dice formula as Foundry rolls it: the page's times sign becomes its own. */
const formula = (/** @type {unknown} */ value) => (/\d+d\d+(?:[×x+]\d+)?/u.exec(text(value).replaceAll(/\s/gu, ""))?.[0] ?? "").replace(/[×x]/u, "*");

/** What one modifier is worth, by each step the page prints: one figure, or three. */
const stepsOf = (/** @type {unknown} */ value) => (text(value).match(/[+-]\d+/gu) ?? []).map(Number);

/**
 * The engine tables from the raw ones, none for a table with no row.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleSenate(raw = {}) {
  /** @type {Record<string, object[]>} */
  const rows = {
    sizes: rowsOf(raw, "sizeGrid").map((row, i, all) => ({ ...spanOf(row, i, all), least: numbers(row["least"])[0] ?? null, most: numbers(row["most"])[0] ?? null })),
    seats: rowsOf(raw, "seatGrid").map((row, i, all) => ({ ...spanOf(row, i, all), below: numbers(row["level"])[0] ?? null, leaders: formula(row["leaders"]), votes: formula(row["votes"]) })),
    offices: rowsOf(raw, "officeGrid").map((row) => {
      const [dayGp = null, weekGp = null, monthGp = null, yearGp = null] = numbers(row["bribe"]);
      return { level: numbers(row["label"])[0] ?? null, title: text(row["title"]), worth: text(row["worth"]), land: text(row["land"]), families: text(row["families"]), dayGp, weekGp, monthGp, yearGp };
    }),
    objectives: rowsOf(raw, "objectiveGrid").map((row) => ({ roll: numbers(row["label"])[0] ?? null, name: text(row["name"]) })),
    votes: rowsOf(raw, "votingGrid").map((row, i, all) => ({ id: BALLOTS[i] ?? "", name: text(row["result"]), ...spanOf(row, i, all) })),
    modifiers: rowsOf(raw, "modifierGrid").map((row, i) => {
      const [value = null, second = null, third = null] = stepsOf(row["value"]);
      return { id: VOTE_PARTS[i] ?? `other${i}`, name: text(row["label"]), value, second, third };
    }),
  };
  const tables = Object.fromEntries(Object.entries(rows).filter(([, list]) => list.length > 0).map(([id, list]) => [id, { rows: list }]));
  const figures = Object.fromEntries((SOURCES["figures"] ?? []).flatMap((id) => Object.entries(raw[id] ?? {})));
  return Object.keys(figures).length === 0 ? tables : { ...tables, figures };
}
