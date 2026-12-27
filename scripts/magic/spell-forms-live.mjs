// @ts-check
/**
 * Which forms of a reversible spell a caster knows, read from the world (RR p. 183, JJ p. 378): the mark on the spell,
 * and its reverse held as a spell of its own.
 */
import { classForActor } from "../classes/registry.mjs";
import { automationOn } from "../lib/automations.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { cookbookId } from "../lib/library.mjs";
import { foldName } from "../lib/spell-sources.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { FLAG_SPELL } from "./constants.mjs";
import { choosesRepertoire, isBookOnly, listsHeldUnder, spellRead } from "./cast-capacity.mjs";
import { castFormsOf, formMarks, formUnder, isReversible } from "./spell-forms.mjs";

/** @typedef {{uuid: string, isOwner: boolean, items: Iterable<Held> & {has: (id: string) => boolean}, getFlag: (scope: string, key: string) => unknown, update: (changes: object) => Promise<unknown>, updateEmbeddedDocuments: (type: string, changes: object[]) => Promise<unknown>}} Caster */
/** @typedef {{id: string, uuid: string, name: string, type: string, img: string, system: {lvl?: number | string, class?: string}, flags: Record<string, Record<string, unknown>>, _stats?: {compendiumSource?: string | null}, parent: Caster | null, update: (changes: object) => Promise<unknown>, testUserPermission: (user: unknown, level: string) => boolean}} Held an item, as these readers see it */
/** @typedef {{key: string, label?: string, repertoire?: string}} CastingList */

/** A caster's spells. */
export const spellsIn = (/** @type {Caster} */ actor) => [...actor.items].filter((item) => item.type === ITEM_TYPE.spell);
/** The casting rows of an actor's class. */
export const castingOf = (/** @type {Caster} */ actor) => /** @type {CastingList[]} */ (/** @type {{system?: {casting?: unknown}} | null} */ (/** @type {unknown} */ (classForActor(/** @type {never} */ (actor))))?.system?.casting ?? []);
/** `spellRead`, for a spell as these readers see it. */
export const readOf = /** @type {(spell: Held) => {extras: object}} */ (/** @type {unknown} */ (spellRead));

/** What is known of a reversible spell in the repertoire of a list that chooses one; "" for any other. */
export const formOn = (/** @type {Held} */ spell, /** @type {CastingList | null} */ list) => (list && choosesRepertoire(list) && isReversible(spell) && !isBookOnly(/** @type {never} */ (spell), list.key) ? formUnder(formMarks(spell), list.key) : "");

/** Whether one spell is stated to be the reverse of another. */
function isReverseOf(/** @type {Held} */ one, /** @type {Held} */ other) {
  const { reverseOf } = /** @type {{reverseOf?: {uuid?: string | null, cookbookId?: string, name?: string}}} */ (one.flags[MODULE_ID]?.[FLAG_SPELL] ?? {});
  const { reversedName = "" } = /** @type {{reversedName?: string}} */ (other.flags[MODULE_ID]?.[FLAG_SPELL] ?? {});
  const isSame = (/** @type {string | null | undefined} */ a, /** @type {string | null | undefined} */ b) => Boolean(a) && a === b;
  return isSame(foldName(reversedName), foldName(one.name)) || isSame(foldName(reverseOf?.name ?? ""), foldName(other.name))
    || isSame(reverseOf?.uuid, other.uuid) || isSame(reverseOf?.uuid, other._stats?.compendiumSource)
    || isSame(reverseOf?.cookbookId, cookbookId(/** @type {never} */ (other)));
}

/** The forms of a spell that other spells of a list's repertoire are, its reverse held as a spell of its own among them. */
function formsApart(/** @type {Held} */ spell, /** @type {Held[]} */ others, /** @type {CastingList} */ list, /** @type {CastingList[]} */ casting) {
  const isIn = (/** @type {Held} */ one) => /** @type {CastingList[]} */ (listsHeldUnder(casting, readOf(one))).some(({ key }) => key === list.key) && !isBookOnly(/** @type {never} */ (one), list.key);
  return others
    .filter((one) => one.id !== spell.id && (isReverseOf(one, spell) || isReverseOf(spell, one)) && isIn(one))
    .flatMap((one) => castFormsOf(formOn(one, list) || "normal"))
    .map((form) => (form === "normal" ? "reversed" : "normal"));
}

/**
 * The forms of a spell its caster knows on the list it is cast through, where each counts as a spell (RR p. 183). A form
 * held as a spell of its own is known too. Null where nothing is told apart: a prayed list, a spell with no reverse, or the switch off.
 * @param {unknown} doc  the spell cast
 * @param {CastingList | null} [list]
 * @returns {import("./spell-forms.mjs").CastForm[] | null}
 */
export function formsKnown(doc, list = null) {
  const spell = /** @type {Held} */ (doc);
  const form = formOn(spell, list);
  if (!form || !list || !spell.parent || !automationOn("automateReversedForms")) return null;
  const known = new Set([...castFormsOf(form), ...formsApart(spell, spellsIn(spell.parent), list, castingOf(spell.parent))]);
  return castFormsOf("both").filter((one) => known.has(one));
}

/**
 * By spell and list, the forms an earlier spell of the repertoire already counts, so that a reverse held as a spell of
 * its own is counted once.
 * @param {unknown} holder
 * @returns {(spell: unknown) => Record<string, import("./spell-forms.mjs").CastForm[]>}
 */
export function formsRepeated(holder) {
  const actor = /** @type {Caster} */ (holder);
  const casting = castingOf(actor);
  const spells = spellsIn(actor);
  return (doc) => {
    const spell = /** @type {Held} */ (doc);
    const earlier = spells.slice(0, spells.findIndex((one) => one.id === spell.id));
    return Object.fromEntries(casting.filter((list) => choosesRepertoire(list)).map((list) => [list.key, formsApart(spell, earlier, list, casting)]));
  };
}
