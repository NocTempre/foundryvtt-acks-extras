// @ts-check
/**
 * A creature the page prints in two forms: which characters of its shared stat
 * block are one form's, and the link between the two sheets. The entry states
 * the characters and names the other form's entry; this file names no creature.
 */

import { MODULE_ID } from "./constants.mjs";
import { cellText } from "./cell-text.mjs";

/** @typedef {[number, number]} Span */
/** @typedef {{cells?: {[cell: string]: {at: Span, of?: string}}, keep?: {[cell: string]: number[]}, drop?: string[]}} FormStatement `cells` the part of a cell that is this form's (`of` the cell it is printed in, where that is another), `keep` the entries of a list that are this form's, `drop` the cells that are the other form's alone */
/** @typedef {{id: string, name: string, form: FormStatement, modes: import("./transforms/attack-records.mjs").Mode[], line: {attacks: Span, damage: Span}, types: (string|null)[]}} OtherForm the second form as its first's entry ships it: its attacks (`modes`), the damage type each strike's mark stands for and the part of each attack cell that is its line */
/** @typedef {{stats?: {[cell: string]: unknown}, proficiencies?: unknown, defenses?: unknown, effects?: unknown}} Fields */
/** @typedef {{name: string, kind?: string|undefined, cite?: string|undefined, pages?: number[]|undefined, form?: FormStatement, formOf?: string, fields?: {art?: object}, otherForm?: OtherForm, [key: string]: unknown}} FormEntry */

/** @type {(found: unknown) => FormEntry} The entry a `cookbookEntry` answer holds; one with no field where it holds none. */
export const entryOf = (found) => /** @type {{entry?: FormEntry}|null} */ (found)?.entry ?? { name: "" };

/**
 * A book's entries with the other form of each creature printed in two beside
 * its first: an entry with a name and a page and no instruction, built from the
 * first form's (`formOf`).
 * @param {{[id: string]: FormEntry}} entries
 * @returns {{[id: string]: FormEntry}}
 */
export function withOtherForms(entries) {
  /** @type {[string, FormEntry][]} */
  const others = Object.entries(entries).flatMap(([id, { otherForm, kind, cite, pages }]) =>
    (otherForm ? [[otherForm.id, { kind, name: otherForm.name, cite, pages, fields: {}, formOf: id }]] : []));
  return { ...entries, ...Object.fromEntries(others) };
}

/**
 * The entry of a creature's other form, where its page prints two.
 * @param {unknown} found what `cookbookEntry` returns
 * @returns {string|undefined}
 */
export const otherFormOf = (found) => {
  const { otherForm, formOf } = entryOf(found);
  return otherForm?.id ?? formOf;
};

/** @type {(value: string) => string|number} A cell that is one whole figure as that figure. */
const figureOr = (value) => (/^-?\d+$/u.test(value) ? Number(value) : value);

/**
 * The cells of a stat block with each one a form states cut to its own part,
 * and the cell another's part is printed in left out.
 * @param {{[cell: string]: unknown}} stats
 * @param {FormStatement} form
 * @returns {{[cell: string]: unknown}}
 */
export function cutCells(stats, { cells = {} }) {
  const shared = new Set(Object.values(cells).map(({ of }) => of));
  /** @type {[string, string|number][]} */
  const cut = Object.entries(cells).map(([cell, { at, of }]) => [cell, figureOr(cellText(stats[of ?? cell]).slice(...at).trim())]);
  return { ...Object.fromEntries(Object.entries(stats).filter(([cell]) => !shared.has(cell))), ...Object.fromEntries(cut) };
}

/**
 * The executed fields of a creature's first form. The fields as they stand for a creature of one form.
 * @template {Fields} F
 * @param {F} fields
 * @param {FormStatement|undefined} form
 * @returns {F}
 */
export const formFields = (fields, form) => (form ? { ...fields, stats: cutCells(fields.stats ?? {}, form) } : fields);

/**
 * What is wrong with a form's statement against the cells it reads: a message
 * names the cell, never a word.
 * @param {FormStatement} form
 * @param {{[cell: string]: unknown}} stats the staged cells, as text
 * @returns {string[]}
 */
function formProblems(form, stats) {
  return Object.entries(form.cells ?? {}).flatMap(([cell, { at, of }]) => {
    const text = cellText(stats[of ?? cell]);
    const part = text.slice(...at);
    const cut = /\d/u.test(text[at[0] - 1] ?? "") || (/\d/u.test(text[at[1]] ?? "") && /\d/u.test(part.at(-1) ?? ""));
    const whole = part !== "" && part === part.trim() && at[1] <= text.length;
    return whole && !cut ? [] : [`form ${cell} holds no figure of its cell`];
  });
}

/**
 * The instructions of the cells a form cuts, each read whole as text; throws where a cell has none.
 * @param {FormStatement} form
 * @param {{[field: string]: object}} fields an entry's compiled instructions
 * @returns {{[field: string]: object}}
 */
export function formCellsAsText(form, fields) {
  return Object.fromEntries(Object.entries(form.cells ?? {}).map(([cell, { of }]) => {
    const key = `stats.${of ?? cell}`;
    if (!fields[key]) throw new Error(`form cell ${cell} has no row in the stat block`);
    return [key, { ...fields[key], pattern: "raw" }];
  }));
}

/** @type {(form: FormStatement, staged: Fields) => void} Throws what is wrong with a form's statement, where anything is. */
export function proveForm(form, staged) {
  const problems = formProblems(form, staged.stats ?? {});
  if (problems.length) throw new Error(problems.join("; "));
}

/** @typedef {{attackCells: unknown, form: FormStatement & {line: OtherForm["line"]}}} OtherRow the second form as a register row states it */

/**
 * The second form a register row states, its attacks proven against the cells they are read from (`prove`).
 * @param {unknown} row
 * @param {(statement: unknown) => OtherForm["modes"]} prove
 * @param {(mark: number|undefined) => string|null} typeAt the damage type of the mark at a place of the damage cell
 * @returns {OtherForm|null}
 */
export function statedOtherForm(row, prove, typeAt) {
  const { otherForm } = /** @type {{otherForm?: {id: string, name: string} & OtherRow}} */ (row);
  if (!otherForm) return null;
  const { id, name, attackCells, form: { line, ...form } } = otherForm;
  const modes = prove(attackCells);
  return { id, name, form, modes, line, types: modes.flatMap(({ strikes }) => strikes.map(({ glyph }) => typeAt(glyph))) };
}

/** @typedef {{uuid: string, name: string, getFlag: (scope: string, key: string) => unknown, update: (data: object) => Promise<unknown>}} FormActor */

/**
 * List each of two forms' sheets on the other's Variants, where it is not
 * already: a row that points there, a Judge's own included, stands as it is.
 * @param {FormActor} one
 * @param {FormActor} other
 */
export async function linkForms(one, other) {
  for (const { actor, form } of [{ actor: one, form: other }, { actor: other, form: one }]) {
    const extras = /** @type {{variants?: {label: string, uuid: string|null}[]}|undefined} */ (actor.getFlag(MODULE_ID, "extras"));
    const variants = extras?.variants ?? [];
    if (variants.some((row) => row.uuid === form.uuid)) continue;
    await actor.update({ [`flags.${MODULE_ID}.extras.variants`]: [...variants, { label: form.name, uuid: form.uuid }] });
  }
}
