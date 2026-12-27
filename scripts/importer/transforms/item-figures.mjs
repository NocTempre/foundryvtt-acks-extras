// @ts-check
/**
 * Stage 2 transform: the figures and the spells an adventure's item states beside its prose, read at the positions its
 * row gives (`statedFigures`, `spells`). It opens no book and matches no word.
 */
import { weaponBaseDamage } from "../../lib/damage-type.mjs";
import { figureTexts, readStatedFigures, readStatedSpells, statedSpellsProblems } from "../text-spans.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";

/** @typedef {NonNullable<import("../text-spans.mjs").SpellSpans["repertoire"]>} Repertoire */
/** @typedef {{meta?: {base?: string, unlike?: string[]}, statedFigures?: object, spells?: Repertoire}} ItemRow */
/** @typedef {{weight6?: number, damage?: string, alternate?: string, plus?: number, hit?: number, ac?: number, range?: number, charges?: number}} Figures */
/** @typedef {{name: string, lvl: number, uuid?: string}} BookSpell */

/** @type {(entry: unknown, node: unknown) => Figures} */
const figuresOf = (entry, node) => readStatedFigures(/** @type {ItemRow} */ (entry).statedFigures, ...figureTexts(/** @type {{fields?: object}} */ (node).fields));

/**
 * The `system` fields an item's stated figures fill, for the core type it is made as. What an armor adds to its
 * plain kind's AC is an effect its row authors, not a figure here.
 * @param {unknown} entry the cookbook entry
 * @param {unknown} node the executed node
 * @param {string} type
 * @returns {Record<string, unknown>}
 */
export function figureFields(entry, node, type) {
  const { weight6, damage, alternate, plus = 0, hit = 0, ac, range, charges } = figuresOf(entry, node);
  return {
    ...(weight6 === undefined ? {} : { weight6 }),
    ...(type === ITEM_TYPE.weapon && damage ? { damage: { ...weaponBaseDamage(damage), ...(alternate ? { alternate: { formula: alternate } } : {}) } } : {}),
    ...(type === ITEM_TYPE.weapon && (plus || hit) ? { bonus: { attack: plus + hit, damage: plus } } : {}),
    ...(type === ITEM_TYPE.weapon && range ? { missile: true, range: { short: range, medium: 0, long: 0 } } : {}),
    ...(type === ITEM_TYPE.armor && ac !== undefined ? { ac: { value: ac } } : {}),
    ...(type === ITEM_TYPE.item && charges ? { charges: { value: charges, max: charges } } : {}),
  };
}

/**
 * The spells a spell book's row states, each with its level; none where a span does not hold.
 * @param {unknown} entry
 * @param {unknown} node
 * @returns {BookSpell[]}
 */
export function bookSpells(entry, node) {
  const repertoire = /** @type {ItemRow} */ (entry).spells;
  const [text] = figureTexts(/** @type {{fields?: object}} */ (node).fields);
  if (!repertoire || statedSpellsProblems({ repertoire }, text).length) return [];
  return readStatedSpells({ repertoire }, text).repertoire.flatMap(({ level, names }) => names.map((name) => ({ name, lvl: level })));
}
