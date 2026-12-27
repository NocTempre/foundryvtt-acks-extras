// @ts-check
/**
 * Which of a class's spell lists a research project is about, for a caster with more than one: a caster who studies
 * one kind of magic and prays for another researches only what they study (RR p. 390).
 */
import { classForActor } from "../classes/registry.mjs";
import { sourceOf } from "../lib/magic-sources.mjs";
import { docOf } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { choosesRepertoire, isBookOnly, listsHeldUnder, spellRead } from "./cast-capacity.mjs";
import { INHERITED } from "./held-lists.mjs";

/**
 * @typedef {{key: string, label?: string, kind?: string, repertoire?: string, casterLevel?: string}} List a class's casting row
 * @typedef {{type?: string, system?: {lvl?: unknown, class?: string}, flags?: Record<string, object>}} SpellDoc
 * @typedef {{researcher?: string, subject?: {uuid?: string}}} Work a project
 * @typedef {{list: List, lists: List[]}} About the list a project is about, and all of its researcher's
 */

/** @type {(uuid: string | undefined) => unknown} */
const read = (uuid) => docOf(uuid);

/**
 * The lists a project's researcher casts from.
 * @param {Work | null} work
 * @returns {List[]}
 */
const castingOf = (work) => /** @type {{system?: {casting?: List[]}} | null} */ (/** @type {unknown} */ (classForActor(/** @type {never} */ (read(work?.researcher)))))?.system?.casting ?? [];

/**
 * The list a project's spell is researched for: one the caster studies, then one born with, before one they pray for. Null for a caster with
 * one list or none, and for a subject on none of them, where nothing is told apart.
 * @param {Work | null} work
 * @returns {About | null}
 */
export function listOfProject(work) {
  const lists = castingOf(work);
  const spell = lists.length > 1 ? /** @type {SpellDoc | null} */ (read(work?.subject?.uuid)) : null;
  if (spell?.type !== ITEM_TYPE.spell) return null;
  const on = /** @type {List[]} */ (listsHeldUnder(lists, { ...spellRead(spell), heldFor: [] }));
  const list = on.find((one) => choosesRepertoire(one) && one.repertoire !== "inherited") ?? on.find((one) => choosesRepertoire(one)) ?? on[0];
  return list ? { list, lists } : null;
}

/**
 * Why a caster may not take a project on: a spell of a list prayed for or born with is never researched (RR p. 390, JJ p. 383),
 * and one born with every list they cast from scribes no scroll. A list that does not say how its spells are come by bars nothing.
 * @param {Work & {kind?: string}} work
 * @param {string} itemKind  the magic kind of the item the project makes, "" for none
 * @returns {"unstudied" | "unscribed" | ""}
 */
export function barOfProject(work, itemKind) {
  const lists = castingOf(work);
  const spell = /** @type {SpellDoc | null} */ (read(work.subject?.uuid));
  const on = spell?.type === ITEM_TYPE.spell ? /** @type {List[]} */ (listsHeldUnder(lists, { ...spellRead(spell), heldFor: [] })) : [];
  const about = on.length ? on : lists;
  if (!about.length) return "";
  if (work.kind === "spell" && about.every((one) => one.repertoire && (one.repertoire === INHERITED || !choosesRepertoire(one)))) return "unstudied";
  return work.kind === "item" && itemKind === "scroll" && lists.every((one) => one.repertoire === INHERITED) ? "unscribed" : "";
}

/**
 * Whether a spell a character holds is in one list's repertoire.
 * @param {About} about
 * @param {SpellDoc} spell
 * @returns {boolean}
 */
export const inRepertoireOf = ({ list, lists }, spell) => listsHeldUnder(lists, spellRead(spell)).includes(list) && !isBookOnly(spell, list.key);

/**
 * The attribute whose bonus adds to the rituals a list's caster knows (RR p. 397, JJ p. 378).
 * @param {List} list
 * @returns {string}
 */
export function ritualScoreOf(list) {
  if (list.repertoire === "inherited") return "cha";
  return sourceOf(list).key === "divine" ? "wil" : "int";
}
