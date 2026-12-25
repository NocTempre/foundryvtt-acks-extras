// @ts-check
/**
 * What a settlement's building is, who is in it and how it is made (JJ 223-232),
 * from the staging records of the `buildings` document. A row's id is its place
 * in the page's own order, and a figure not read is blank.
 */

/** The document the tables join. */
export const BUILDINGS_DOC_ID = "buildings";

/** The kinds of building, in the page's order. */
const TYPES = Object.freeze(["cot", "townhouse", "villa", "shop", "shophouse", "manufactory", "depot", "bawdyhouse", "cantina", "inn", "tavern", "bathhouse", "latrine", "shrine", "pen"]);
const SIZES = Object.freeze(["small", "medium", "large", "huge"]);
/** Whose line each row of the standard occupants is, in the page's order. */
const LIVES = Object.freeze([
  "cot.small", "cot.medium", "townhouse.medium", "townhouse.large", "villa.large", "villa.huge", "shop.small", "shop.medium", "shop.large", "manufactory.huge",
  "shophouse.small", "shophouse.medium", "shophouse.large", "bawdyhouse.small", "bawdyhouse.medium", "bawdyhouse.large", "cantina.small", "cantina.medium", "cantina.large",
  "inn.large", "tavern.large", "depot", "bathhouse.medium", "bathhouse.large", "bathhouse.huge", "latrine.small", "latrine.large", "latrine.huge", "shrine.small", "shrine.huge", "pen.small", "pen.large",
]);
/** Who a random occupant is, in the page's order. */
const PEOPLE = Object.freeze(["laborer", "apprentice", "journeyman", "master", "merchantApprentice", "merchant", "merchantMaster", "specialist", "hosteller", "entertainer", "thief", "legionary", "mercenary", "fighter", "ecclesiastic", "crusader", "magician", "mage", "patrician"]);
const COLUMNS = Object.freeze(["smallCot", "mediumCot", "mediumTownhouse", "largeTownhouse", "street"]);
const PATHS = Object.freeze(["mage", "thief", "crusader", "fighter", "explorer", "venturer"]);
const DISTRICTS = Object.freeze(["lower", "middle", "upper", "official"]);
const PENS = Object.freeze(["coop", "kennel", "sty", "hutch", "shed", "stable"]);
/** The list each calling is thrown on, by the raw table that prints it. */
const LISTS = Object.freeze({ labourGrid: "labour", hostelGrid: "hostel", specialistGrid: "specialist", mercenaryGrid: "mercenary", entertainerGrid: "entertainer", ecclesiasticGrid: "ecclesiastic", magicianGrid: "magician", merchantGrid: "merchant", artisanGrid: "artisan" });
/** Where the walls of masonry begin in the page's order. */
const FIRST_MASONRY = 6;

/** @type {Readonly<Record<string, string[]>>} */
const SOURCES = Object.freeze({
  types: ["typeGrid"], occupants: ["occupantGrid", "tradeProse"], people: ["randomGrid"], callings: Object.keys(LISTS), npcClasses: ["classGrid"], levels: ["levelGrid"],
  depots: ["depotGrid"], shows: ["showGrid"], pens: ["penProse"], walls: ["wallGrid"], roofs: ["roofGrid"], figures: ["sizeProse", "shopProse", "styleProse", "treasureProse", "penProse"],
});

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [BUILDINGS_DOC_ID]: SOURCES });

/** @typedef {Record<string, string | number | null | undefined>} Cells */
/** @typedef {Record<string, object | undefined>} Raw */

const text = (/** @type {unknown} */ value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");
/** A cell's words, nothing for a dash. */
const words = (/** @type {unknown} */ value) => (text(value) === "-" ? "" : text(value));
const numbers = (/** @type {unknown} */ value) => (text(value).match(/\d+/gu) ?? []).map(Number);
const cellsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => /** @type {Cells} */ (raw[id] ?? {});
const rowsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => Object.values(/** @type {Record<string, Cells> | undefined} */ (raw[id]) ?? {});

/**
 * A printed band as its ends, none for a dash.
 * @param {unknown} value
 * @returns {{min: number, max: number} | null}
 */
function band(value) {
  const [min, max = min] = numbers(value);
  return min === undefined || max === undefined ? null : { min, max };
}

/**
 * A row for each column of a grid that states a band.
 * @param {Cells[]} rows
 * @param {readonly string[]} columns
 * @param {(row: Cells, i: number, column: string) => object} make
 */
const byColumn = (rows, columns, make) => columns.flatMap((column) => rows.flatMap((row, i) => {
  const ends = band(row[column]);
  return ends ? [{ id: `${column}.${i + 1}`, ...make(row, i, column), ...ends }] : [];
}));

/**
 * Who lives in a building: a shop's line is read as a store's and a workshop's.
 * @param {Cells} row
 * @param {number} i
 * @param {Cells} trades
 */
function occupantRow(row, i, trades) {
  const id = LIVES[i] ?? "";
  const [kind = "", size = ""] = id.split(".", 2);
  const [store, workshop] = kind === "shop" ? [text(trades[`${size}Store`]), text(trades[`${size}Workshop`])] : ["", ""];
  return { id, who: store || text(row["occupants"]), workshop };
}

/** What a depot holds: the dice of its worth and what they are multiplied by, and the chance of anyone working there. */
function depotRow(/** @type {Cells} */ row, /** @type {number} */ i) {
  const [dice = "", worth = ""] = text(row["goods"]).split("×", 2);
  const [workers = "", chance = ""] = text(row["workers"]).split("(", 2);
  return { id: SIZES[i] ?? "", kinds: text(row["kinds"]), dice: dice.trim(), gp: numbers(worth)[0] ?? null, workers: workers.trim(), chance: numbers(chance)[0] ?? null };
}

/** The make of a building, a row for each district that has it. */
const made = (/** @type {Cells[]} */ rows, /** @type {number} */ masonry) => byColumn(rows, DISTRICTS, (row, i, district) => ({ district, name: text(row["label"]), order: i + 1, masonry: i >= masonry }));

/**
 * The figures the page states in its sentences, those it does not state left out.
 * @param {Raw} raw
 */
function figuresOf(raw) {
  /** @type {Cells} */
  const all = { ...cellsOf(raw, "sizeProse"), ...cellsOf(raw, "shopProse"), ...cellsOf(raw, "styleProse"), ...cellsOf(raw, "treasureProse"), penDie: cellsOf(raw, "penProse")["die"] };
  const factor = Number.parseFloat(text(all["coinFactor"]));
  return Object.fromEntries(Object.entries({ ...all, coinFactor: Number.isFinite(factor) ? factor : null }).filter(([, value]) => (value ?? null) !== null));
}

/**
 * The engine tables from the raw ones, none for a table with no row.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleBuildings(raw = {}) {
  const pens = cellsOf(raw, "penProse");
  /** @type {Record<string, object[]>} */
  const rows = {
    types: byColumn(rowsOf(raw, "typeGrid"), SIZES, (row, i, size) => ({ size, type: TYPES[i] ?? "", name: text(row["label"]) })),
    occupants: rowsOf(raw, "occupantGrid").map((row, i) => occupantRow(row, i, cellsOf(raw, "tradeProse"))),
    people: byColumn(rowsOf(raw, "randomGrid"), COLUMNS, (row, i, where) => ({ where, calling: PEOPLE[i] ?? "", name: text(row["label"]), note: words(row["note"]) })),
    callings: Object.entries(LISTS).flatMap(([table, list]) => rowsOf(raw, table).map((row, i) => ({ id: `${list}.${i + 1}`, list, name: text(row["name"]), note: words(row["note"]), ...band(row["label"]) }))),
    npcClasses: rowsOf(raw, "classGrid").flatMap((row, i) => PATHS.map((path) => ({ id: `${path}.${i + 1}`, path, name: text(row[path]), ...band(row["label"]) }))),
    levels: rowsOf(raw, "levelGrid").flatMap((row) => Array.from({ length: 7 }, (_, i) => ({ level: i + 1, ...band(row[`level${i + 1}`]) }))),
    depots: rowsOf(raw, "depotGrid").map(depotRow),
    shows: rowsOf(raw, "showGrid").map((row) => ({ name: text(row["name"]), patrons: words(row["patrons"]), ...band(row["label"]) })),
    pens: PENS.flatMap((id) => {
      const ends = band(pens[`${id}Band`]);
      return ends ? [{ id, holds: text(pens[`${id}Holds`]), ...ends }] : [];
    }),
    walls: made(rowsOf(raw, "wallGrid"), FIRST_MASONRY),
    roofs: made(rowsOf(raw, "roofGrid"), Number.POSITIVE_INFINITY),
  };
  const tables = Object.fromEntries(Object.entries(rows).filter(([, list]) => list.length > 0).map(([id, list]) => [id, { rows: list }]));
  const figures = figuresOf(raw);
  return Object.keys(figures).length > 0 ? { ...tables, figures } : tables;
}
