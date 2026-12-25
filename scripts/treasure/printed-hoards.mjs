// @ts-check
/**
 * The hoards a creature's own sheet asks for: its treasure type, how many
 * hoards of it, and the further types its line lists beside it. Foundry-free.
 */

import { letterOf } from "./search-logic.mjs";

/** @typedef {{letter: string|null, hoards: number}} HoardRow */
/** @typedef {{type?: unknown, hoards?: unknown, note?: unknown}} SheetHoard */
/** @typedef {{id: string, name: string, system?: {details?: {treasure?: SheetHoard}}, flags?: {[scope: string]: {extras?: {treasure?: SheetHoard & {others?: SheetHoard[]}}}}}} SheetActor */

/** @type {(value: unknown) => number} Whole hoards to deal: a part of a hoard is dealt whole, for the Judge to cut down in the pot. */
const wholeHoards = (value) => Math.max(1, Math.ceil(Number(value) || 1));

/**
 * What a deal lists for one creature. A further type that states a condition is
 * left for the Judge to add by hand.
 * @param {SheetActor|null|undefined} actor
 * @returns {HoardRow & {others: HoardRow[]}}
 */
export function sheetHoards(actor) {
  const held = actor?.flags?.["acks-extras"]?.extras?.treasure ?? {};
  const others = (Array.isArray(held.others) ? held.others : []).filter((row) => !row.note && letterOf(row.type));
  return {
    letter: letterOf(actor?.system?.details?.treasure?.type),
    hoards: wholeHoards(held.hoards),
    others: others.map((row) => ({ letter: letterOf(row.type), hoards: wholeHoards(row.hoards) })),
  };
}

/**
 * The deal rows of a creature's further types. A row is named for its type and
 * stands on no actor, so it never folds into the creature's first row.
 * @param {string} name the creature's name
 * @param {HoardRow[]|undefined} others
 * @returns {{actorId: null, name: string, count: number, letter: string|null, hoards: number}[]}
 */
export const otherRows = (name, others) => (others ?? []).map((row) => ({ actorId: null, name: `${name} (${row.letter})`, count: 1, letter: row.letter, hoards: row.hoards }));

/**
 * One creature as a group of a deal (`deal-logic.mjs` `monsterRows`).
 * @param {unknown} creature its Actor
 * @returns {{actorId: string, name: string, count: number, others: HoardRow[]} & HoardRow}
 */
export function dealGroup(creature) {
  const actor = /** @type {SheetActor} */ (creature);
  return { actorId: actor.id, name: actor.name, count: 1, ...sheetHoards(actor) };
}

/**
 * Every deal row one creature's sheet asks for: its own type's, then its further types'.
 * @param {unknown} creature its Actor
 * @returns {{actorId: string|null, name: string, letter: string|null, hoards: number}[]}
 */
export function dealRows(creature) {
  const { others, count: _count, ...own } = dealGroup(creature);
  return [own, ...otherRows(own.name, others)];
}
