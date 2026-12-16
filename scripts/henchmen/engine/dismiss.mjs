/* global Hooks, console */
/**
 * The writes of dismissing a hireling, for every place that does it: the
 * roster, the character sheet's Hirelings tab, the follower grid and the
 * loyalty chat card. Each of those asks its own confirmation first; this is
 * what happens once it is given.
 */
import { MODULE_ID, HOOKS } from "../constants.mjs";
import * as adapter from "../acks-adapter.mjs";
import HenchmanRecord from "../data/henchman-record.mjs";
import { ACTOR_TYPE } from "../../lib/vocab.mjs";

/**
 * Dismiss `hireling` from `employer`: log the dismissal on its record, take it
 * off the roster and announce the roster change. A monster (core's roster
 * refuses it) leaves by its retainer being switched off and its manager
 * cleared; a character leaves through the system's own `delHenchman`. A null
 * `employer` (a hireling whose manager is gone) logs and ends a monster's
 * retainer, and announces nothing.
 * @param {Actor|null} employer
 * @param {Actor} hireling
 * @param {{note?: string}} [opts] the note the logged event carries
 */
export async function dismissHireling(employer, hireling, { note = "" } = {}) {
  // The record is the hireling's own document; a seat that does not own it still takes it off its own roster.
  if (hireling.isOwner) await HenchmanRecord.logEvent(hireling, { type: "dismissed", note });
  if (hireling.type === ACTOR_TYPE.monster) {
    await adapter.setRetainer(hireling, { enabled: false, managerid: "" });
  } else if (employer) {
    try {
      await adapter.delHenchman(employer, hireling.id);
    } catch (error) {
      console.warn(`${MODULE_ID} | delHenchman failed`, error);
    }
  }
  if (employer) Hooks.callAll(HOOKS.ROSTER_CHANGED, { employer });
}
