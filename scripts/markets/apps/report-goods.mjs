// @ts-check
/** The goods of a market report by hand: the Judge's socket that adds one and X that takes one off, and the buttons that light the ones to learn. */
import { LANG } from "../constants.mjs";
import { merchandiseCatalog } from "../engine/merchandise.mjs";
import { makeLoc } from "../../lib/util.mjs";

/** @typedef {{category: string, dm: number | null, own: number | null, label: string}} Belief */
/** @typedef {{system: {beliefs: {category: string, dm: number | null, own?: number | null, label?: string}[]}, update: (changes: object) => Promise<unknown>}} Report */
/** @typedef {{key: string, label: string, uuid?: string | null}} Good */

const REPORT_PREFIX = `${LANG}.report`;
const t = makeLoc(REPORT_PREFIX);

/**
 * A report's beliefs as plain rows, to change and write back whole.
 * @param {Report} report
 * @returns {Belief[]}
 */
export const beliefRows = (report) => report.system.beliefs.map(({ category, dm, own = null, label = "" }) => ({ category, dm, own, label }));

/**
 * The socket the Judge adds a good by: any the catalogue holds and the report does not, its modifier awaiting an answer.
 * @param {Report} report
 * @returns {import("../../lib/document-socket.mjs").Socket}
 */
export function addGoodSocket(report) {
  const open = () => {
    const held = new Set(beliefRows(report).map(({ category }) => category));
    return /** @type {Good[]} */ (merchandiseCatalog()).filter(({ key }) => !held.has(key));
  };
  const goodOf = (/** @type {string} */ uuid) => open().find((good) => [good.uuid, good.key].includes(uuid));
  const pictureOf = (/** @type {Good} */ { uuid }) => (uuid ? /** @type {{img?: string} | null} */ (/** @type {unknown} */ (fromUuidSync(uuid)))?.img : "") ?? "";
  return {
    takes: ({ uuid }) => Boolean(goodOf(uuid)),
    refusal: t("addGoodRefusal"),
    choices: () => open().map((good) => ({ uuid: good.uuid ?? good.key, name: good.label, img: pictureOf(good) })),
    write: (uuid) => {
      const good = goodOf(uuid);
      return good && report.update({ "system.beliefs": [...beliefRows(report), { category: good.key, dm: null, own: null, label: good.label }] });
    },
  };
}

/**
 * Take the good in one row off a report.
 * @param {Report} report
 * @param {number} at
 */
export const removeBelief = (report, at) => report.update({ "system.beliefs": beliefRows(report).toSpliced(at, 1) });

/**
 * How many goods are lit of those that may be, in words.
 * @param {number} chosen
 * @param {number} picks
 */
export const chosenText = (chosen, picks) => t("choose.count", { chosen, picks });

/**
 * Light a good to learn, or put it out. With as many lit as the picks left, the rest cannot be pressed.
 * @param {object} sheet
 * @param {HTMLElement} sheet.root
 * @param {Set<string>} sheet.lit the keys lit, which the press changes
 * @param {HTMLButtonElement} sheet.pressed
 * @param {number} sheet.picks
 */
export function pressGood({ root, lit, pressed, picks }) {
  const { key = "" } = pressed.dataset;
  if (!lit.delete(key)) lit.add(key);
  const goods = /** @type {HTMLButtonElement[]} */ ([...root.querySelectorAll('[data-action="toggleGood"]')]);
  const on = (/** @type {HTMLButtonElement} */ good) => lit.has(good.dataset["key"] ?? "");
  const count = goods.filter((good) => on(good)).length;
  for (const good of goods) {
    good.setAttribute("aria-pressed", String(on(good)));
    good.disabled = !on(good) && count >= picks;
  }
  const words = root.querySelector("[data-report-chosen]");
  if (words) words.textContent = chosenText(count, picks);
}
