// @ts-check
/**
 * The tables of the monsters that enter a domain (JJ 101-111), from the staging
 * records of the `incursions` document. Which way a domain may stand open and
 * what a reaction leads to are the procedure; every chance, die, band and rating
 * is the page's. A figure not read is blank.
 */
import { ATTITUDES, BORDERS } from "../../domains/incursion-logic.mjs";
import { slug } from "../../lib/vocab.mjs";

/** The document the tables join. */
export const INCURSIONS_DOC_ID = "incursions";

const RATINGS = Object.freeze(["ratings1", "ratings2", "ratings3", "ratings4", "ratings5", "ratings6"]);

/** The staging records whose sentences give the lone figures. */
const SOURCES_OF_FIGURES = ["worseProse", "stayProse", "followsProse"];

/** @type {Readonly<Record<string, string[]>>} */
const SOURCES = Object.freeze({
  daily: ["dailyGrid"],
  periods: ["periodGrid"],
  borders: ["bordersGrid"],
  reaction: ["reactionGrid"],
  adjustments: ["adjustmentGrid"],
  ratings: [...RATINGS],
  figures: SOURCES_OF_FIGURES,
});

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [INCURSIONS_DOC_ID]: SOURCES });

/** @typedef {Record<string, string | number | null | undefined>} Cells */
/** @typedef {Record<string, unknown>} Raw */

const COLUMNS = Object.freeze(["civilized", "borderlands", "outlands", "unsettled"]);
const text = (/** @type {unknown} */ value) => (typeof value === "string" ? value.trim() : "");
const number = (/** @type {unknown} */ value) => {
  const found = /\d+(?:\.\d+)?/u.exec(text(value).replaceAll(",", ""))?.[0];
  return found ? Number(found) : null;
};
const signed = (/** @type {unknown} */ value) => (text(value).startsWith("-") ? -1 : 1) * (number(value) ?? 0);
const rowsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => Object.values(/** @type {Record<string, Cells> | undefined} */ (raw[id]) ?? {});
/** A die as Foundry throws it: the page's times sign becomes its star. */
const dice = (/** @type {unknown} */ value) => text(value).replaceAll(/\s+/gu, "").replace("×", "*");
/**
 * A table by territory size, a row by the size each opens at.
 * @param {Raw} raw
 * @param {string} id
 * @param {readonly string[]} keys
 * @param {(value: unknown) => string | number | null} read
 */
const bySize = (raw, id, keys, read) => rowsOf(raw, id).map((row) => ({ hexes: number(row["label"]), ...Object.fromEntries(keys.map((key) => [key, read(row[key])])) }));

/**
 * One creature's rating: what one body is worth, and the groups it comes in.
 * @param {Cells} row
 */
function rating(row) {
  const br = number(row["br"]);
  if (br === null) return [];
  const [groups, size] = text(row["platoons"]).match(/\d+/gu) ?? [];
  const [lairGroups, lairSize] = text(row["lairPlatoons"]).match(/\d+/gu) ?? [];
  const n = (/** @type {string | undefined} */ value) => (value === undefined ? null : Number(value));
  return [{
    id: slug(text(row["label"])), name: text(row["label"]), br,
    groups: n(groups), size: n(size), groupBr: number(row["platoonBr"]),
    lairGroups: n(lairGroups), lairSize: n(lairSize), lairGroupBr: number(row["lairPlatoonBr"]),
    lair: number(/\d+%/u.exec(text(row["notes"]))?.[0]), notes: text(row["notes"]),
  }];
}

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

/** Whose alignments each printed adjustment sets against each other, in the page's order after the morale score. */
const FAITHS = Object.freeze(["lawful", "chaoticMonsters", "lawfulMonsters"]);

/** The numbers the section's sentences give. */
const FIGURES = Object.freeze(["classesWorse", "lingerTimes", "assaultTimes", "adverseTimes", "unmetPenalty", "largeTroops", "hugeTroops", "giganticTroops", "colossalTroops"]);

/**
 * The engine tables from the raw ones, none for a table with no row.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleIncursions(raw = {}) {
  const [, ...faiths] = rowsOf(raw, "adjustmentGrid");
  /** @type {Record<string, object[]>} */
  const rows = {
    daily: bySize(raw, "dailyGrid", COLUMNS, number),
    periods: bySize(raw, "periodGrid", COLUMNS, dice),
    borders: bySize(raw, "bordersGrid", BORDERS, number),
    reaction: bandsOf(raw, "reactionGrid", ATTITUDES),
    ratings: RATINGS.flatMap((id) => rowsOf(raw, id)).flatMap((row) => rating(row)),
    adjustments: faiths.map((row, i) => ({ id: FAITHS[i] ?? "", name: text(row["label"]), value: signed(row["value"]) })),
  };
  const tables = Object.fromEntries(Object.entries(rows).filter(([, list]) => list.length > 0).map(([id, list]) => [id, { rows: list }]));
  const found = /** @type {Raw} */ (Object.fromEntries(SOURCES_OF_FIGURES.flatMap((id) => Object.entries(raw[id] ?? {}))));
  if (Object.keys(found).length === 0) return tables;
  const figures = Object.fromEntries(FIGURES.map((key) => [key, typeof found[key] === "number" ? found[key] : null]));
  return { ...tables, figures: { ...figures, leaveWeeks: text(found["leaveWeeks"]) } };
}
