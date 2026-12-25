// @ts-check
/* global foundry */
/**
 * The repertoire a prayerful caster holds: every spell on the class's own list
 * at each spell level the caster has a slot at (RR ch. 5, p. 180). The list is
 * the class document's (its Casting tab), so another deity's is made by editing
 * it, and each spell granted is an item the sheet can drop or add to.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { findByRefAsync } from "./registry.mjs";
import { heldCopies, heldForMore, ownsPick } from "./grants.mjs";
import { slotRowAt } from "./casting.mjs";
import { foldKey, listedLevel } from "../magic/spell-logic.mjs";
import { levelUnder } from "../magic/spell-names.mjs";
import { FLAG_HELD_FOR, FLAG_SPELL } from "../magic/constants.mjs";
import { SLOT_LEVELS } from "../magic/repertoire.mjs";
import { unattendedOperation } from "../lib/constants.mjs";
import { stripForCopy } from "../lib/doc-copy.mjs";
import { makeLoc } from "../lib/util.mjs";

const loc = makeLoc(LANG_PREFIX);

/** @typedef {{key: string, label: string, repertoire?: string, spellList?: string[], spellLevels?: {ref: string, level: number}[], slots?: ({atLevel: number} & Record<string, number|null>)[]}} Tradition  A class's casting row, as this file reads it. */
/** @typedef {{system?: {casting?: Tradition[]}}} CastingClass  A class Item, as this file reads it. */
/** @typedef {{name?: string, type?: string, flags?: Record<string, Record<string, unknown>>, system?: {lvl?: string|number}, toObject: () => Record<string, unknown> & {flags?: Record<string, Record<string, unknown>>}}} SpellDoc  A library spell. */
/** @typedef {{ref: string, source: SpellDoc, level: number, learned: import("./learned-lists.mjs").LearnedFor|null}} ListedSpell  A spell on a class's list, with its level under that list and the lists it is prayed for. */
/** @typedef {{items: import("./learned-lists.mjs").HeldCopy[], createEmbeddedDocuments: (type: string, data: object[], operation?: object) => Promise<unknown>, updateEmbeddedDocuments: (type: string, data: object[]) => Promise<unknown>}} Caster  The character, as this file reads it. */

/**
 * @typedef {object} OwedRepertoire
 * @property {ListedSpell[]} spells  the listed spells the character does not hold for that list, by level then name
 * @property {string[]} unlisted  the traditions that cast at an opened level and have no list
 * @property {number} missing  how many listed references no document in this world answers
 */

/**
 * The spell levels a tradition has a slot at, at class `level`; none for a null level.
 * @param {Tradition} tradition
 * @param {number|null} level
 * @returns {number[]}
 */
function castableLevels(tradition, level) {
  const row = level === null ? null : /** @type {Record<string, number|null>|null} */ (/** @type {unknown} */ (slotRowAt(tradition, level)));
  return row ? SLOT_LEVELS.filter((n) => (row[`s${n}`] ?? 0) > 0) : [];
}

/**
 * The level a spell holds under the tradition: the list's own, else the spell's.
 * @param {Tradition} tradition
 * @param {string} ref
 * @param {SpellDoc} source
 * @returns {number|null}
 */
function levelOn(tradition, ref, source) {
  const keys = new Set([foldKey(tradition.key), foldKey(tradition.label)].filter(Boolean));
  return listedLevel(tradition, ref) ?? levelUnder(source.flags?.[MODULE_ID]?.[FLAG_SPELL], source.system?.lvl, keys);
}

/**
 * Owe one listed spell, where it stands at an opened level and is not held for this list.
 * @param {OwedRepertoire} owed
 * @param {Caster} actor
 * @param {{tradition: Tradition, ref: string, source: SpellDoc|null, opened: number[], learned: ListedSpell["learned"]}} listed
 */
function owe(owed, actor, { tradition, ref, source, opened, learned }) {
  if (!source) {
    owed.missing++;
    return;
  }
  const at = levelOn(tradition, ref, source);
  if (at === null || !opened.includes(at)) return;
  const row = /** @type {import("../lib/library.mjs").LibraryRow} */ (/** @type {unknown} */ (source));
  const twin = owed.spells.find((spell) => spell.ref === ref);
  if (twin) twin.learned?.keys.push(tradition.key);
  else if (!ownsPick(actor, ref, learned, row)) owed.spells.push({ ref, source, level: at, learned });
}

/**
 * What a character holding `level` in the class is owed of its order
 * repertoires. With `above`, only the spell levels that open between that class
 * level and `level`, so a climb never returns a spell dropped from a lower one.
 * @param {unknown} character  a `Caster`; the class code that calls this is untyped
 * @param {unknown} classDoc  a `CastingClass`, or nothing
 * @param {number} level
 * @param {{above?: number|null}} [options]
 * @returns {Promise<OwedRepertoire>}
 */
export async function owedRepertoire(character, classDoc, level, { above = null } = {}) {
  const actor = /** @type {Caster} */ (character);
  const classItem = /** @type {CastingClass|null|undefined} */ (classDoc);
  /** @type {OwedRepertoire} */
  const owed = { spells: [], unlisted: [], missing: 0 };
  const casting = classItem?.system?.casting ?? [];
  for (const tradition of casting) {
    if (tradition.repertoire !== "order") continue;
    const before = castableLevels(tradition, above);
    const opened = castableLevels(tradition, level).filter((n) => !before.includes(n));
    if (!opened.length) continue;
    const refs = [...new Set(tradition.spellList)].filter(Boolean);
    if (!tradition.spellList?.length) owed.unlisted.push(tradition.label || tradition.key);
    const learned = casting.length > 1 ? { casting, keys: [tradition.key] } : null;
    const listed = await Promise.all(refs.map(async (ref) => ({ ref, source: /** @type {SpellDoc|null} */ (await findByRefAsync(ref)) })));
    for (const { ref, source } of listed) owe(owed, actor, { tradition, ref, source, opened, learned });
  }
  owed.spells.sort((a, b) => a.level - b.level || nameOf(a).localeCompare(nameOf(b)));
  return owed;
}

/**
 * @param {ListedSpell} spell
 * @returns {string}
 */
const nameOf = (spell) => spell.source.name ?? "";

/**
 * Put an owed repertoire on the character: the new spells in one create, and one held for another list held for this too.
 * @param {unknown} character  a `Caster`
 * @param {OwedRepertoire} owed
 * @param {{unattended?: boolean}} [options]
 * @returns {Promise<void>}
 */
export async function grantRepertoire(character, owed, { unattended = false } = {}) {
  if (!owed.spells.length) return;
  const actor = /** @type {Caster} */ (character);
  /** @type {object[]} */
  const data = [];
  /** @type {object[]} */
  const updates = [];
  for (const { ref, source, learned } of owed.spells) {
    const [held] = heldCopies(actor, ref, /** @type {import("../lib/library.mjs").LibraryRow} */ (/** @type {unknown} */ (source)));
    const heldFor = heldForMore(held ?? source, learned, { held: Boolean(held) });
    if (held) {
      updates.push({ _id: held.id, [`flags.${MODULE_ID}.${FLAG_HELD_FOR}`]: heldFor });
      continue;
    }
    const copy = stripForCopy(source.toObject());
    copy.flags = { ...copy.flags, [MODULE_ID]: { ...copy.flags?.[MODULE_ID], grantedFrom: ref, ...(heldFor ? { [FLAG_HELD_FOR]: heldFor } : {}) } };
    data.push(copy);
  }
  if (data.length) await actor.createEmbeddedDocuments("Item", data, unattendedOperation(unattended));
  if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);
}

/**
 * An owed repertoire as paragraphs for a chat card or a dialog: the spells by
 * level, then what could not be granted and where to set it. Empty for nothing.
 * @param {OwedRepertoire} owed
 * @returns {string}
 */
export function repertoireHtml(owed) {
  const esc = foundry.utils.escapeHTML;
  const lines = [...new Set(owed.spells.map((s) => s.level))].map((level) => {
    const names = owed.spells.filter((s) => s.level === level).map(nameOf);
    return `<p><em>${loc("repertoire.granted", { level })}</em> ${esc(names.join(", "))}</p>`;
  });
  for (const list of owed.unlisted) lines.push(`<p><em>${esc(loc("repertoire.unlisted", { list }))}</em></p>`);
  if (owed.missing) lines.push(`<p><em>${loc("repertoire.missing", { count: owed.missing })}</em></p>`);
  return lines.join("");
}
