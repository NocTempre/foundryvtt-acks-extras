// @ts-check
/**
 * The magic type documents a world holds and the charts they are worked out
 * from (JJ pp. 365-385). The class builder reads each document as one more of
 * its magic types, over the imported one of the same key (`withMagicTypes`).
 */
import { MAGIC_TYPE } from "./constants.mjs";
import { builderType, figureOf, TYPE_VALUES, WHOLE } from "./magic-type-cost.mjs";
import { redrawClassReaders } from "./registry.mjs";
import { libraryHeld } from "../lib/library.mjs";
import { optTable } from "../lib/tables.mjs";

/** The imported document the charts are read from. */
const TYPE_DOC = "magicTypes";
/** How a chart of a start after the first level names itself: the progression, this, then its step and, where the page prints two, which. */
const DELAYED = "Delayed";

/** @typedef {import("./magic-type-cost.mjs").TypeCharts} TypeCharts */
/** @typedef {import("./magic-type-cost.mjs").TypeSystem} TypeSystem */
/** @typedef {import("./magic-type-cost.mjs").SlotRow} SlotRow */
/** @typedef {{name: string, system: TypeSystem}} MagicTypeItem */
/** @typedef {Record<string, number | null | undefined>} Row */

/**
 * @template T
 * @param {string} id
 * @returns {Record<string, T>}
 */
const chart = (id) => /** @type {Record<string, T> | null} */ (optTable(TYPE_DOC, id)) ?? {};

/**
 * The printed spells by level at a strength of a progression; none where the page prints no such chart.
 * @param {Record<string, {power?: number | null}>} shares
 * @param {string} progression
 * @param {number} power
 * @param {"" | "A" | "B"} late
 * @returns {SlotRow[]}
 */
function gridOf(shares, progression, power, late) {
  const ids = Object.keys(shares).filter((id) => id.startsWith(progression) && shares[id]?.power === power && id.startsWith(`${progression}${DELAYED}`) === (late !== ""));
  const id = ids.length > 1 ? ids.find((known) => known.endsWith(late)) : (ids[0] ?? (power === WHOLE && late === "" ? progression : null));
  if (!id) return [];
  return Object.values(/** @type {Record<string, Row>} */ (chart(id))).flatMap(({ label, casterLevel, s1, s2, s3, s4, s5, s6 }) => (typeof label === "number" ? [{ atLevel: label, casterLevel: figureOf(casterLevel), s1: figureOf(s1), s2: figureOf(s2), s3: figureOf(s3), s4: figureOf(s4), s5: figureOf(s5), s6: figureOf(s6) }] : []));
}

/**
 * The charts as they stand imported; a reader asks once they are in hand.
 * @returns {TypeCharts}
 */
export function typeCharts() {
  const shares = /** @type {Record<string, {power?: number | null}>} */ (chart("progressionShares"));
  const category = Object.values(/** @type {Record<string, Row>} */ (chart("classCategory")));
  return {
    factors: Object.values(chart("sourceFactors")),
    rules: chart("typeRules"),
    category: TYPE_VALUES.flatMap((value) => category.filter(({ label }) => Number(label) === value).map((row) => ({ ...row, value }))),
    strengths: Object.values(chart("strengths")),
    grid: (progression, power, late) => gridOf(shares, progression, power, late),
  };
}

/**
 * The cells of a banded chart, one row for each band from the lowest.
 * @param {"savingThrows" | "magicItems" | "keyAttributes" | "codesOfBehavior" | "researchPrerequisites"} id
 * @returns {Record<string, string>[]}
 */
export const printedRows = (id) => Object.values(/** @type {Record<string, Record<string, string>>} */ (chart(id)));

/**
 * The magic type documents held, a shelf's others loading behind (`libraryHeld`).
 * @returns {MagicTypeItem[]}
 */
const magicTypeItems = () => /** @type {MagicTypeItem[]} */ (/** @type {unknown} */ (libraryHeld("Item", (row) => row.type === MAGIC_TYPE, { redraw: redrawClassReaders })));

/**
 * The builder's tables with each magic type document among their types; a document wins over the imported type of its key.
 * @template {{magicTypes?: object}} T
 * @param {T} tables
 * @returns {T}
 */
export function withMagicTypes(tables) {
  const keyed = magicTypeItems().filter(({ system }) => system.key);
  if (!keyed.length) return tables;
  const charts = typeCharts();
  return { ...tables, magicTypes: { ...tables.magicTypes, ...Object.fromEntries(keyed.map(({ name, system }) => [system.key, builderType(system, name, charts)])) } };
}
