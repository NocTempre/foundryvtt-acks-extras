// @ts-check
/** The lifespan a stat block prints, one figure for each age. */
import { cellText } from "./cell-text.mjs";
import { AGE_CATEGORIES } from "../monsters/config.mjs";

/** @type {(slot: string) => number|null} The first figure of a slot, thousands commas read through and its decimal kept. */
const slotFigure = (slot) => {
  const [figure] = /\d[\d,]*(?:\.\d+)?|\.\d+/u.exec(slot) ?? [];
  return figure === undefined ? null : Number(figure.replaceAll(",", ""));
};

/**
 * One figure for each age the cell's slots hold, and `oviparous` where the first
 * slot is the letter of an egg. A slot printed empty between two others is a
 * doubled slash and is passed over. Null where the cell has fewer slots than ages.
 * @param {unknown} cell
 * @returns {{lifespan: {[age: string]: number}, oviparous?: true}|null}
 */
export function lifespanOf(cell) {
  const ages = Object.keys(AGE_CATEGORIES);
  const printed = cellText(cell).split("/").map((slot) => slot.trim());
  const slots = printed.length > ages.length ? printed.filter(Boolean) : printed;
  if (slots.length < ages.length) return null;
  /** @type {{[age: string]: number}} */
  const lifespan = {};
  for (const [i, age] of ages.entries()) {
    const figure = slotFigure(slots[i] ?? "");
    if (figure !== null) lifespan[age] = figure;
  }
  return { lifespan, ...(slots[0]?.toLowerCase() === "e" ? { oviparous: true } : {}) };
}
