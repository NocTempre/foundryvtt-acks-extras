// @ts-check
/**
 * What an organisation asks of its members for the use of what it holds: dues
 * by the month, a share of what they sell, a copy of each new formula, and the
 * work it bars. Every value is the Judge's or the importer's; blank asks nothing.
 */
import { monthsBetween } from "../lib/world-time.mjs";

/** @typedef {{dues: number | null, share: number | null, copies: boolean, barred: string[]}} Terms `dues` in gp a month, `share` a percentage of profits, `barred` keys of `barredKeys` */
/** @typedef {{uuid: string, at: number}} DuesRow until what world time a member has paid */
/** @typedef {{uuid: string, name: string, isOwner?: boolean, update: (changes: object) => Promise<unknown>, system: {terms: Terms, duesPaid: DuesRow[], leaderUuid: string, hasMember: (uuid: string) => boolean}}} Order a faction, as its terms are read */

/** The barred work no spell type names: raising the dead. */
export const NECROMANCY = "necromancy";

/**
 * Whether an actor belongs to an organisation: a member, or the one who leads it.
 * @param {Order} order
 * @param {string} uuid
 */
export const belongs = ({ system }, uuid) => system.leaderUuid === uuid || system.hasMember(uuid);

/**
 * What of a piece of magic an organisation bars, "" for nothing: its spell type, or the raising of the dead by what it is or by its schools.
 * @param {Pick<Terms, "barred">} terms
 * @param {{kind: string, type: string, schools: string[]}} work
 */
export function barredWork({ barred }, { kind, type, schools }) {
  if (type !== "" && barred.includes(type)) return type;
  const raises = [kind, ...schools].some((word) => word.toLowerCase().startsWith("necroman"));
  return raises && barred.includes(NECROMANCY) ? NECROMANCY : "";
}

/**
 * What a member owes in dues: a month where nothing was ever paid, else each month begun since.
 * @param {{terms: Terms, duesPaid: DuesRow[]}} system
 * @param {string} uuid
 * @param {number} now
 * @param {(from: number, to: number) => number} [between] the months begun between two readings of the clock
 * @returns {{months: number, gp: number, at: number | null}}
 */
export function duesOwed({ terms, duesPaid }, uuid, now, between = monthsBetween) {
  const at = duesPaid.find((row) => row.uuid === uuid)?.at ?? null;
  const months = at === null ? 1 : between(at, now);
  return { months, gp: (terms.dues ?? 0) * months, at };
}
