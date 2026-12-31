// @ts-check
/**
 * Whether a templated creature speaks, as an axis of its own: a row that prints
 * a chance of speech prints one award for a creature that speaks and one for a
 * creature that does not, and only one that speaks casts the row's spells.
 */

import { cellText } from "./cell-text.mjs";
import { MODULE_ID } from "./constants.mjs";

/** @typedef {{key: string, merge: {spells?: object, details?: object}, flags: {[scope: string]: {extras?: {spellcasting?: object}}}}} RowOption */
/** @typedef {{key: string, options: RowOption[]}} Axis */
/** @typedef {{[column: string]: unknown}} Cells one grid row's cells by column key */

/** The axis whether a creature speaks is. */
export const SPEECH_AXIS = "speech";

/** A chance that is no chance: the row's creature always speaks. */
const ALWAYS = 100;

/** @type {(cell: unknown) => number} A printed whole figure, its commas read through. */
const figureOf = (cell) => Number.parseInt(cellText(cell).replaceAll(",", ""), 10);

/**
 * Move what only a speaking creature has from a row's option to its cell of the
 * speech axis: the spells, the class and level they are cast at, and the award.
 * @param {RowOption} option
 * @param {Cells} cells
 * @returns {{merge: object, flags: object}}
 */
function takeSpeaking(option, cells) {
  const { spells } = option.merge;
  const extras = option.flags[MODULE_ID]?.extras;
  const spellcasting = extras?.spellcasting;
  delete option.merge.spells;
  delete extras?.spellcasting;
  const xp = figureOf(cells["xpSpeaking"]);
  return {
    merge: { ...(Number.isNaN(xp) ? {} : { details: { xp } }), ...(spells ? { spells } : {}) },
    flags: spellcasting ? { [MODULE_ID]: { extras: { spellcasting } } } : {},
  };
}

/**
 * Add the speech axis to a template whose rows print a chance of speech, silent
 * unless the Judge picks otherwise. A row that always speaks keeps its spells
 * whichever is picked.
 * @param {{axes: object[], cells: object[]}} template
 * @param {Axis} by the axis the rows are
 * @param {unknown} rowCells the rows' cells, a map by option key
 * @param {(key: string) => string} label the axis's and each option's label
 */
export function addSpeech({ axes, cells }, by, rowCells, label) {
  const rows = /** @type {Map<string, Cells>} */ (rowCells);
  const chanceOf = (/** @type {RowOption} */ option) => figureOf(rows.get(option.key)?.["chanceSpeech"]);
  if (by.options.every((option) => Number.isNaN(chanceOf(option)))) return;
  const option = (/** @type {string} */ key) => ({ key, label: label(key), nameLabel: "", rollMin: null, rollMax: null, menuBudget: null, art: "", tint: "", merge: {}, items: [], html: "", token: {}, flags: {} });
  axes.push({ key: SPEECH_AXIS, label: label("axis"), roll: "", default: "silent", derive: { from: "", max: null }, options: ["silent", "speaks"].map(option) });
  for (const row of by.options) {
    const spoken = chanceOf(row) >= ALWAYS ? { merge: {}, flags: {} } : takeSpeaking(row, rows.get(row.key) ?? {});
    cells.push({ by: [by.key, SPEECH_AXIS], key: `${row.key}|speaks`, items: [], ...spoken }, { by: [by.key, SPEECH_AXIS], key: `${row.key}|silent`, merge: {}, items: [], flags: {} });
  }
}
