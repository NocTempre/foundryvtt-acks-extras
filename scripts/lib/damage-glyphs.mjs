// @ts-check
/** The damage types a run of page text prints as icons. Pure. */
import { printedText } from "./words.mjs";

/**
 * Damage-type icon glyph -> the lib DAMAGE_TYPES enum key, decoded from the MM
 * Damage-table legend. The legend prints one codepoint for both its Mundane
 * and Extraordinary columns, which differ only by colour, so text extraction
 * cannot see which; the mark is read from the glyph's colour where the
 * compiler annotates it (`attacks.colors`).
 * @type {Readonly<Record<string, string|undefined>>}
 */
const DAMAGE_GLYPHS = Object.fromEntries(
  Object.entries({
    e900: "acidic",
    e901: "arcane",
    e902: "bludgeoning",
    e903: "necrotic",
    e904: "cold",
    e905: "electrical",
    e906: "fire",
    e907: "luminous",
    e908: "slashing",
    e90b: "piercing",
    e90c: "poisonous",
    e90d: "seismic",
    e910: "varies",
  }).map(([hex, type]) => [String.fromCodePoint(Number.parseInt(hex, 16)), type]),
);

/**
 * Every damage type whose icon a run of page text holds, once each, in reading
 * order. Every book prints the same icon font, so the decode holds beyond the
 * Monstrous Manual's legend it was read from.
 * @param {unknown} text
 */
export function glyphTypes(text) {
  /** @type {string[]} */
  const out = [];
  for (const ch of printedText(text)) {
    const type = DAMAGE_GLYPHS[ch];
    if (type && !out.includes(type)) out.push(type);
  }
  return out;
}
