// @ts-check
/**
 * The tables of an adventuring party of NPCs and of a ruler's entourage
 * (JJ 249-251, 259-260), from the staging records of the `npcs` document. A
 * figure not read is blank.
 */

/** The document the tables join. */
export const NPCS_DOC_ID = "npcs";

/** The rulers whose sample entourages are printed, greatest first. */
const COURTS = Object.freeze(["emperor", "king", "prince", "duke", "count", "viscount", "baron"]);

/** @type {Readonly<Record<string, string[]>>} */
const SOURCES = Object.freeze({
  alignments: ["alignmentGrid"],
  levels: ["levelGrid"],
  carried: ["carriedLow", "carriedHigh", "magicGrid"],
  rulers: ["entourageGrid"],
  courts: COURTS.map((id) => `${id}Grid`),
  figures: ["partyProse", "carryProse"],
});

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [NPCS_DOC_ID]: SOURCES });

/** @typedef {Record<string, string | number | null | undefined>} Cells */
/** @typedef {Record<string, object | undefined>} Raw */

const text = (/** @type {unknown} */ value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");
/** Every number a cell prints, thousands separators read past. */
const numbers = (/** @type {unknown} */ value) => (text(value).replaceAll(",", "").match(/\d+/gu) ?? []).map(Number);
const one = (/** @type {unknown} */ value) => numbers(value)[0] ?? null;
const rowsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => Object.values(/** @type {Record<string, Cells> | undefined} */ (raw[id]) ?? {});

/** The die faces a row stands for, a lone figure standing for both ends. */
function facesOf(/** @type {Cells} */ row) {
  const [min = null, max = min] = numbers(row["label"]);
  return { min, max };
}

/** How far a printed level stands from the base: the first signed figure, none for the base itself. */
const shiftOf = (/** @type {unknown} */ value) => Number(/[+-]\s*\d+/u.exec(text(value))?.[0].replaceAll(/\s/gu, "") ?? 0);

/** A treasure type and how many times over it is carried: a share, or a count. */
function typeOf(/** @type {unknown} */ value) {
  const [letter = "", times = ""] = text(value).replaceAll(/\s/gu, "").toUpperCase().split("×", 2);
  const [over = 1, under = 1] = numbers(times);
  return { letter, times: times ? over / under : 1 };
}

/** How many items a cell gives: dice, a count, a chance in a hundred of one, or none. */
const itemsOf = (/** @type {unknown} */ value) => (/\d/u.test(text(value)) ? text(value).replaceAll(/\s/gu, "") : "");

/**
 * The engine tables from the raw ones, none for a table with no row.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleNpcs(raw = {}) {
  const types = new Map([...rowsOf(raw, "carriedLow"), ...rowsOf(raw, "carriedHigh")].map((row) => [one(row["label"]), typeOf(row["type"])]));
  /** @type {Record<string, object[]>} */
  const rows = {
    alignments: rowsOf(raw, "alignmentGrid").map((row) => ({ name: text(row["name"]), ...facesOf(row) })),
    levels: rowsOf(raw, "levelGrid").map((row, i) => ({ id: i + 1, ...facesOf(row), shift: shiftOf(row["level"]) })),
    carried: rowsOf(raw, "magicGrid").map((row) => {
      const level = one(row["label"]);
      return { level, ...(types.get(level) ?? { letter: "", times: null }), common: itemsOf(row["common"]), uncommon: itemsOf(row["uncommon"]), rare: itemsOf(row["rare"]), veryRare: itemsOf(row["veryRare"]), legendary: itemsOf(row["legendary"]) };
    }),
    rulers: rowsOf(raw, "entourageGrid").map((row, i) => ({ id: i + 1, ...facesOf(row), title: text(row["title"]), income: one(row["income"]), salary: one(row["salary"]), supply: one(row["supply"]), tithe: one(row["tithe"]), others: one(row["others"]), divine: one(row["divine"]) })),
    courts: COURTS.flatMap((court) => rowsOf(raw, `${court}Grid`).map((row) => ({ id: `${court}-${text(row["label"])}`, court, level: one(row["label"]), salary: one(row["salary"]), divine: one(row["divine"]), others: one(row["others"]) }))),
  };
  const tables = Object.fromEntries(Object.entries(rows).filter(([, list]) => list.length > 0).map(([id, list]) => [id, { rows: list }]));
  const found = /** @type {Raw} */ ({ ...raw["partyProse"], ...raw["carryProse"] });
  if (Object.keys(found).length === 0) return tables;
  const figure = (/** @type {string} */ key) => (typeof found[key] === "number" ? found[key] : null);
  const figures = Object.fromEntries(["settlementFrom", "swapFor", "swapLower", "mountChance", "magicBy"].map((key) => [key, figure(key)]));
  return { ...tables, figures: { ...figures, countDice: text(found["countDice"]).replaceAll(/\s/gu, "") } };
}
