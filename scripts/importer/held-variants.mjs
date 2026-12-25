// @ts-check
/**
 * What a repair of a creature family keeps of the template it writes over: the key and label a variant was chosen by,
 * the spells drawn for it, and the order of the choices.
 */
import { MODULE_ID } from "./constants.mjs";
import { keepDrawn } from "../magic/repertoire.mjs";
import { asMinted } from "./refresh.mjs";

/** @typedef {{key: string, label?: string, items?: object[], options?: Row[], flags?: Record<string, {cookbook?: {id?: string}}>}} Row an axis, an option or a cell */
/** @typedef {{axes?: Row[], cells?: Row[]}} Parts a template's stored system */

/** @type {(item: object) => object} */
const minted = asMinted;

/** @type {(row: Row) => string} */
const rowId = (row) => row.flags?.[MODULE_ID]?.cookbook?.id ?? row.key;

/**
 * A fresh build's variants as the held template has them: a creature another book's printing named keeps that key and
 * label, in the build's reads too, and each keeps the spells drawn for it.
 * @param {unknown} built the build's variant options, changed
 * @param {unknown} template the held template's system
 * @param {unknown} read maps by variant key: its text first, then whatever else was read of it
 */
export function keepHeldOptions(built, template, read) {
  const options = /** @type {Row[]} */ (built);
  const reads = /** @type {[Map<string, string>, ...Map<string, unknown>[]]} */ (read);
  const variants = /** @type {Parts} */ (template).axes?.find((axis) => axis.key === "variant")?.options;
  const held = new Map(variants?.map((option) => [rowId(option), option]));
  for (const option of options) {
    const had = held.get(rowId(option));
    if (!had) continue;
    option.items = keepDrawn(option.items ?? [], had.items ?? [], reads[0].get(option.key) ?? "").map(minted);
    if (had.key === option.key || options.some((other) => other.key === had.key)) continue;
    for (const each of reads) if (each.has(option.key)) each.set(had.key, /** @type {string} */ (each.get(option.key)));
    Object.assign(option, { key: had.key, label: had.label });
  }
}

/**
 * Put a build's options and cells in the order the held template has them, a new one last.
 * @param {unknown} parts the build's axes and cells, changed
 * @param {unknown} template the held template's system
 */
export function inHeldOrder(parts, template) {
  const [built, held] = /** @type {Parts[]} */ ([parts, template]);
  /** @type {(rows: Row[] | undefined, order: Row[] | undefined) => void} */
  const sort = (rows, order) => {
    const at = new Map(order?.map((row, i) => [rowId(row), i]));
    rows?.sort((a, b) => (at.get(rowId(a)) ?? at.size) - (at.get(rowId(b)) ?? at.size));
  };
  for (const axis of built?.axes ?? []) sort(axis.options, held?.axes?.find((had) => had.key === axis.key)?.options);
  sort(built?.cells, held?.cells);
}

/**
 * Whether a held family names its variant alone, as an import with no roles wrote it, where its axes hold roles:
 * a merge that brings the axis then writes the format a build with one does (`roleAxis`).
 * @param {unknown} held
 * @param {unknown} axes
 * @returns {boolean}
 */
export function saysNoRole(held, axes) {
  const { system } = /** @type {{system: {output?: {nameFormat?: string}}}} */ (held);
  return system.output?.nameFormat === "{variant}" && /** @type {{key: string}[]} */ (axes).some((axis) => axis.key === "role");
}
