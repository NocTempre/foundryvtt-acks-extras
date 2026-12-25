// @ts-check
/* global foundry, game */
/**
 * Choosing a custom power for a class build: the library's class powers and
 * drawbacks, each with what it costs, and the builder row one of them makes.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { rungSelectHtml } from "./picks.mjs";
import { refOf } from "./grants.mjs";
import { libraryRows } from "../lib/library.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";

/** @typedef {{name?: string | null, uuid?: string, flags?: Record<string, Record<string, unknown> | undefined>}} PowerSource a power's document or its index row */

const BUILDER_PREFIX = `${LANG_PREFIX}.builder`;
const loc = /** @type {(key: string, data?: object) => string} */ (makeLoc(BUILDER_PREFIX));

/** The kinds of ability a build buys with its power picks. */
const BUYABLE = Object.freeze(["classPower", "drawback"]);

/**
 * @param {PowerSource} source
 * @returns {{category?: string, powerValue?: number | null}}
 */
const extrasOf = (source) => /** @type {{category?: string, powerValue?: number | null}} */ (source.flags?.[MODULE_ID]?.["extras"] ?? {});

/**
 * The builder row of a power: its cost is the power's own, blank where it states none.
 * @param {string} ref
 * @param {PowerSource} source
 * @returns {{ref: string, name: string, cost: number | null, atLevel: number, note: string}}
 */
const powerRow = (ref, source) => ({ ref, name: source.name ?? "", cost: extrasOf(source).powerValue ?? null, atLevel: 1, note: "" });

/** @typedef {{ref: string, atLevel: number}[]} Unlocks */
/** @typedef {{thievery: {unlocks: Unlocks}, powers: ReturnType<typeof powerRow>[]}} StoredBuilder */
/** @typedef {{system: {toObject: () => {builder: StoredBuilder}}, update: (changes: object) => Promise<unknown>}} BuilderItem */

/**
 * Put a dropped ability on the builder's powers, once.
 * @param {unknown} item the class Item
 * @param {unknown} ref
 * @param {unknown} dropped the ability
 * @returns {Promise<void>}
 */
export async function dropPower(item, ref, dropped) {
  const row = powerRow(/** @type {string} */ (ref), /** @type {PowerSource} */ (dropped));
  const held = /** @type {BuilderItem} */ (item).system.toObject().builder.powers;
  if (held.every((power) => power.ref !== row.ref)) await addPower(item, row);
}

/**
 * Put one more power on a class's builder.
 * @param {unknown} classItem
 * @param {ReturnType<typeof powerRow> | null} row
 * @returns {Promise<void>}
 */
export async function addPower(classItem, row) {
  const item = /** @type {BuilderItem} */ (classItem);
  if (row) await item.update({ "system.builder.powers": [...item.system.toObject().builder.powers, row] });
}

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

/**
 * Ask which power of the library to take, by name with its cost.
 * @returns {Promise<ReturnType<typeof powerRow> | null>} null when none was chosen
 */
export async function askPower() {
  const match = (/** @type {{type?: string | null | undefined}} */ row) => row.type === ITEM_TYPE.ability && BUYABLE.includes(extrasOf(/** @type {PowerSource} */ (row)).category ?? "");
  await libraryRows("Item", match).pending;
  const rows = new Map(libraryRows("Item", match).map((row) => [refOf(row), /** @type {PowerSource} */ (row)]));
  const options = [...rows]
    .map(([ref, row]) => ({ ref, name: loc("pick.option", { name: row.name, cost: extrasOf(row).powerValue ?? 1 }) }))
    .sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
  const answer = /** @type {unknown} */ (await foundry.applications.api.DialogV2.wait({
    window: { title: loc("pick.title") },
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    content: options.length ? rungSelectHtml({ name: "ref", label: loc("pick.label"), options, offerAnswered: false, placeholder: true }) : `<p>${loc("pick.none")}</p>`,
    buttons: [
      {
        action: "pick",
        label: loc("pick.add"),
        icon: "fa-solid fa-plus",
        default: true,
        disabled: !options.length,
        callback: (/** @type {Event} */ _event, /** @type {HTMLButtonElement} */ button) =>
          /** @type {HTMLSelectElement | undefined} */ (button.form?.elements.namedItem("ref"))?.value ?? "",
      },
    ],
  }));
  const chosen = typeof answer === "string" ? rows.get(answer) : undefined;
  return typeof answer === "string" && chosen ? powerRow(answer, chosen) : null;
}
