// @ts-check
/**
 * Stage 2 transform: the creatures whose page has them cast as a class of the
 * level of their own Hit Dice (MM p. 136). The class is stated here by its
 * cookbook id and the level is the staged Hit Dice cell; the slots and the
 * spells are the class document's own, from the world. It opens no book and
 * matches no word. A creature it does not name is `bindMonsterSpells`'
 * (`importing/monster.mjs`).
 */
import { noteBlank } from "../blank-reads.mjs";
import { parseHitDice } from "../../monsters/hit-dice.mjs";
import { findByRef } from "../../classes/registry.mjs";
import { coreSlotsPatch, repertoireFor, slotsOfClass, spellPayload } from "../../magic/repertoire.mjs";

/** The class each creature casts as, both by cookbook id. */
const CASTS_AS = Object.freeze(/** @type {Record<string, string | undefined>} */ ({ "mm.faravahar": "def.class.class20" }));

/** @typedef {{id?: string, fields?: {stats?: {hitDice?: unknown}}}} Node an executed creature entry */
/** @typedef {{name: string, system: object}} ClassDoc */

/**
 * The class a listed creature casts as and its level; null for a creature not listed, one with no Hit Dice read, and a
 * class the world does not hold.
 * @param {Node} node
 * @returns {{cls: ClassDoc, level: number} | null}
 */
function casterOf(node) {
  const ref = CASTS_AS[node.id ?? ""];
  const level = ref ? /** @type {{count: number} | null} */ (parseHitDice(node.fields?.stats?.hitDice))?.count : null;
  const cls = ref ? /** @type {ClassDoc | null} */ (/** @type {unknown} */ (findByRef(ref))) : null;
  return cls && level ? { cls, level } : null;
}

/**
 * What a listed creature casts as, for the sheet's own fields; empty for any other.
 * @param {Node} node
 * @returns {{spellcasting?: {class: string, level: number}}}
 */
export function hitDiceCasting(node) {
  const caster = casterOf(node);
  return caster ? { spellcasting: { class: caster.cls.name, level: caster.level } } : {};
}

/**
 * The spells a listed creature carries, drawn to the slots of all its class's lists at its Hit Dice, and the slot block
 * they stand in; null for a creature not listed. One whose class or Hit Dice did not answer carries none, and is noted.
 * @param {Node} node
 * @returns {{items: object[], spells: object | null} | null}
 */
export function hitDiceSpells(node) {
  if (!CASTS_AS[node.id ?? ""]) return null;
  const caster = casterOf(node);
  const slots = caster && slotsOfClass(caster.cls, caster.level);
  if (!slots) {
    noteBlank(String(node.id), "the class it casts as is not imported, so it carries no spells");
    return { items: [], spells: null };
  }
  /** @type {unknown[]} */
  const known = repertoireFor(caster.cls, slots, { level: caster.level });
  /** @type {(doc: unknown) => object} */
  const carried = spellPayload;
  return { items: known.map((doc) => carried(doc)), spells: coreSlotsPatch(slots).spells };
}
