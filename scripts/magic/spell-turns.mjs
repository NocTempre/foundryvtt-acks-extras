/**
 * How many dungeon turns a spell lasts, read the way a cast reads it: the
 * imported duration shape (`durationShapeOf`) resolved at the caster level the
 * castable-spell register gives the actor (`castableSpells`), through
 * `castDuration`, and converted to the world's dungeon turns (`lib/time-unit`).
 * The party sheet's tracked-spell count reads it here, so a spell's count and
 * the cast window's agree. Foundry-free but for the lookups and the register it
 * is handed.
 */
import { castableSpells } from "../lib/spell-sources.mjs";
import { HOURS_PER_DAY, SECONDS_PER_HOUR, roundsPerTurn, turnSeconds } from "../lib/time-unit.mjs";
import { castDuration } from "./cast-duration.mjs";
import { durationShapeOf } from "./cast-spell.mjs";
import { twinLookups } from "./cast-reach.mjs";

/** The seconds one unit of each time unit `castDuration` answers in (`rounds` is read apart, from the dungeon turn's rounds); months and years have no fixed length here. */
const UNIT_SECONDS = Object.freeze({ seconds: 1, minutes: 60, hours: SECONDS_PER_HOUR, days: SECONDS_PER_HOUR * HOURS_PER_DAY });

/** A resolved duration as whole dungeon turns, or null where it is under one turn or in a unit with no fixed length. */
function wholeTurns({ value, units }) {
  const turns = units === "rounds"
    ? value / roundsPerTurn()
    : Object.hasOwn(UNIT_SECONDS, units) ? (value * UNIT_SECONDS[units]) / turnSeconds() : null;
  return turns >= 1 ? Math.floor(turns) : null;
}

/**
 * The dungeon turns `spell`, one of `actor`'s items, lasts.
 *
 * Answers `undefined` where the spell prints no duration shape (nothing was
 * imported for it, so a caller reads its own text), `null` where it has one that
 * gives no count of turns (a concentration, an instantaneous or untimed spell,
 * under one turn, months or years, a per-level shape on a caster with no
 * resolved level, a dice shape when no `roll` is given), and a whole number
 * otherwise. A dice shape is rolled by `roll(formula)`, which returns the
 * formula's total.
 *
 * @param {Actor} actor
 * @param {Item} spell
 * @param {{roll?: ((formula: string) => number)|null, call?: object}} [options]
 *   `call` is a scratch object a caller reading many of one actor's spells keeps
 *   across them, so the register and the library are read once.
 * @returns {number|null|undefined}
 */
export function spellTurns(actor, spell, { roll = null, call = {} } = {}) {
  const shape = durationShapeOf(spell, twinLookups(call));
  if (!shape?.shape) return undefined;
  const entry = (call.entries ??= castableSpells(actor)).find((e) => e.itemId && e.itemId === spell.id);
  const read = castDuration(shape, { casterLevel: entry?.casterLevel?.value, roll });
  return read.none ? null : wholeTurns(read);
}
