// @ts-check
/* global game */
/**
 * A character's healing rate, read from one place in one order (RR ch. 6,
 * Healing). A figure with more than one source answers hand-set first, then
 * imported, then the system's, and is null when none holds one:
 *
 * 1. `typed`: the actor flag `acks-extras` / `healRate`, a Judge's or player's
 *    own entry (a dice expression or a positive whole number). A control that
 *    writes it belongs to the character sheet; the reader honours it wherever
 *    it was written.
 * 2. `imported`: the `survival` document's `healing.restDay`, as registered or
 *    as a Judge's override of it.
 * 3. `system`: core's `system.hp.bhr`, which only a character is read for.
 *
 * With the system's Base Healing Rate setting on, a character heals in
 * proportion to its hit points (JJ 401): core works the figure out from its
 * maximum, and that figure goes before the imported one.
 *
 * Every reader of a healing die (the day of rest, the character sheet's
 * recovery row and its roll, the PDF export) goes through `healRate`.
 * Foundry-free: an actor is read through `getFlag` and `system` only.
 */
import { MODULE_ID } from "./constants.mjs";
import { SURVIVAL_DOC, isDiceExpression, survivalTable } from "./survival.mjs";
import { citeOf, peeking } from "./tables.mjs";
import { numOrNull } from "./util.mjs";

/** The actor flag holding a hand-typed healing rate. */
export const HEAL_RATE_FLAG = "healRate";

/** @typedef {{type?: string, system?: {hp?: {bhr?: unknown}}, getFlag?: (scope: string, key: string) => unknown}} HealingActor */

/**
 * A dice expression as the Roll formula it rolls, or null.
 * @param {unknown} raw
 * @returns {string | null}
 */
const dieOf = (raw) => (isDiceExpression(raw) ? raw.replaceAll(/\s+/gu, "") : null);

/**
 * The die a day of rest recovers, as the Roll formula it rolls: a die as
 * registered, or a flat figure above zero. Null with nothing registered.
 * @returns {string | null}
 */
export function restDie() {
  // Read by the character sheet's frame, which has no entry to load the survival tables at: it reads what is held and the load starts.
  const raw = /** @type {{restDay?: unknown} | null} */ (peeking(() => survivalTable("healing")))?.restDay;
  const die = dieOf(raw);
  if (die) return die;
  const flat = numOrNull(raw);
  return flat != null && flat > 0 ? String(flat) : null;
}

/**
 * A hand-typed rate as the Roll formula it rolls: a dice expression or a
 * positive whole number, else null. The test a control writing the flag
 * applies before it stores a value, so what is stored is what is read.
 * @param {unknown} raw
 * @returns {string | null}
 */
export function typedRate(raw) {
  const die = dieOf(raw);
  if (die) return die;
  const flat = numOrNull(raw);
  return flat != null && Number.isInteger(flat) && flat > 0 ? String(flat) : null;
}

/**
 * The hand-typed rate on an actor, or null.
 * @param {HealingActor | null | undefined} actor
 * @returns {string | null}
 */
const typedDie = (actor) => typedRate(actor?.getFlag?.(MODULE_ID, HEAL_RATE_FLAG));

/**
 * Whether the system works a character's rate out from its maximum hit points; false where the setting cannot be read.
 * @returns {boolean}
 */
export function ratesByHitPoints() {
  try {
    return /** @type {{get: (scope: string, key: string) => unknown}} */ (game.settings).get("acks", "bhr") === true;
  } catch {
    return false;
  }
}

/**
 * The healing rate this actor rolls, with where it came from.
 *
 * @param {HealingActor | null | undefined} actor
 * @returns {{die: string, source: "typed"|"imported"|"system"}|null}
 *   the Roll formula and its source, or null when none of the three holds one
 */
export function healRate(actor) {
  const typed = typedDie(actor);
  if (typed) return { die: typed, source: "typed" };
  const system = actor?.type === "character" ? dieOf(actor.system?.hp?.bhr) : null;
  if (system && ratesByHitPoints()) return { die: system, source: "system" };
  const imported = restDie();
  if (imported) return { die: imported, source: "imported" };
  return system ? { die: system, source: "system" } : null;
}

/** The page the imported rest die was read from, or null when a Judge set it by hand or nothing is registered. */
export const restDieCite = () => citeOf(SURVIVAL_DOC, "healing");
