/* global game */
/**
 * Who a monster hireling answers to. Core's roster refuses a non-character,
 * but the system's own `retainer.managerid` is the monster's one employer
 * store: `lib/actor-read.mjs` `monstersOf` reads an employer's monsters from
 * it, and `assignMonsterEmployer` is the one writer for a monster changing
 * hands.
 */
import * as adapter from "../acks-adapter.mjs";

/**
 * Put a monster hireling under `employer`: `managerid` pointed at it.
 * Idempotent: a write is made only where the stored value differs. The callers
 * announce the roster change, once for `employer` and once for each actor
 * returned in `previous`.
 * @param {Actor} monster the hireling
 * @param {Actor} employer the employer it now serves
 * @returns {Promise<{previous: Actor[]}>} the employer it served before, when that was another actor
 */
export async function assignMonsterEmployer(monster, employer) {
  const before = adapter.getRetainer(monster).managerid;
  if (before !== employer.id) await adapter.setRetainer(monster, { managerid: employer.id });
  const was = before && before !== employer.id ? game.actors.get(before) : null;
  return { previous: was ? [was] : [] };
}
