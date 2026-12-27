// @ts-check
/**
 * What an adventure's item takes from the world once it is made: the figures of the plain weapon or armor it is
 * (`meta.base`), and the documents its spell book's formulas are of. Each is filled where it is blank.
 */
import { MODULE_ID } from "../constants.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { ITEM_FLAGS } from "../../equipment/constants.mjs";
import { weaponIdentity } from "../../equipment/profiles.mjs";
import { setSpellbookSpells, spellbookSpells } from "../../equipment/spellbook.mjs";
import { warmSpellPacks } from "../../classes/grants.mjs";
import { spellDocsNamed } from "./actor-import.mjs";
import { importedItem } from "./target.mjs";

/** @typedef {import("../transforms/item-figures.mjs").BookSpell} BookSpell */
/** @typedef {{system: Record<string, unknown>}} Plain a document's stored data */
/** @typedef {{type: string, system: {weight6?: number}, getFlag: (scope: string, key: string) => {read?: {base?: string}}|undefined, update: (changes: object) => Promise<unknown>}} Held */
/** @typedef {{meta?: {base?: string, unlike?: string[]}, statedFigures?: Record<string, unknown>}} Entry */

/** What an item takes from the plain weapon or armor it is, by core type. */
/** @type {Readonly<Record<string, string[]>>} */
const BASE_FIELDS = Object.freeze({
  [ITEM_TYPE.weapon]: ["damage", "melee", "missile", "range", "size", "category", "special", "cleaveLimit", "customTags", "weight6"],
  [ITEM_TYPE.armor]: ["ac", "type", "weight6"],
});

/**
 * The changes that give an item its plain kind's figures: all but those its page states (`statedFigures`) and those its
 * row says are not alike (`meta.unlike`). Once given they are the Judge's to change, except a weight a repair blanked.
 * @param {Held} item
 * @param {Entry} entry
 * @param {Plain|null} plain the plain kind as the world stores it; null where none is imported
 * @returns {Record<string, unknown>} empty where nothing changes
 */
export function baseChanges(item, { meta = {}, statedFigures = {} }, plain) {
  const { base, unlike = [] } = meta;
  if (!base) return {};
  const given = item.getFlag(MODULE_ID, "cookbook")?.read?.base === base;
  // The system's own first die is no figure of the page, so an unknown weapon shows none.
  if (!plain) return given || statedFigures["damage"] || item.type !== ITEM_TYPE.weapon ? {} : { "system.damage.base.formula": "" };
  const stated = new Set([...unlike, ...Object.keys(statedFigures), ...(statedFigures["weight"] ? ["weight6"] : [])]);
  const wanted = (BASE_FIELDS[item.type] ?? []).filter((key) => !stated.has(key) && plain.system[key] !== undefined && (key === "weight6" ? !item.system.weight6 : !given));
  /** @type {Record<string, unknown>} */
  const changes = Object.fromEntries(wanted.map((key) => [`system.${key}`, structuredClone(plain.system[key])]));
  if (given) return changes;
  const { key } = item.type === ITEM_TYPE.weapon ? weaponIdentity(plain) : { key: null };
  return { ...changes, [`flags.${MODULE_ID}.cookbook.read.base`]: base, ...(key ? { [`flags.${MODULE_ID}.${ITEM_FLAGS.PROFILE_KEY}`]: key } : {}) };
}

/**
 * Fill what a made or repaired item takes from the world.
 * @param {unknown} made the item; null where the import refused it
 * @param {unknown} row its cookbook entry
 * @param {string} bookId the book it is from
 * @param {BookSpell[]} [printed] the spells its page lists, for a book the world holds with none written in
 */
export async function outfitItem(made, row, bookId, printed = []) {
  const item = /** @type {Held|null} */ (made);
  const entry = /** @type {Entry} */ (row);
  if (!item) return;
  /** @type {unknown} */
  const base = entry.meta?.base ? await importedItem(entry.meta.base) : null;
  const plain = /** @type {{toObject: () => Plain}|null} */ (base);
  const changes = baseChanges(item, entry, plain?.toObject() ?? null);
  if (Object.keys(changes).length) await item.update(changes);
  const held = /** @type {BookSpell[]} */ (spellbookSpells(item));
  const rows = held.length ? held : printed;
  if (rows.length === 0 || (held.length && held.every((spell) => spell.uuid))) return;
  await warmSpellPacks();
  const docs = await spellDocsNamed(rows.map((spell) => spell.name), bookId);
  const linked = rows.map((spell, i) => {
    const uuid = spell.uuid ?? docs[i]?.uuid;
    return uuid ? { ...spell, uuid } : spell;
  });
  if (!held.length || linked.some((spell, i) => spell.uuid !== rows[i]?.uuid)) await setSpellbookSpells(item, linked, { quiet: true });
}
