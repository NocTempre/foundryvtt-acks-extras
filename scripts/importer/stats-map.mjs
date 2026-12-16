/**
 * Two readings of a stat block's printed marks that the cookbook binders share:
 * the damage-type icon glyphs (`glyphTypes`) and the ability item for a
 * proficiency nothing resolved (`namesakeAbility`).
 */
import { MODULE_ID, DEFAULT_IMG } from "./constants.mjs";

// Damage-type icon glyph -> the lib DAMAGE_TYPES enum key, decoded from the MM
// Damage-table legend. The legend prints one codepoint for both its Mundane
// and Extraordinary columns, which differ only by colour, so text extraction
// cannot see which; the mark is read from the glyph's colour where the
// compiler annotates it (`attacks.colors`).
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
 */
export function glyphTypes(text) {
  const out = [];
  for (const ch of text ?? "") {
    const type = DAMAGE_GLYPHS[ch];
    if (type && !out.includes(type)) out.push(type);
  }
  return out;
}

/**
 * The ability item for a stat-block proficiency nothing resolved: the printed
 * name and no more. Its category is written blank, which every reader answers
 * as unknown, so it is never taken for a proficiency, a class power or a skill
 * it was not read as. `statBlockProf` (transforms/stat-block-profs.mjs) mints it
 * when the line names no definition.
 * @param {string} name the name as the stat block prints it
 */
export function namesakeAbility(name) {
  return {
    name,
    type: "ability",
    img: DEFAULT_IMG.ABILITY,
    system: {
      description: "",
      proficiencytype: "general",
      favorite: false,
      pattern: "white",
      requirements: "",
      roll: "",
      rollType: "above",
      rollTarget: 0,
      blindroll: false,
      save: "",
    },
    flags: { [MODULE_ID]: { extras: { category: "" } } },
  };
}
