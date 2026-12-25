// @ts-check
/** The second figure a Hit Dice or saves cell prints: the high end of a range. */

import { cellText } from "./cell-text.mjs";

/**
 * The high end of a Hit Dice rating printed as a range ("<n> to <n>", "<n>*-<n>*"),
 * or null where the cell prints one rating. `parseHitDice` reads the low end.
 * @param {unknown} cell
 * @returns {{count: number, asterisks: number|null}|null}
 */
export function hitDiceMax(cell) {
  // ratchet-ok: the letters are group names; the shape is two figures, their marks and what stands between
  const groups = /^(?<low>\d+)(?<lowMarks>\**)[^\d*+(/]+(?<high>\d+)(?<highMarks>\**)$/u.exec(cellText(cell).replaceAll(" ", ""))?.groups;
  const count = Number(groups?.["high"]);
  if (!groups || count <= Number(groups["low"])) return null;
  return { count, asterisks: (groups["lowMarks"] ?? "").length || (groups["highMarks"] ?? "").length || null };
}

/**
 * The higher level of a save printed as two of one class ("F<n> to F<n>", "F<n> or
 * F<n>"), or null where the cell prints one. `parseSaveAs` reads the first.
 * @param {unknown} cell
 * @returns {number|null}
 */
export function saveLevelMax(cell) {
  // ratchet-ok: the letters are group names; the shape is letters and a figure
  const saves = [...cellText(cell).matchAll(/\b(?<abbr>[A-Z]+)(?<level>\d+)\b/giu)].map(({ groups }) => ({ abbr: (groups?.["abbr"] ?? "").toUpperCase(), level: Number(groups?.["level"]) }));
  const [first] = saves;
  const last = saves.at(-1);
  if (!first || !last) return null;
  return first.abbr === last.abbr && last.level > first.level ? last.level : null;
}
