// @ts-check
/**
 * The body's night: fatigue as a ladder walked a day at a time, and what makes
 * a night's rest restful (RR 277-279).
 *
 * Beside [survival.mjs](./survival.mjs), for the same reason: a besieged
 * garrison tires, and so does a party on the road, so the ladder is not the
 * marching order's. Pure, no Foundry globals; the caller owns the dice (the
 * armoured sleeper's throw is passed in) and the writes.
 *
 * What ships is the SHAPE: which things tire a body (a forced march, nights
 * without restful sleep, a run of days of activity), that a labourer is exempt
 * from the last and nobody from the first, that a fatigued body only recovers
 * on a dedicated rest day that is also restful, and that Endurance buys more
 * nights without. Every day count, every allowance and every per-stone figure
 * arrives through the registered `survival` document (`fatigue` and `sleep`
 * tables). A figure nobody imported means its trigger cannot fire, and the
 * step says so in `unpriced` rather than tiring a body on invented timing.
 */
import { numOrNull } from "./util.mjs";
import { survivalTable } from "./survival.mjs";

/** The `survival` document's table of fatigue thresholds. */
export const FATIGUE_TABLE = "fatigue";

/** The `survival` document's table of sleeping-in-armour figures. */
export const SLEEP_TABLE = "sleep";

/** @typedef {{activityDays: number, sleeplessDays: number, forcedDays: number}} FatigueState */

/**
 * @param {string} table
 * @param {string} key
 * @returns {number | null}
 */
const figure = (table, key) => numOrNull(/** @type {Record<string, unknown> | null} */ (survivalTable(table))?.[key]);

/**
 * @param {unknown} v
 * @returns {number}
 */
const wholeDays = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : 0);

/**
 * A rested body: no days of activity, no sleepless nights and no forced marches behind it.
 * @returns {FatigueState}
 */
export function freshFatigue() {
  return { activityDays: 0, sleeplessDays: 0, forcedDays: 0 };
}

/**
 * Normalize whatever a record holds.
 * @param {Partial<Record<keyof FatigueState, unknown>> | null | undefined} state
 * @returns {FatigueState}
 */
export function fatigueOf(state) {
  const s = state ?? {};
  return {
    activityDays: wholeDays(s.activityDays),
    sleeplessDays: wholeDays(s.sleeplessDays),
    forcedDays: wholeDays(s.forcedDays),
  };
}

/**
 * The extra nights a body may go without restful sleep.
 *
 * Zero without Endurance. With it, the imported base, plus the imported rate
 * per point of Constitution bonus, plus the imported extra for a body that is
 * also a labourer. Null when the base itself is unimported: Endurance then buys
 * nothing the module can state, and a caller treats null as zero.
 * @param {{endurance?: boolean, labor?: boolean, conBonus?: number}} [who]
 * @returns {number | null}
 */
export function enduranceAllowance({ endurance = false, labor = false, conBonus = 0 } = {}) {
  if (!endurance) return 0;
  const base = figure(FATIGUE_TABLE, "enduranceDays");
  if (base == null) return null;
  const perPoint = figure(FATIGUE_TABLE, "endurancePerConPoint") ?? 0;
  const laborExtra = labor ? figure(FATIGUE_TABLE, "enduranceLaborExtra") ?? 0 : 0;
  return base + perPoint * Math.max(0, conBonus || 0) + laborExtra;
}

/**
 * The throw a sleeper in armour makes: restful only when the roll is over the
 * armour's weight in stone. Pure; the caller rolls the die. `auto` is the
 * general rule's verdict on the natural die (`lib/throws.mjs` `autoVerdict`,
 * read for a sleeper no proficiency governs, so only the failing edge speaks):
 * a boolean decides the night whatever the roll, null leaves it to the roll.
 * @param {{stone?: number, roll?: number, auto?: boolean | null}} [throwOf]
 * @returns {{restful: boolean, stone: number, roll: number}}
 */
export function armourSleepThrow({ stone = 0, roll = 0, auto = null } = {}) {
  return { restful: auto ?? roll > stone, stone, roll };
}

/**
 * Rounds a body needs to put its armour back on, from the imported rounds per
 * stone. Whole rounds, rounded up. Null when unimported.
 * @param {unknown} stone
 * @returns {number | null}
 */
export function donRounds(stone) {
  const per = figure(SLEEP_TABLE, "donRoundsPerStone");
  if (per == null) return null;
  return Math.ceil(per * Math.max(0, Number(stone) || 0));
}

/**
 * Was the night restful, and if not, every reason why.
 *
 * Reasons, in the order they are tested: `noSleep` (the night was not slept),
 * `cold` (the sky asks for a heat source, clothing, or both, and the body had
 * less), `armour` (it slept in its kit and the throw did not clear its weight).
 *
 * @param {object} opts
 * @param {boolean} [opts.noSleep]  the body went without sleep
 * @param {{fire?: boolean, clothing?: boolean, both?: boolean}|null} [opts.rest]
 *   what the day's weather asks of a night (`weatherEffects(...).rest`)
 * @param {boolean} [opts.atHeatSource]  the body was at a fire
 * @param {boolean} [opts.sheltered]  the body carries clothing for the cold
 * @param {{stone?: number, roll?: number, auto?: boolean|null}|null} [opts.armour]
 *   the throw of a sleeper who kept their kit on (`armourSleepThrow`)
 * @returns {{restful: boolean, reasons: string[]}}
 */
export function restfulNight({
  noSleep = false,
  rest = null,
  atHeatSource = false,
  sheltered = false,
  armour = null,
} = {}) {
  /** @type {string[]} */
  const reasons = [];
  if (noSleep) reasons.push("noSleep");
  if (rest) {
    if (rest.both) {
      if (!(atHeatSource && sheltered)) reasons.push("cold");
    } else {
      const options = [rest.fire && atHeatSource, rest.clothing && sheltered];
      const asked = Boolean(rest.fire) || Boolean(rest.clothing);
      if (asked && !options.some(Boolean)) reasons.push("cold");
    }
  }
  if (armour && !armourSleepThrow(armour).restful) reasons.push("armour");
  return { restful: reasons.length === 0, reasons };
}

/**
 * One day passes and the night closes. Returns the body's next ladder state,
 * the fatigue stacks it now carries and why they moved.
 *
 * `dayKind` is the day's kind (`march`, `camp`, `forced`). A dedicated rest day
 * is a `camp` day with no forced march; any other day counts as activity, but
 * one that is not `strenuous` neither adds to the days of it nor rests them.
 *
 * Triggers, each a reason: `forcedMarch` (consecutive days of forced march
 * reach the imported count; nobody is exempt), `sleepless` (nights without
 * restful sleep reach the imported count plus the body's Endurance allowance),
 * `run` (days of activity reach the imported count; a labourer is exempt). A
 * fatigued body gains a stack on every day it stays fatigued, and the
 * condition ends only on a dedicated rest day with a restful night.
 *
 * @param {Partial<Record<keyof FatigueState, unknown>> | null | undefined} state
 * @param {{dayKind?: string, restful?: boolean, forcedMarch?: boolean, strenuous?: boolean, labor?: boolean, allowance?: number | null, stacks?: number}} [night]
 * @returns {{state: {activityDays: number, sleeplessDays: number, forcedDays: number}, stacks: number,
 *   reasons: string[], unpriced: boolean}} `reasons` also carries `rested` when
 *   the condition ended and `lingers` when a fatigued body stayed so with no
 *   fresh trigger. `unpriced` is true when none of the three thresholds is imported.
 */
export function fatigueStep(state, {
  dayKind = "march",
  restful = true,
  forcedMarch = false,
  strenuous = true,
  labor = false,
  allowance = 0,
  stacks = 0,
} = {}) {
  const held = wholeDays(stacks);
  const restDay = dayKind === "camp" && !forcedMarch;
  const next = nextLadder(fatigueOf(state), { restDay, restful, forcedMarch, strenuous });
  const { triggers, unpriced } = firedTriggers(next, { labor, extra: numOrNull(allowance) ?? 0 });

  const { count, ended } = ladderCount(held, triggers.length, restDay && restful);
  const reasons = [...triggers];
  if (ended) reasons.push("rested");
  else if (held > 0 && count > 0 && !triggers.length) reasons.push("lingers");

  return { state: next, stacks: count, reasons, unpriced };
}

/**
 * The ladder after one more day: each counter grows or resets by what the day was.
 * @param {FatigueState} prior
 * @param {{restDay: boolean, restful: boolean, forcedMarch: boolean, strenuous: boolean}} day
 * @returns {FatigueState}
 */
function nextLadder(prior, { restDay, restful, forcedMarch, strenuous }) {
  return {
    activityDays: restDay ? 0 : prior.activityDays + Number(strenuous),
    sleeplessDays: restful ? 0 : prior.sleeplessDays + 1,
    forcedDays: forcedMarch ? prior.forcedDays + 1 : 0,
  };
}

/**
 * The triggers the ladder has reached against the imported counts, and whether none of the three counts is imported.
 * @param {FatigueState} next
 * @param {{labor: boolean, extra: number}} body
 * @returns {{triggers: string[], unpriced: boolean}}
 */
function firedTriggers(next, { labor, extra }) {
  const forcedAt = figure(FATIGUE_TABLE, "forcedMarchDays");
  const sleeplessAt = figure(FATIGUE_TABLE, "sleeplessDays");
  const activityAt = figure(FATIGUE_TABLE, "activityDays");
  /** @type {string[]} */
  const triggers = [];
  if (forcedAt != null && next.forcedDays >= forcedAt) triggers.push("forcedMarch");
  if (sleeplessAt != null && next.sleeplessDays >= sleeplessAt + extra) triggers.push("sleepless");
  if (!labor && activityAt != null && next.activityDays >= activityAt) triggers.push("run");
  return { triggers, unpriced: forcedAt == null && sleeplessAt == null && activityAt == null };
}

/**
 * The stacks held after a night: none when the condition ends, one more when a
 * trigger fires or a fatigued body stays so. `ended` is true when a held stack was cleared.
 * @param {number} held
 * @param {number} triggerCount
 * @param {boolean} ends
 * @returns {{count: number, ended: boolean}}
 */
function ladderCount(held, triggerCount, ends) {
  if (ends) return { count: 0, ended: held > 0 };
  if (held > 0 || triggerCount > 0) return { count: held + 1, ended: false };
  return { count: 0, ended: false };
}
