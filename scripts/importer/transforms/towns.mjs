// @ts-check
/**
 * The tables a settlement is constructed from (JJ 213-221), from the staging
 * records of the `towns` document. The order of the market classes and of the
 * classes of character is the page's; every figure is the page's, and one not
 * read is blank.
 */
import { TOWN_CLASSES } from "../../formation/town-logic.mjs";

/** The document the tables join. */
export const TOWNS_DOC_ID = "towns";

/** The raw rosters, the largest market first. */
const ROSTERS = Object.freeze(["rosterIGrid", "rosterIIGrid", "rosterIIIGrid", "rosterIVGrid", "rosterVGrid", "rosterVIGrid"]);
const FAMILIES = Object.freeze(["familiesI", "familiesII", "familiesIII", "familiesIV", "familiesV", "familiesVI"]);
const FIGURES = Object.freeze(["arenaProse", "bankProse", "templeProse", "libraryProse"]);

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [TOWNS_DOC_ID]: { rosters: [...ROSTERS], sizes: ["sizeGrid"], markets: ["upperProse", "lowerProse", "dockGrid", "bankGrid", "guildGrid"], figures: [...FIGURES] },
});

/** @typedef {Record<string, string | number | null | undefined>} Cells */
/** @typedef {Record<string, unknown>} Raw */

const text = (/** @type {unknown} */ value) => (typeof value === "string" ? value.trim() : "");
const cellsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => /** @type {Cells} */ (raw[id] ?? {});
const rowsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => Object.values(/** @type {Record<string, Cells> | undefined} */ (raw[id]) ?? {});

/**
 * The first whole figure of a cell, null for a dash or a cell not read.
 * @param {unknown} value
 * @returns {number | null}
 */
function figure(value) {
  const found = /\d+/u.exec(text(value).replaceAll(",", ""));
  return found ? Number(found[0]) : null;
}

/** How many a roster's cell expects: a count, or a chance of one as a share. */
const expected = (/** @type {unknown} */ value) => (figure(value) ?? 0) / (text(value).endsWith("%") ? 100 : 1);

/** One size of settlement: its least families, how crowded it is, and how far it reaches in each shape. */
function sizeRow(/** @type {Cells} */ row, /** @type {number} */ i) {
  const [name = "", band = ""] = text(row["label"]).split("(", 2);
  return { families: i === 0 ? 0 : figure(band) ?? 0, name: name.trim(), density: figure(row["density"]), circular: text(row["circular"]), linear: text(row["linear"]), rectangular: text(row["rectangular"]) };
}

/**
 * What a settlement of each class is expected to hold. The guilds' table opens with the smallest market.
 * @param {Raw} raw
 */
function marketRows(raw) {
  const families = { ...cellsOf(raw, "upperProse"), ...cellsOf(raw, "lowerProse") };
  const docks = rowsOf(raw, "dockGrid");
  const banks = rowsOf(raw, "bankGrid");
  const guilds = rowsOf(raw, "guildGrid").toReversed();
  if (docks.length + banks.length + guilds.length === 0) return [];
  return FAMILIES.map((key, i) => {
    const [dock = {}, bank = {}, guild = {}] = [docks[i], banks[i], guilds[i]];
    return {
      marketClass: i + 1, families: families[key] ?? null, moorage: figure(dock["stone"]), loan: figure(bank["loan"]), venture: figure(bank["venture"]), deposit: figure(bank["deposit"]),
      members: figure(guild["members"]), boss: figure(guild["boss"]), syndicate: figure(guild["syndicate"]), guild: figure(guild["guild"]), treasury: figure(guild["treasury"]),
    };
  });
}

/**
 * The engine tables from the raw ones, none for a table with no row.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleTowns(raw = {}) {
  /** @type {Record<string, object[]>} */
  const rows = {
    rosters: ROSTERS.flatMap((id, i) => rowsOf(raw, id).map((row, at) => ({ id: `${i + 1}.${at + 1}`, marketClass: i + 1, level: at + 1, ...Object.fromEntries(TOWN_CLASSES.map((key) => [key, expected(row[key])])) }))),
    sizes: rowsOf(raw, "sizeGrid").map(sizeRow),
    markets: marketRows(raw),
  };
  const tables = Object.fromEntries(Object.entries(rows).filter(([, list]) => list.length > 0).map(([id, list]) => [id, { rows: list }]));
  const figures = Object.fromEntries(FIGURES.flatMap((id) => Object.entries(cellsOf(raw, id))));
  return Object.keys(figures).length > 0 ? { ...tables, figures } : tables;
}
