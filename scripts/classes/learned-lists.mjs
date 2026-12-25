// @ts-check
/**
 * Which of a class's spell lists a granted spell is learned for. `grants.mjs` hands these out to its callers.
 */
import { choosesRepertoire, listsHeldUnder, spellRead } from "../magic/held-lists.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";

/**
 * @typedef {{key: string, label: string, repertoire?: string}} ClassList a class's casting row
 * @typedef {{system?: {casting?: ClassList[]}} | null | undefined} CastingClass
 * @typedef {import("../magic/held-lists.mjs").SpellItem & {type?: string}} LearnedSpell
 * @typedef {LearnedSpell & {id: string, name: string, uuid: string, update: (data: object) => Promise<unknown>}} HeldCopy an item a character holds
 */

/**
 * The lists a spell is learned for when it is granted: `keys` of the class's `casting`.
 * @typedef {{casting: ClassList[], keys: string[]}} LearnedFor
 */

/**
 * The class's lists a free spell pick is made from: the one it names, else those whose caster chooses the repertoire,
 * since a prayed list is given whole (RR p. 180). A class with none of those offers every list.
 * @param {unknown} classItem  a class, or nothing
 * @param {unknown} choice  the pick's `{list}`, or nothing
 * @returns {ClassList[]}
 */
export function pickedLists(classItem, choice) {
  const casting = /** @type {CastingClass} */ (classItem)?.system?.casting ?? [];
  const list = /** @type {{list?: string} | null | undefined} */ (choice)?.list;
  const named = casting.filter((t) => list && t.key === list);
  if (named.length) return named;
  const chosen = casting.filter(choosesRepertoire);
  return chosen.length ? chosen : casting;
}

/**
 * The class's spell lists as options for a pick, null for a pick of something else or a class with one list.
 * @param {unknown} casting  a class's `system.casting`
 * @param {unknown} choice  the pick's `{from}`, or nothing
 * @returns {Record<string, string> | null}
 */
export function spellListOptions(casting, choice) {
  const lists = /** @type {ClassList[] | null | undefined} */ (casting) ?? [];
  if (/** @type {{from?: string} | null | undefined} */ (choice)?.from !== "spellList" || lists.length <= 1) return null;
  return Object.fromEntries(lists.map((t) => [t.key, [t.label, t.key].find(Boolean) ?? ""]));
}

/**
 * What a free pick's spell is learned for, null for a class with one list or none.
 * @param {unknown} classItem  a class, or nothing
 * @param {unknown} choice  the pick's `{from, list}`, or nothing
 * @returns {LearnedFor | null}
 */
export function learnedBy(classItem, choice) {
  const casting = /** @type {CastingClass} */ (classItem)?.system?.casting ?? [];
  return casting.length > 1 ? { casting, keys: pickedLists(classItem, choice).map((t) => t.key) } : null;
}

/**
 * The `FLAG_HELD_FOR` a spell takes once it is learned for more lists: those it was held for, then the new ones it stands
 * on. Null where that changes nothing.
 * @param {unknown} item the spell, or the held copy of it
 * @param {unknown} into  a `LearnedFor`, or nothing
 * @param {{held?: boolean}} [options] whether `item` is already on the character
 * @returns {string[] | null}
 */
export function heldForMore(item, into, { held = false } = {}) {
  const spell = /** @type {LearnedSpell} */ (item);
  const learned = /** @type {LearnedFor | null | undefined} */ (into);
  if (!learned || spell.type !== ITEM_TYPE.spell) return null;
  const read = spellRead(spell);
  const now = held ? listsHeldUnder(learned.casting, read).map((t) => t.key) : [];
  const stands = new Set(listsHeldUnder(learned.casting, { ...read, heldFor: [] }).map((t) => t.key));
  const more = learned.keys.filter((key) => stands.has(key) && !now.includes(key));
  return more.length ? [...now, ...more] : null;
}

/**
 * The items a character holds that `match` takes.
 * @param {unknown} actor
 * @param {(item: HeldCopy) => boolean} match
 * @returns {HeldCopy[]}
 */
export const heldWhere = (actor, match) => /** @type {{items: HeldCopy[]}} */ (actor).items.filter(match);

/**
 * Is there a copy, and is every one held for every list a pick is made for?
 * @param {HeldCopy[]} copies
 * @param {unknown} learned  a `LearnedFor`, or nothing
 * @returns {boolean}
 */
export const heldForAll = (copies, learned) => copies.length > 0 && copies.every((copy) => heldForMore(copy, learned, { held: true }) === null);

/**
 * What an owed pick's spell is learned for, the class read from the pick.
 * @param {unknown} pending  the pick as its flag holds it
 * @returns {Promise<LearnedFor | null>}
 */
export async function learnedByPending(pending) {
  const { classUuid, choice } = /** @type {{classUuid?: string, choice?: unknown}} */ (pending);
  const classItem = classUuid ? await fromUuid(classUuid).catch(() => null) : null;
  return learnedBy(classItem, choice);
}
