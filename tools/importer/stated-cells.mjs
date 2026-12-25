// @ts-check
/**
 * The compiler's proof of what a creature's register row states by position:
 * its two forms, its expedition speeds, its defenses, its leaders, the parts of
 * its group, and the defenses a group's page prints for its members. Each statement is read as the runtime reads it and refused
 * where it does not hold its part of the page.
 */
import { executeEntry } from "../../scripts/importer/executor.mjs";
import { formCellsAsText, proveForm, statedOtherForm } from "../../scripts/importer/creature-forms.mjs";
import { cellText } from "../../scripts/importer/cell-text.mjs";
import { proveAttacks } from "../../scripts/importer/transforms/attack-records.mjs";
import { expeditionOf, proveExpedition } from "../../scripts/importer/transforms/expedition-speeds.mjs";
import { readDefenses } from "../../scripts/importer/transforms/defense-bands.mjs";
import { readLeaders } from "../../scripts/importer/transforms/leader-figures.mjs";
import { readParts } from "../../scripts/importer/ecology-recipe.mjs";
import { descriptionText } from "../../scripts/importer/text-spans.mjs";

/** @typedef {import("../../scripts/importer/creature-forms.mjs").FormStatement & {line?: object}} FormStatement */
/** @typedef {import("../../scripts/importer/creature-forms.mjs").OtherForm} OtherForm */
/** @typedef {{[field: string]: object}} Instructions an entry's compiled instructions, by field */
/** @typedef {{id: string, kind: string, name: string, pages: number[], form?: FormStatement, attackCells?: unknown, expeditionCells?: unknown, defenseCells?: object, leaderCells?: object, recipeCells?: object, groupDefenses?: {para: number, members: string[], sides: import("../../scripts/importer/transforms/defense-bands.mjs").Statement}}} Row a register row */
/** @typedef {{stats?: {[cell: string]: unknown}, description?: {text?: string}[]}} Fields */
/** @typedef {{doc: unknown, registers: unknown, warn: (message: string) => void}} Bench the open reference book, the compiled registers and the compiler's warning */

/**
 * What some of an entry's compiled instructions read, by the executor the runtime runs.
 * @param {unknown} doc the open reference book
 * @param {unknown} entry
 * @param {unknown} fields
 * @param {unknown} registers the compiled registers
 * @returns {Promise<Fields>}
 */
export async function stagedFields(doc, entry, fields, registers) {
  const { id, kind, name, pages } = /** @type {Row} */ (entry);
  /** @type {{fields: object}} */
  const read = await executeEntry(doc, { schema: "acks-cookbook/2", entries: { [id]: { kind, name, pages, fields } } }, registers, id, { skipOps: ["art"] });
  return /** @type {Fields} */ (read.fields);
}

/**
 * A row's attacks, and its other form where it states one, proven against the cells.
 * @param {unknown} row
 * @param {{attacks: string, damage: string}} cells
 * @param {unknown} glyphs the damage type each mark stands for
 */
export function statedAttacks(row, cells, glyphs) {
  const { attackCells = [] } = /** @type {Row} */ (row);
  const types = /** @type {{[mark: string]: {key?: string}|undefined}} */ (glyphs);
  /** @type {(at: number|undefined) => string|null} */
  const typeAt = (at) => (at === undefined ? null : (types[cells.damage[at] ?? ""]?.key ?? null));
  /** @type {(statement: unknown) => OtherForm["modes"]} */
  const prove = (statement) => proveAttacks(statement, cells);
  return { modes: prove(attackCells), otherForm: statedOtherForm(row, prove, typeAt) };
}

/**
 * A form's statement, proven against its cells: a cell it cuts is read whole, as
 * text, here and by the runtime, so its instruction turns to text in place.
 * @param {FormStatement} stated
 * @param {Row} row
 * @param {Instructions} fields
 * @param {Bench} bench
 */
async function provedForm({ line: _line, ...form }, row, fields, { doc, registers }) {
  const probed = formCellsAsText(form, fields);
  Object.assign(fields, probed);
  proveForm(form, await stagedFields(doc, row, probed, registers));
  return form;
}

/** @type {(row: Row, fields: Instructions, bench: Bench) => Promise<unknown>} An entry's `expeditionCells`, proven; null where it states none. */
async function provedExpedition({ id, expeditionCells, ...row }, fields, { doc, registers, warn }) {
  const key = "stats._raw.expeditionSpeed";
  const { stats } = fields[key] ? await stagedFields(doc, { id, ...row }, { [key]: fields[key] }, registers) : {};
  const cell = stats?.["_raw.expeditionSpeed"];
  if (expeditionCells) return proveExpedition(expeditionCells, cell);
  if (/\d[^\d(]*\(/u.test(cellText(cell)) && expeditionOf(stats).overland !== null) warn(`${id}: its expedition speed names modes and states no expeditionCells`);
  return null;
}

/**
 * What a creature's entry ships of its forms and its expedition speeds, proven.
 * @param {unknown} entry the register row
 * @param {unknown} compiled its compiled instructions
 * @param {OtherForm|null} otherForm
 * @param {Bench} bench
 */
export async function statedCells(entry, compiled, otherForm, bench) {
  const row = /** @type {Row} */ (entry);
  const fields = /** @type {Instructions} */ (compiled);
  const expeditionCells = await provedExpedition(row, fields, bench);
  const form = row.form ? await provedForm(row.form, row, fields, bench) : null;
  if (otherForm) await provedForm(otherForm.form, row, fields, bench);
  return { ...(form ? { form } : {}), ...(otherForm ? { otherForm } : {}), ...(expeditionCells ? { expeditionCells } : {}) };
}

/** @typedef {{fields: {[field: string]: {paras?: object[]}}, defenseCells?: object, groupDefenses?: object}} Entry a compiled entry */

/** @type {(row: Row, entries: {[id: string]: Entry}, bench: Bench) => Promise<void>} */
async function shipGroup({ id, groupDefenses, ...row }, entries, { doc, registers, warn }) {
  const description = entries[id]?.fields["description"];
  if (!groupDefenses || !description) return;
  const { para, members, sides } = groupDefenses;
  const group = { ...description, paras: (description.paras ?? []).slice(para, para + 1) };
  const read = await stagedFields(doc, { id, ...row }, { description: group }, registers);
  const { problems } = readDefenses(sides, read.description?.[0]?.text ?? "");
  if (problems.length) warn(`${id}: groupDefenses: ${problems.join("; ")}`);
  for (const member of problems.length ? [] : members) {
    const entry = entries[member];
    if (entry) entries[member] = { ...entry, fields: { ...entry.fields, group }, groupDefenses: sides };
    else warn(`${id}: groupDefenses names ${member}, which is no entry`);
  }
}

/**
 * Ship what each group's row states for its members (`groupDefenses`: the place
 * of a paragraph in its description, where the words stand in it, and the
 * members) on the members' entries, with the paragraph's own instruction.
 * @param {unknown} rows the register's rows
 * @param {unknown} entries the compiled entries, changed in place
 * @param {Bench} bench
 */
export async function shipGroupDefenses(rows, entries, bench) {
  for (const row of /** @type {Row[]} */ (rows)) await shipGroup(row, /** @type {{[id: string]: Entry}} */ (entries), bench);
}

/** @typedef {{text?: string, section?: string}[]} Paras */

/** What is wrong with each kind of statement a row makes over its own description, by the key it is shipped under. */
const STATED = Object.freeze({
  /** @type {(cells: import("../../scripts/importer/transforms/defense-bands.mjs").Statement, paras: Paras) => string[]} */
  defenseCells: (cells, paras) => readDefenses(cells, descriptionText(paras)).problems,
  /** @type {(cells: import("../../scripts/importer/transforms/leader-figures.mjs").LeaderCells, paras: Paras) => string[]} */
  leaderCells: (cells, paras) => readLeaders(cells, descriptionText(paras)).problems,
  /** @type {(cells: import("../../scripts/importer/ecology-recipe.mjs").PartCells[], paras: Paras) => string[]} */
  recipeCells: (cells, paras) => readParts(cells, (section) => descriptionText(paras.filter((p) => (p.section ?? "appearance") === section))).problems,
});

/** @type {(row: Row, entries: {[id: string]: Entry}, bench: Bench) => Promise<void>} */
async function shipOwn({ defenseCells, leaderCells, recipeCells, ...row }, entries, { doc, registers, warn }) {
  const stated = Object.entries({ defenseCells, leaderCells, recipeCells }).filter(([, cells]) => cells);
  const description = entries[row.id]?.fields["description"];
  if (!stated.length || !description) return;
  const read = await stagedFields(doc, row, { description }, registers);
  for (const [name, cells] of stated) {
    const problems = /** @type {{[name: string]: (cells: unknown, paras: Paras) => string[]}} */ (STATED)[name]?.(cells, read.description ?? []) ?? [];
    if (problems.length) warn(`${row.id}: ${name}: ${problems.join("; ")}`);
    else entries[row.id] = { .../** @type {Entry} */ (entries[row.id]), [name]: cells };
  }
}

/**
 * Ship what each row states over its own description (`STATED`), proven.
 * @param {unknown} rows the register's rows
 * @param {unknown} entries the compiled entries, changed in place
 * @param {Bench} bench
 */
export async function shipStated(rows, entries, bench) {
  for (const row of /** @type {Row[]} */ (rows)) await shipOwn(row, /** @type {{[id: string]: Entry}} */ (entries), bench);
}
