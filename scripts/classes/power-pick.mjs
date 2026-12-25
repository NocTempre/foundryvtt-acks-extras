// @ts-check
/**
 * What a power taken into a class build costs, and the level a thief skill of
 * the build opens at.
 */
import { MODULE_ID } from "./constants.mjs";

/** @typedef {{name?: string | null | undefined, uuid?: string | null | undefined, flags?: Record<string, Record<string, unknown> | undefined> | undefined}} PowerSource a power's document or its index row */

/** The kinds of ability a build buys with its power picks. */
export const BUYABLE = ["classPower", "drawback"];

/**
 * @param {PowerSource} source
 * @returns {{category?: string, powerValue?: number | null}}
 */
export const extrasOf = (source) => /** @type {{category?: string, powerValue?: number | null}} */ (source.flags?.[MODULE_ID]?.["extras"] ?? {});

/**
 * The builder row of a power: its cost is the power's own, blank where it states none.
 * @param {string} ref
 * @param {PowerSource} source
 * @returns {{ref: string, name: string, cost: number | null, atLevel: number, note: string}}
 */
export const powerRow = (ref, source) => ({ ref, name: source.name ?? "", cost: extrasOf(source).powerValue ?? null, atLevel: 1, note: "" });

/** @typedef {{ref: string, atLevel: number}[]} Unlocks */
/** @typedef {{thievery: {unlocks: Unlocks}}} StoredBuilder */
/** @typedef {{system: {toObject: () => {builder: StoredBuilder}}, update: (changes: object) => Promise<unknown>}} BuilderItem */

/**
 * Write the level a chosen thief skill opens at; 1st, or a blank box, keeps no row.
 * @param {BuilderItem} item
 * @param {string} ref
 * @param {number} atLevel
 * @returns {Promise<void>}
 */
async function writeSkillLevel(item, ref, atLevel) {
  const others = item.system.toObject().builder.thievery.unlocks.filter((row) => row.ref !== ref);
  await item.update({ "system.builder.thievery.unlocks": atLevel > 1 ? [...others, { ref, atLevel }] : others });
}

/**
 * Give each skill's level box on the builder pane its own write, apart from the form's.
 * @param {HTMLElement} element
 * @param {unknown} classItem
 */
export function bindSkillLevels(element, classItem) {
  const item = /** @type {BuilderItem} */ (classItem);
  for (const input of /** @type {NodeListOf<HTMLInputElement>} */ (element.querySelectorAll("input[data-skill-level]"))) {
    input.addEventListener("change", (event) => {
      event.stopPropagation();
      writeSkillLevel(item, input.dataset["skillLevel"] ?? "", Number(input.value)).catch(console.error);
    });
  }
}
