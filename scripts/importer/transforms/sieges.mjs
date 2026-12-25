// @ts-check
/**
 * The tables a siege is run by (RR 473-485), from the staging records of the
 * `sieges` document. The order of the rows is the page's and what each stands
 * for is the procedure's (`siege-logic.mjs`); every figure is the page's, and
 * one not read is blank.
 */
import { TERRAINS } from "../../formation/battle-logic.mjs";
import { BOMBARDS, BONUSES, ENGINES, SITES } from "../../formation/siege-logic.mjs";

/** The document the tables join. */
export const SIEGES_DOC_ID = "sieges";

const FIGURES = Object.freeze(["strongholdProse", "blockadeProse", "storesProse", "ruinProse", "repairProse", "assaultProse", "assaultGrid", "engineProse"]);

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [SIEGES_DOC_ID]: {
    bombard: ["bombardGrid"],
    spells: ["spellGrid"],
    engines: ["engineGrid"],
    distances: ["assaultDistanceGrid"],
    advantages: ["advantageGrid"],
    duration: ["durationGrid"],
    sites: ["siteGrid"],
    bonus: ["bonusGrid"],
    dice: ["ruinProse"],
    figures: [...FIGURES],
  },
});

/** @typedef {Record<string, string | number | null | undefined>} Cells */
/** @typedef {Record<string, unknown>} Raw */

const text = (/** @type {unknown} */ value) => (typeof value === "string" ? value.trim() : "");
const cellsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => /** @type {Cells} */ (raw[id] ?? {});
const rowsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => Object.values(/** @type {Record<string, Cells> | undefined} */ (raw[id]) ?? {});

/** The first figure a cell prints, whatever unit follows it; null where it prints none. */
function figure(/** @type {unknown} */ value) {
  if (typeof value === "number") return value;
  const found = /[-+]?\d[\d,]*(?:\.\d+)?/u.exec(text(value).replaceAll(/[–−]/gu, "-"))?.[0];
  return found ? Number.parseFloat(found.replaceAll(",", "")) : null;
}

/** A printed fraction's worth, null where none is printed. */
function fraction(/** @type {unknown} */ value) {
  const [top, bottom] = /\d+\/\d+/u.exec(text(value))?.[0].split("/", 2) ?? [];
  return top && bottom ? Number(top) / Number(bottom) : null;
}

/** A printed product's two halves. */
const halves = (/** @type {unknown} */ value) => {
  const [before = "", after = ""] = text(value).split("×", 2);
  return { before: before.trim(), after: after.trim() };
};

/** A distance's dice and the feet each point of them is worth. */
function distance(/** @type {unknown} */ value) {
  const { before, after } = halves(value);
  return { dice: before, feet: figure(after) };
}

/** What a spell does to a wall: a figure or dice of its own where the cell opens with one, and what they, or the damage dealt, are multiplied by. */
function wound(/** @type {unknown} */ value) {
  const { before, after } = halves(value);
  return { base: (/^\d\S*/u.exec(before)?.[0] ?? "").replaceAll(",", ""), times: fraction(after) ?? figure(after) ?? 1 };
}

/** The largest number a band prints, null for one open above. */
function bandMax(/** @type {unknown} */ value) {
  const printed = text(value);
  return printed.endsWith("+") ? null : figure(printed.match(/\d[\d,]*/gu)?.at(-1));
}

const idAt = (/** @type {readonly string[]} */ ids, /** @type {number} */ i) => ids[i] ?? `other${i}`;

/**
 * The engine tables from the raw ones, none for a table with no row.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleSieges(raw = {}) {
  const [climbing, defending] = rowsOf(raw, "assaultGrid").filter(({ value }) => value !== undefined).map(({ value }) => figure(value));
  const [starts = {}] = rowsOf(raw, "advantageGrid");
  /** @type {Record<string, object[]>} */
  const rows = {
    bombard: rowsOf(raw, "bombardGrid").map((row, i) => ({ id: idAt(BOMBARDS, i), name: text(row["label"]), ...Object.fromEntries(["wood", "stone", "shots", "ammo", "range"].map((key) => [key, figure(row[key])])) })),
    spells: rowsOf(raw, "spellGrid").map((row, i) => {
      const [wood, stone] = [wound(row["wood"]), wound(row["stone"])];
      return { id: `spell${i + 1}`, name: text(row["label"]), woodBase: wood.base, woodTimes: wood.times, stoneBase: stone.base, stoneTimes: stone.times };
    }),
    engines: rowsOf(raw, "engineGrid").filter(({ size }) => size !== undefined).map((row, i) => ({ id: idAt(ENGINES, i), name: text(row["label"]), size: figure(row["size"]), br: figure(row["br"]) })),
    distances: rowsOf(raw, "assaultDistanceGrid").map((row, i) => {
      const [artillery, missile, melee] = [distance(row["artillery"]), distance(row["missile"]), distance(row["melee"])];
      return { id: idAt(Object.keys(TERRAINS), i), name: text(row["label"]), artillery: artillery.dice, artilleryFeet: artillery.feet, missile: missile.dice, missileFeet: missile.feet, melee: melee.dice, meleeFeet: melee.feet };
    }),
    advantages: Object.entries(starts).filter(([key]) => key !== "label").map(([id, value]) => ({ id, from: figure(value) })),
    duration: rowsOf(raw, "durationGrid").map(({ label, ...cells }, i) => ({ id: `row${i + 1}`, name: text(label), max: bandMax(label), ...Object.fromEntries(Object.entries(cells).map(([key, value]) => [key, figure(value)])) })),
    sites: rowsOf(raw, "siteGrid").map((row, i) => ({ id: idAt(SITES, i), name: text(row["label"]), times: figure(row["times"]) })),
    bonus: rowsOf(raw, "bonusGrid").map((row, i) => ({ id: BONUSES[i]?.[0] ?? `other${i}`, name: text(row["label"]), per: figure(row["label"]) ?? 1, units: figure(row["units"]) })),
  };
  const tables = Object.fromEntries(Object.entries(rows).filter(([, list]) => list.length > 0).map(([id, list]) => [id, { rows: list }]));
  /** @type {Cells} */
  const cells = Object.fromEntries(FIGURES.filter((id) => id !== "assaultGrid").flatMap((id) => Object.entries(cellsOf(raw, id))));
  const { mineDice, arsonDice, ...rest } = cells;
  /** @type {Cells} */
  const printed = { ...rest, climbing, defending };
  /** @type {Record<string, number>} */
  const figures = {};
  for (const [key, value] of Object.entries(printed)) {
    const read = fraction(value) ?? figure(value);
    if (typeof read === "number") figures[key] = read;
  }
  const dice = { mine: text(mineDice), arson: text(arsonDice) };
  return { ...tables, ...(dice.mine ? { dice } : {}), ...(Object.keys(figures).length > 0 ? { figures } : {}) };
}
