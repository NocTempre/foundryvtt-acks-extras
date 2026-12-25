// @ts-check
/**
 * The wings of a creature template's body forms, as an axis of their own: the
 * speeds a form's cells or prose print with wings and without, and the die the
 * page rolls for a form. It reads the Judge's own copy and names no creature.
 */

import { blockFigures } from "./transforms/stat-block-figures.mjs";
import { MODULE_ID } from "./constants.mjs";

/** @typedef {{type: string, combat: number|null, run: number, hover: boolean}} SpeedRow */
/** @typedef {{[column: string]: string|number|null|undefined}} Cells one grid row's cells by column key */
/** @typedef {{key: string, label: string, rollMin?: number|null, rollMax?: number|null}} FormOption */
/** @typedef {{key: string, roll?: string, options: FormOption[]}} Axis */
/** @typedef {[number, number]} Span */
/** @typedef {{type: string, run: Span}} StatedSpeed */
/** @typedef {{die?: Span, forms: {[form: string]: {rolls?: Span[], wingless?: StatedSpeed[], winged?: StatedSpeed[]}}}} WingsStatement the characters of the description that give each form its faces of the die and its speeds */

/** The axis a template's body forms are. */
export const FORM_AXIS = "bodyForm";

/**
 * The figure a span of the prose holds whole, else null.
 * @param {string} prose
 * @param {Span} span
 * @returns {number|null}
 */
function figureAt(prose, [from, to]) {
  const part = prose.slice(from, to);
  const whole = /^\d+$/u.test(part) && !/\d/u.test((prose[from - 1] ?? "") + (prose[to] ?? ""));
  return whole ? Number(part) : null;
}

/** @type {(prose: string, stated: StatedSpeed[], combatOf: (run: number) => number|null) => SpeedRow[]} The running speeds a list of spans states, each with its combat speed; one whose span holds no figure is left out. */
const speedsAt = (prose, stated, combatOf) => stated.flatMap(({ type, run }) => {
  const figure = figureAt(prose, run);
  return figure === null ? [] : [{ type, combat: combatOf(figure), run: figure, hover: false }];
});

/**
 * What is wrong with a template's `wings` against its description: a message
 * names the form and the part, never a word.
 * @param {WingsStatement} wings
 * @param {string} prose
 * @returns {string[]}
 */
function wingsProblems(wings, prose) {
  const out = wings.die && !/^\d*d\d+$/u.test(prose.slice(...wings.die)) ? ["die is no roll"] : [];
  for (const [form, { rolls = [], wingless = [], winged = [] }] of Object.entries(wings.forms)) {
    if (rolls.some((span) => figureAt(prose, span) === null)) out.push(`${form} roll is no figure`);
    if ([...wingless, ...winged].some(({ run }) => figureAt(prose, run) === null)) out.push(`${form} speed is no figure`);
  }
  return out;
}

/** @type {(wings: unknown, prose: string) => void} Throws what is wrong with a template's `wings`, where anything is. */
export function proveWings(wings, prose) {
  const problems = wingsProblems(/** @type {WingsStatement} */ (wings), prose);
  if (problems.length) throw new Error(`wings: ${problems.join("; ")}`);
}

/**
 * The speeds a body form's grid cells give it without wings and with them: a
 * land cell that prints a second pair prints the winged one, and the flying
 * cell is the winged form's alone. Null where the form prints no flying speed.
 * @param {Cells} cells
 * @returns {{wingless: SpeedRow[], winged: SpeedRow[]}|null}
 */
function cellSpeeds(cells) {
  const rows = /** @type {{extras: {speeds?: SpeedRow[]}}} */ (blockFigures(cells)).extras.speeds ?? [];
  if (rows.every((row) => row.type !== "fly")) return null;
  const [, , combat, run] = [...String(cells["speedLand"] ?? "").matchAll(/\d+/gu)].map(([figure]) => Number(figure));
  const winged = rows.map((row) => (row.type === "land" && combat !== undefined && run !== undefined ? { ...row, combat, run } : row));
  return { wingless: rows.filter((row) => row.type !== "fly"), winged };
}

/** @type {(key: string, label: string) => FormOption & object} An option of the wings axis, which patches nothing by itself. */
const wingsOption = (key, label) => ({ key, label, nameLabel: "", rollMin: null, rollMax: null, menuBudget: null, art: "", tint: "", merge: {}, items: [], html: "", token: {}, flags: {} });

/**
 * Give the body forms the die and the span of it the description states for each.
 * @param {Axis} axis
 * @param {string} prose
 * @param {WingsStatement} wings
 */
function rollForms(axis, prose, { die, forms }) {
  if (!die) return;
  axis.roll = prose.slice(...die);
  for (const form of axis.options) {
    const faces = (forms[form.key]?.rolls ?? []).map((span) => figureAt(prose, span)).filter((face) => face !== null);
    if (faces.length) Object.assign(form, { rollMin: Math.min(...faces), rollMax: Math.max(...faces) });
  }
}

/**
 * Add the wings axis to a template whose page prints a body form's speeds with
 * wings and without: each form's speeds are the cells of the two axes, read from
 * its grid cells or from the spans of the description the entry states, and the
 * forms take the die it states. Nothing is added where the page gives no form a
 * winged speed.
 * @param {{axes: Axis[], cells: object[], prose: string, formCells: Map<string, Cells>, wings?: WingsStatement, combatOf: (run: number) => number|null}} template
 * @param {(key: string) => string} label the axis's and each option's label
 */
export function addWings({ axes, cells, prose, formCells, wings: stated = { forms: {} }, combatOf }, label) {
  const forms = axes.find((axis) => axis.key === FORM_AXIS);
  if (!forms) return;
  const read = forms.options.flatMap((form) => {
    const { wingless = [], winged = [] } = stated.forms[form.key] ?? {};
    const speeds = cellSpeeds(formCells.get(form.key) ?? {}) ?? (winged.length ? { wingless: speedsAt(prose, wingless, combatOf), winged: speedsAt(prose, winged, combatOf) } : null);
    return speeds ? [{ form, speeds }] : [];
  });
  rollForms(forms, prose, stated);
  if (read.every(({ speeds }) => speeds.winged.length <= speeds.wingless.length)) return;
  axes.push(/** @type {Axis} */ ({ key: "wings", label: label("axis"), roll: "", derive: { from: "", max: null }, options: ["wingless", "winged"].map((key) => wingsOption(key, label(key))) }));
  for (const { form, speeds } of read) {
    for (const [wings, rows] of Object.entries(speeds)) {
      const land = rows.find((row) => row.type === "land");
      cells.push({ by: [FORM_AXIS, "wings"], key: `${form.key}|${wings}`, merge: land ? { movement: { base: land.run } } : {}, items: [], flags: { [MODULE_ID]: { extras: { speeds: rows } } } });
    }
  }
}
