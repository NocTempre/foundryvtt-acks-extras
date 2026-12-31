/**
 * Monster stat-block extraction.
 *
 * `parseHitDice` and `parseSaveAs` read a stat block's printed values. Nothing
 * here ships content: the targets a save class stands for come from what the
 * Judge imported (`monsters/save-progressions.mjs`).
 */

/**
 * A printed "Saves as" figure as `{abbr, level}`: the class abbreviation in
 * upper case (any letter case reads) and its level, 0 where none is printed or
 * for a normal human, abbreviated or printed level first. Null where the text leads with neither.
 * What class the abbreviation names is `monsters/save-progressions.mjs`'s.
 */
export function parseSaveAs(text) {
  const printed = String(text ?? "").trim();
  if (/^0\s+\D/u.test(printed)) return { abbr: "NH", level: 0 };
  const m = /^([A-Z]+)\s*(\d+)?/iu.exec(printed);
  if (!m) return null;
  const abbr = m[1].toUpperCase();
  return { abbr, level: abbr === "NH" ? 0 : parseInt(m[2] ?? "0", 10) || 0 };
}
