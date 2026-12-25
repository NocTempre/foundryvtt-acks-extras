// @ts-check
/* global game */
/**
 * The most one adventure can teach (RR p. 311): experience that stops one point short of a
 * second new level. The Rewards window fills each gain in under it, and a gain typed there stands over it.
 */
import { withXpBonus } from "../classes/xp-bonus.mjs";

/** A percentage's whole. */
const WHOLE = 100;

/** @typedef {{uuid: string}} Named */
/** @typedef {{bonus: number, source: string | null, classItem?: unknown}} Adjustment */
/** @typedef {{system?: {levelRow?: (level: number) => {xp?: number} | null | undefined}} | null | undefined} ClassItem */
/** @typedef {{type?: string, system?: {details?: {level?: unknown, xp?: {value?: unknown}}}}} Learner */

/**
 * The most a character may gain now, or null where nothing limits it: no class, or no second level left to reach.
 * @param {unknown} actor
 * @param {unknown} classItem
 * @returns {number | null}
 */
export function advanceLimit(actor, classItem) {
  const { type, system } = /** @type {Learner} */ (actor);
  if (type !== "character") return null;
  const level = Number(system?.details?.level) || 0;
  const second = Number(/** @type {ClassItem} */ (classItem)?.system?.levelRow?.(level + 2)?.xp);
  return second > 0 ? Math.max(0, second - 1 - (Number(system?.details?.xp?.value) || 0)) : null;
}

/**
 * A gain typed on the window, or null where the field is blank or holds no whole number.
 * @param {unknown} text
 * @returns {number | null}
 */
export function typedGain(text) {
  const said = typeof text === "string" ? text.replaceAll(",", "").trim() : "";
  return /^\d+$/u.test(said) ? Number(said) : null;
}

/**
 * What a member gains: the figure typed, else what the share comes to, held at the limit.
 * @param {number} worked
 * @param {unknown} row the division's row, whose actor the readers are asked about
 * @param {{limitOf: (actor: unknown) => number | null, typedOf: (actor: unknown) => number | null}} readers
 * @returns {{worked: number, xp: number, held: boolean, typed: boolean}}
 */
export function gainOf(worked, row, { limitOf, typedOf }) {
  const { actor } = /** @type {{actor: unknown}} */ (row);
  const limit = limitOf(actor);
  const typed = typedOf(actor);
  if (typed !== null) return { worked, xp: typed, held: false, typed: true };
  const held = limit !== null && worked > limit;
  return { worked, xp: held ? limit : worked, held, typed: false };
}

/**
 * What a division reads of each actor: its adjustment, its limit and the gain typed for it.
 * @param {unknown} bonuses `readBonuses`'s answer
 * @param {Record<string, string>} gains what was typed over a member's gain, by the actor's uuid
 */
export function readersOf(bonuses, gains) {
  const held = /** @type {Map<unknown, Adjustment>} */ (bonuses);
  return {
    /** @param {unknown} actor */
    bonusOf: (actor) => held.get(actor),
    /** @param {unknown} actor */
    limitOf: (actor) => advanceLimit(actor, held.get(actor)?.classItem),
    /** @param {unknown} actor */
    typedOf: (actor) => typedGain(gains[/** @type {Named} */ (actor).uuid]),
  };
}

/**
 * The Gains cell of a division's row: whose it is, what was typed, and the line saying what moved the
 * gain off what the share came to, "" where nothing did.
 * @param {unknown} row
 * @param {Record<string, string>} gains
 * @returns {{uuid: string, said: string, note: string}}
 */
export function gainCell(row, gains) {
  const { actor, worked, held, typed } = /** @type {{actor: Named} & ReturnType<typeof gainOf>} */ (row);
  const note = held || typed ? game.i18n.format(`ACKS-FORMATION.xp.${held ? "gainHeld" : "gainTyped"}`, { xp: String(worked) }) : "";
  return { uuid: actor.uuid, said: gains[actor.uuid] ?? "", note };
}

/**
 * What to hand the system so that, once it adds its own percentage, the character gains `xp` and never more.
 * @param {unknown} row a division's row
 * @returns {number}
 */
export function beforeBonus(row) {
  const { xp, bonus } = /** @type {{xp: number, bonus: number}} */ (row);
  if (bonus <= -WHOLE) return xp;
  let handed = Math.floor((xp * WHOLE) / (WHOLE + bonus));
  while (withXpBonus(handed + 1, bonus) <= xp) handed += 1;
  return handed;
}
