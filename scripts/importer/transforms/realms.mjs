// @ts-check
/**
 * The tables a realm is planned from (JJ 197-209), from the staging records of
 * the `realms` document. The order of the kinds, largest first, is the
 * procedure; every figure is the page's, and one not read is blank.
 */
import { REALM_KINDS } from "../../domains/realm-plan-logic.mjs";

/** The document the tables join. */
export const REALMS_DOC_ID = "realms";

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [REALMS_DOC_ID]: { kinds: ["kindGrid", "divisionGrid", "revenueGrid"], settlements: ["settlementGrid"], densities: ["densityGrid"], figures: ["landProse", "frontierProse"] },
});

/** @typedef {Record<string, string | number | {min?: number | null} | null | undefined>} Cells */
/** @typedef {Record<string, unknown>} Raw */

const text = (/** @type {unknown} */ value) => (typeof value === "string" ? value.trim() : "");
const rowsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => Object.values(/** @type {Record<string, Cells> | undefined} */ (raw[id]) ?? {});

/**
 * Every whole figure of a cell in its order.
 * @param {unknown} value
 * @returns {number[]}
 */
const numbers = (value) => (text(value).replaceAll(",", "").match(/\d+/gu) ?? []).map(Number);

/**
 * The least and the most the page gives for one column, the same figure where it gives one.
 * @param {string} name the columns' own: `lowIncome`, `highIncome`
 * @param {Cells} row
 */
function range(name, row) {
  const [low, high] = [`low${name}`, `high${name}`].map((key) => {
    const { [key]: end } = row;
    return end !== null && typeof end === "object" ? end.min ?? null : null;
  });
  return { [`low${name}`]: low ?? null, [`high${name}`]: high ?? low ?? null };
}

/**
 * One kind of realm: its ruler, its size, its ruler's own domain, and how many of the next kind it divides into.
 * @param {string} kind
 * @param {number} i
 * @param {{sizes: Cells[], divisions: Cells[], revenues: Cells[]}} pages
 */
function kindRow(kind, i, { sizes, divisions, revenues }) {
  const { [i]: size = {} } = sizes;
  const { [i]: division = {} } = divisions;
  const { [i]: revenue = {} } = revenues;
  const [least = null, most = least] = numbers(division[REALM_KINDS[i + 1] ?? ""]);
  return {
    kind,
    level: text(size["level"]),
    ...range("Families", size),
    ...range("Hexes", size),
    own: numbers(revenue["own"])[0] ?? null,
    strongholdGp: numbers(revenue["stronghold"])[0] ?? null,
    ...range("Income", revenue),
    ...range("Urban", revenue),
    lowVassals: least,
    highVassals: most,
  };
}

/** The largest settlement of a realm, by the families the realm opens at; the first row is everything under the next. */
function settlementRow(/** @type {Cells} */ row, /** @type {number} */ i) {
  const [name = "", size = ""] = text(row["largest"]).split("(", 2);
  const [first = 0, high = first] = numbers(size);
  return { families: i === 0 ? 0 : (numbers(row["label"])[0] ?? null), name: name.trim(), low: i === 0 ? 0 : first, high, marketClass: row["market"] ?? null };
}

/**
 * The engine tables from the raw ones, none for a table with no row.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleRealms(raw = {}) {
  const sizes = rowsOf(raw, "kindGrid");
  const pages = { sizes, divisions: rowsOf(raw, "divisionGrid"), revenues: rowsOf(raw, "revenueGrid") };
  /** @type {Record<string, object[]>} */
  const rows = {
    kinds: sizes.length > 0 ? REALM_KINDS.map((kind, i) => kindRow(kind, i, pages)) : [],
    settlements: rowsOf(raw, "settlementGrid").map(settlementRow),
    densities: rowsOf(raw, "densityGrid").map((row) => ({ name: text(row["label"]), hex: numbers(row["hex"])[0] ?? null })),
  };
  const tables = Object.fromEntries(Object.entries(rows).filter(([, list]) => list.length > 0).map(([id, list]) => [id, { rows: list }]));
  const figures = Object.fromEntries(["landProse", "frontierProse"].flatMap((id) => Object.entries(/** @type {Cells} */ (raw[id] ?? {}))).filter(([, value]) => typeof value === "number"));
  return Object.keys(figures).length > 0 ? { ...tables, figures } : tables;
}
