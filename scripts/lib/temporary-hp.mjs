// @ts-check
/**
 * Temporary hit points (RR p. 250): what a creature carries of them and the
 * writes that spend, set and put them back. They are the stacks of the effects
 * that hold `STATUS_TEMPORARY`, one effect per source, so a spell's own record
 * ends its share and leaves another's. An effect spent to nothing stays at zero
 * until its source ends. `hp.mjs` spends them before the real ones.
 */
import { MODULE_ID, STATUS_TEMPORARY } from "./constants.mjs";
import { STACKS_FLAG } from "./conditions.mjs";

/** @typedef {{id: string, points: number}} TemporaryRow  one effect's share */

/**
 * The flag an effect of temporary hit points records its share in, as a document's `flags`.
 * @param {number} points
 * @returns {Record<string, Record<string, number>>}
 */
export const temporaryFlags = (points) => ({ [MODULE_ID]: { [STACKS_FLAG]: points } });

/**
 * The count an effect records, or 1 where it records none.
 * @param {{flags: object}} effect
 * @returns {number}
 */
function countOf(effect) {
  const flags = /** @type {Record<string, Record<string, unknown> | undefined>} */ (effect.flags);
  const said = Number(flags[MODULE_ID]?.[STACKS_FLAG]);
  return Number.isFinite(said) ? said : 1;
}

/**
 * Each effect's share, in the order the creature holds them. An effect that records no count, one switched on by hand, is 1.
 * @param {Actor.Implementation | null | undefined} actor
 * @returns {TemporaryRow[]}
 */
export function temporaryRows(actor) {
  return Array.from(actor?.effects ?? [])
    .filter((e) => !e.disabled && e.statuses.has(STATUS_TEMPORARY))
    .map((e) => ({ id: e.id, points: Math.max(0, Math.floor(countOf(e))) }));
}

/**
 * What the creature carries of temporary hit points, from every source.
 * @param {Actor.Implementation | null | undefined} actor
 * @returns {number}
 */
export const temporaryOf = (actor) => temporaryRows(actor).reduce((sum, { points }) => sum + points, 0);

/**
 * The shares that leave `total`: a fall is taken from each in turn, a rise goes to the last.
 * @param {TemporaryRow[]} rows
 * @param {number} total
 * @returns {TemporaryRow[]}
 */
function sharesFor(rows, total) {
  let change = Math.max(0, total) - rows.reduce((sum, { points }) => sum + points, 0);
  return rows.map(({ id, points }, at) => {
    const share = change > 0 && at < rows.length - 1 ? 0 : Math.max(change, -points);
    change -= share;
    return { id, points: points + share };
  });
}

/**
 * Write each effect's share; an effect gone since is passed over.
 * @param {Actor.Implementation} actor
 * @param {TemporaryRow[]} rows
 * @returns {Promise<void>}
 */
export async function writeTemporary(actor, rows) {
  const now = new Map(temporaryRows(actor).map(({ id, points }) => [id, points]));
  const updates = rows.filter(({ id, points }) => now.has(id) && now.get(id) !== points).map(({ id, points }) => ({ _id: id, flags: temporaryFlags(points) }));
  if (updates.length) await actor.updateEmbeddedDocuments("ActiveEffect", updates);
}

/**
 * Put the creature at `total` temporary hit points. With no effect to hold them, the condition is switched on.
 * @param {Actor.Implementation} actor
 * @param {number} total
 * @returns {Promise<void>}
 */
export async function setTemporary(actor, total) {
  if (total > 0 && !temporaryRows(actor).length) await actor.toggleStatusEffect(STATUS_TEMPORARY, { active: true });
  await writeTemporary(actor, sharesFor(temporaryRows(actor), total));
}
