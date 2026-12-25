// @ts-check
/**
 * The tables of finding an army and pillaging a domain (RR 453-459), from the
 * staging records of the `campaigns` document. Every size, modifier, band and
 * die is the page's; a figure not read is blank.
 */
import { MODIFIER_IDS, OUTCOMES } from "../../domains/recon-logic.mjs";

/** The document the tables join. */
export const CAMPAIGNS_DOC_ID = "campaigns";

/** @type {Readonly<Record<string, string[]>>} */
const SOURCES = Object.freeze({
  reconModifiers: ["modifierGrid"],
  reconRoll: ["reconGrid"],
  pillage: ["pillageGrid"],
  plunder: ["plunderProse", "ransomProse", "moraleProse"],
});

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [CAMPAIGNS_DOC_ID]: SOURCES });

/** @typedef {Record<string, string | number | null | undefined>} Cells */
/** @typedef {Record<string, unknown>} Raw */

const text = (/** @type {unknown} */ value) => (typeof value === "string" ? value.trim() : "");
const number = (/** @type {unknown} */ value) => {
  if (typeof value === "number") return value;
  const found = /[\d,]+/u.exec(text(value))?.[0].replaceAll(",", "");
  return found ? Number(found) : null;
};
const dice = (/** @type {unknown} */ value) => /\d+d\d+|\d+/u.exec(text(value))?.[0] ?? "";
const rowsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => Object.values(/** @type {Record<string, Cells> | undefined} */ (raw[id]) ?? {});

/**
 * A 2d6 table's bands in the page's order, the first open below and the last open above.
 * @param {Raw} raw
 * @param {string} grid
 * @param {readonly string[]} ids what each band stands for
 */
const bandsOf = (raw, grid, ids) => rowsOf(raw, grid).map((row, i, all) => {
  const [low = null, high = low] = text(row["label"]).match(/\d+/gu) ?? [];
  return { id: ids[i] ?? "", name: text(row["result"]), min: i === 0 ? null : number(low), max: i === all.length - 1 ? null : number(high) };
});

/**
 * The army sizes a modifier's wording spans: the figures it prints, one alone being the least or, on the first row, the most.
 * @param {string} name
 * @param {boolean} first
 */
function spanOf(name, first) {
  const [low = null, high = null] = (name.match(/\d[\d,]*/gu) ?? []).map((n) => Number(n.replaceAll(",", "")));
  return first ? { min: null, max: low } : { min: low, max: high };
}

/**
 * The modifiers in the page's order, each under the heading it is printed below. One that varies has no value.
 * @param {Raw} raw
 */
function modifierRows(raw) {
  let group = "";
  const listed = rowsOf(raw, "modifierGrid").flatMap((row) => {
    const value = text(row["value"]);
    const name = text(row["label"]);
    if (!value) {
      group = name;
      return [];
    }
    const n = number(value);
    return [{ group, name, value: n !== null && value.startsWith("-") ? 0 - n : n, each: value.includes("/") }];
  });
  return listed.map((row, i) => {
    const id = MODIFIER_IDS[i] ?? `other${i}`;
    return { id, ...row, ...(id.startsWith("size") ? spanOf(row.name, i === 0) : { min: null, max: null }) };
  });
}

/**
 * The engine tables from the raw ones, none for a table with no row.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleCampaigns(raw = {}) {
  const found = /** @type {Cells} */ (Object.fromEntries((SOURCES["plunder"] ?? []).flatMap((id) => Object.entries(raw[id] ?? {}))));
  /** @type {Record<string, object[]>} */
  const rows = {
    reconModifiers: modifierRows(raw),
    reconRoll: bandsOf(raw, "reconGrid", OUTCOMES),
    pillage: rowsOf(raw, "pillageGrid").map((row) => ({ families: number(row["label"]), troops: number(row["troops"]), days: dice(row["days"]) })),
  };
  const tables = Object.fromEntries(Object.entries(rows).filter(([, list]) => list.length > 0).map(([id, list]) => [id, { rows: list }]));
  if (Object.keys(found).length === 0) return tables;
  const figures = Object.fromEntries(["suppliesGp", "prisonerPer", "lostPer", "strongholdPer", "ransomGp", "moralePenalty"].map((key) => [key, number(found[key])]));
  const thrown = Object.fromEntries(["goldDice", "goldUrbanDice", "suppliesDice", "prisonerDice", "lostDice"].map((key) => [key, dice(found[key])]));
  return { ...tables, plunder: { ...figures, ...thrown } };
}
