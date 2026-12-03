/**
 * Monster stat-block extraction.
 *
 * MM stat tables are bold-label/regular-value pairs. `extractStatPairs`
 * collects them from a page's text stream; `parseHitDice` and `parseSaveAs`
 * read the values. Nothing here ships content: the targets a save class
 * stands for come from what the Judge imported (`monsters/save-progressions.mjs`).
 */

/** The fractions the books set as single glyphs. */
const VULGAR = { "½": 0.5, "¼": 0.25, "⅓": 1 / 3, "¾": 0.75, "⅛": 0.125 };

/**
 * A printed Hit Dice rating as `{count, bonus, asterisks}`, or null when the
 * text leads with no rating. Reads whole dice with an optional signed bonus; a
 * fraction of one die as a glyph or a slash, with or without a hit-point
 * aside; and a creature too slight to rate, which prints its hit die or hit
 * points instead, read as the fraction of a d8 that stands for, never above
 * one. Asterisks are the special-ability marks. A bonus absent is null, so a
 * consumer can tell "none printed" from zero; the same for the marks. A range
 * ("7-9", "7–9", "3* to 5*") reads as its low end with no bonus.
 */
export function parseHitDice(text) {
  const s = String(text ?? "").trim();
  // The marks may sit before OR after a hit-point aside, so both places are read.
  const MARKS = /\s*(\**)\s*(?:\([^)]*\))?\s*(\**)/;
  const tail = (m, i) => (m[i] ?? "").length + (m[i + 1] ?? "").length || null;
  let m = new RegExp(`^([½¼⅓¾⅛])${MARKS.source}`, "u").exec(s);
  if (m) return { count: VULGAR[m[1]], bonus: null, asterisks: tail(m, 2) };
  m = new RegExp(`^(\\d+)\\s*/\\s*(\\d+)${MARKS.source}`).exec(s);
  if (m) return { count: Number(m[1]) / Number(m[2]), bonus: null, asterisks: tail(m, 3) };
  m = new RegExp(`^1\\s*d\\s*(\\d+)\\s*(?:hp)?${MARKS.source}`, "i").exec(s);
  if (m) return { count: Math.min(1, Number(m[1]) / 8), bonus: null, asterisks: tail(m, 2) };
  m = new RegExp(`^(\\d+)\\s*hp\\b${MARKS.source}`, "i").exec(s);
  if (m) return { count: Math.min(1, Math.max(0.125, Number(m[1]) / 4.5)), bonus: null, asterisks: tail(m, 2) };
  m = new RegExp(`^(\\d+)(?:\\s*([+\\-–])\\s*(\\d+))?${MARKS.source}`).exec(s);
  if (!m) return null;
  const count = parseInt(m[1], 10);
  const second = m[3] ? parseInt(m[3], 10) : null;
  // A dash before a larger number is a range ("7-9"), read as its low end; a
  // penalty never outweighs the dice it comes off.
  const isRange = m[2] && m[2] !== "+" && second > count;
  const bonus = m[2] && !isRange ? (m[2] === "+" ? 1 : -1) * second : null;
  return { count, bonus, asterisks: tail(m, 4) };
}

/**
 * A printed "Saves as" figure as `{abbr, level}`: the class abbreviation in
 * upper case (any letter case reads) and its level, 0 where none is printed or
 * for the normal-human abbreviation. Null where the text leads with no letters.
 * What class the abbreviation names is `monsters/save-progressions.mjs`'s.
 */
export function parseSaveAs(text) {
  const m = /^([A-Za-z]+)\s*(\d+)?/.exec(String(text ?? "").trim());
  if (!m) return null;
  const abbr = m[1].toUpperCase();
  return { abbr, level: abbr === "NH" ? 0 : parseInt(m[2] ?? "0", 10) || 0 };
}

const LABEL_RE = /^[A-Z][A-Za-z ()'/]{0,28}:$/;
const VALUE_CAP = 140; // stat values are short; prose after the table must not bleed in

/** Bold-label/value pairs from a page's items (stream order). */
export function extractStatPairs({ items }) {
  const pairs = [];
  let cur = null;
  for (const it of items) {
    if (it.h >= 12) continue; // display headings are never stat rows
    const raw = it.str; // PUA glyphs preserved: damage-type icons live in values
    const text = raw.trim();
    if (!text) continue;
    if (LABEL_RE.test(text)) {
      if (cur) pairs.push(cur);
      cur = { label: text.slice(0, -1), value: "" };
    } else if (cur && cur.value.length < VALUE_CAP) {
      cur.value += raw;
    }
  }
  if (cur) pairs.push(cur);
  return pairs.map((p) => ({ label: p.label, value: p.value.replace(/\s+/g, " ").trim() }));
}

