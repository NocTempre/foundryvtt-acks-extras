// @ts-check
/**
 * A subject's standing with a faction, summed from its rows.
 */
import { matchesSubject } from "./subject-logic.mjs";

/**
 * The standing a ledger holds toward a subject set: the sum of every matching
 * row's value, optionally of one source only, and of the hidden rows or the
 * shown ones only.
 * @param {unknown} rows the ledger's rows, or nothing
 * @param {unknown} subjects
 * @param {{source?: string | null, hidden?: boolean}} [only]
 * @returns {number}
 */
export function sumStanding(rows, subjects, { source = null, hidden } = {}) {
  let total = 0;
  for (const row of /** @type {({subject?: object, value?: number, source?: string, hidden?: boolean} | null)[] | null | undefined} */ (rows) ?? []) {
    if (source && row?.source !== source) continue;
    if (hidden !== undefined && Boolean(row?.hidden) !== hidden) continue;
    if (!matchesSubject(row?.subject, /** @type {*} */ (subjects))) continue;
    total += Number(row?.value) || 0;
  }
  return total;
}

/**
 * The rows of a ledger that name this subject set, in ledger order.
 * @param {unknown} rows
 * @param {unknown} subjects
 * @param {{source?: string|null}} [options]
 * @returns {unknown[]}
 */
export function rowsFor(rows, subjects, { source = null } = {}) {
  return /** @type {*} */ (rows ?? []).filter((/** @type {*} */ row) => (!source || row?.source === source) && matchesSubject(row?.subject, /** @type {*} */ (subjects)));
}

/**
 * Does a ledger hold a `wanted` row for anyone in this subject set?
 * @param {*} rows
 * @param {*} subjects
 */
export function isWanted(rows, subjects) {
  return (rows ?? []).some((/** @type {*} */ row) => row?.source === "wanted" && matchesSubject(row?.subject, subjects));
}

/**
 * Does a roster hold this actor on a row concealed from players? The reader's
 * test for a membership: a faction whose row for the actor is hidden is not
 * named, in a label or a figure, to anyone who cannot read the row.
 * @param {object[]} members stored roster rows, model-backed or plain
 * @param {string} uuid the actor's uuid
 * @returns {boolean} false for an actor the roster does not hold at all
 */
export function isConcealedMember(members, uuid) {
  if (!uuid) return false;
  return (members ?? []).some((/** @type {*} */ m) => {
    const row = m?.toObject?.() ?? m;
    return row?.uuid === uuid && Boolean(row.hidden);
  });
}
