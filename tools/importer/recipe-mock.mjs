// @ts-check
/**
 * An invented people whose prose states every kind of part of an encounter
 * recipe, and where each stands in it (`recipeCells`), for the suites of the
 * recipe and its editor. No word and no figure is a page's: only the printed
 * grammar is copied.
 */
import { encounterRecipe } from "../../scripts/importer/ecology-recipe.mjs";
import { readParts } from "../../scripts/monsters/recipe-parts.mjs";
import { REGISTER_ORIGIN } from "../../scripts/lib/magic-vocab.mjs";

/** @typedef {import("../../scripts/importer/ecology-recipe.mjs").PartCells} PartCells */

/**
 * Places in a text, each named by the words around it: `at("int", "a [41]% chance")`.
 * @param {string} text
 */
export const placer = (text) => (/** @type {string} */ as, /** @type {string} */ context) => {
  const from = text.indexOf(context.replaceAll(/[[\]]/gu, ""));
  if (from === -1) throw new Error(`no "${context}" in the text`);
  return { as, at: from + context.indexOf("["), to: from + context.indexOf("]") - 1 };
};

export const COMBAT = [
  "35% of gangs or warbands encountered will be archers (round down), 65% will be warriors (round up).",
  "A QA flag & <b> sentence no part is read from.",
];
export const ECOLOGY = [
  "Each zorb gang will be led by two champions with 9 AC and 14 HD. Each zorb warband will be led by a sub-chieftain with 11 AC and 17 HD. A zorb lair or village will be led by a chieftain with 13 AC and 21 HD. As long as the chieftain is alive, the zorbs will gain a +4 bonus to morale rolls.",
  "Zorb lairs and villages will have drudges and whelps equal to 150% and 85% of the number of warriors respectively.",
  "When zorbs are encountered in a village. The chieftain will be defended by 3d8 guards (equivalent to champions statistically). There is a 41% chance a zorb village will be guarded by 2d12 mossy blimps and another 17% chance for 1d5+2 tall zorbles. There is an 88% chance for 2d8 bound captives per gang. A village has a 29% chance of a shaman being present, and a 12% chance of a witch doctor.",
];

/** An invented stat block's lines, parsed as `lib/encounter-line.mjs` parses them. */
export const ENCOUNTER = {
  dungeon: { wandering: { noun: "pod", number: "2d7", unit: "" }, lair: { noun: "nest", number: "2d3", unit: "cells" } },
  wilderness: { wandering: { noun: "", number: "", unit: "" }, lair: { noun: "", number: "", unit: "" } },
};

const c = placer(COMBAT.join(" "));
const e = placer(ECOLOGY.join(" "));
const GANGS = [c("word", "of [gang]s or"), c("word", "or [warband]s")];
const HOMES = [e("word", "Zorb [lair]s"), e("word", "and [village]s will")];
const VILLAGE = [e("word", "encountered in a [village].")];

/** @type {PartCells[]} */
export const CELLS = [
  { in: "combat", kind: "split", of: "unit", label: c("printed", "be [archers] ("), count: { percent: c("int", "[35]%"), round: c("word", "(round [down])") }, units: GANGS },
  { in: "combat", kind: "split", of: "unit", label: c("printed", "be [warriors] ("), count: { percent: c("int", "[65]%"), round: c("word", "(round [up])") }, units: GANGS },
  { in: "ecology", kind: "leader", role: "champion", label: e("printed", "two [champions]"), count: { number: e("count", "by [two] champions") }, units: [e("word", "zorb [gang] will")] },
  { in: "ecology", kind: "leader", role: "subChieftain", label: e("printed", "a [sub-chieftain] with"), units: [e("word", "zorb [warband] will")] },
  { in: "ecology", kind: "leader", role: "chieftain", label: e("printed", "a [chieftain] with"), units: [e("word", "zorb [lair] or"), e("word", "or [village] will")], morale: e("int", "a [+4] bonus") },
  { in: "ecology", kind: "dependant", role: "drudge", of: "bodies", label: e("printed", "have [drudges]"), count: { percent: e("int", "to [150]%") }, units: HOMES },
  { in: "ecology", kind: "dependant", role: "whelp", of: "bodies", label: e("printed", "and [whelps]"), count: { percent: e("int", "and [85]%") }, units: HOMES },
  { in: "ecology", kind: "defender", as: "champion", label: e("printed", "3d8 [guards]"), count: { number: e("dice", "by [3d8] guards") }, units: VILLAGE },
  { in: "ecology", kind: "guard", label: e("printed", "2d12 [mossy blimps]"), count: { number: e("dice", "by [2d12] mossy") }, chance: e("int", "a [41]% chance"), units: [e("word", "a zorb [village] will be guarded")] },
  { in: "ecology", kind: "guard", label: e("printed", "1d5+2 [tall zorbles]"), count: { number: e("dice", "for [1d5+2] tall") }, chance: e("int", "another [17]% chance"), units: [e("word", "a zorb [village] will be guarded")] },
  { in: "ecology", kind: "captive", label: e("printed", "2d8 [bound captives]"), count: { number: e("dice", "for [2d8] bound"), perUnit: e("word", "per [gang]") }, chance: e("int", "an [88]% chance"), units: VILLAGE },
  { in: "ecology", kind: "caster", role: "shaman", label: e("printed", "a [shaman] being"), chance: e("int", "a [29]% chance"), units: [e("word", "A [village] has")] },
  { in: "ecology", kind: "caster", role: "witchDoctor", label: e("printed", "a [witch doctor]"), chance: e("int", "a [12]% chance"), units: [e("word", "A [village] has")] },
];

/**
 * A section's paragraphs as one text.
 * @param {string} section
 */
export const textOf = (section) => ({ combat: COMBAT, ecology: ECOLOGY })[section]?.join(" ") ?? "";

/**
 * The recipe the invented people's prose and lines make.
 * @param {{cells?: PartCells[], encounter?: import("../../scripts/importer/ecology-recipe.mjs").Encounter|null, variant?: string, cite?: string}} [over]
 */
export const invented = ({ cells = CELLS, ...over } = {}) =>
  encounterRecipe({ encounter: ENCOUNTER, variant: "zorb", cite: "XX p.1", ...over, parts: readParts(cells, textOf).parts });

/** @typedef {{label?: string, source?: object, count?: object, chance?: number, when?: object, moraleWhileAlive?: number, fixedHp?: number, cite?: string, basis?: string}} PartOver */

/**
 * A part in the stored shape, as the import writes it.
 * @param {string} key
 * @param {string} role
 * @param {PartOver} [over]
 */
export const storedPart = (key, role, over = {}) => ({
  key, origin: REGISTER_ORIGIN, label: over.label ?? key, role,
  source: { uuid: "", templateCell: "", stat: "", name: "", ...over.source },
  count: { dice: "", literal: null, ratioOf: "", percent: null, round: "", perUnit: "", forEvery: null, ...over.count },
  chance: over.chance ?? null,
  when: { state: "", place: "", units: [], ...over.when },
  branch: { group: "", band: "" },
  moraleWhileAlive: over.moraleWhileAlive ?? null, fixedHp: over.fixedHp ?? null, cite: over.cite ?? "XX p. 1", basis: over.basis ?? "page",
});
