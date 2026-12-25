// @ts-check
/* global Hooks, Roll */
/**
 * The delve's encounter throw at a place whose table keeps itself
 * (`location/unrest/`): the figures it throws on, and the throw.
 */
import { throwEncounter } from "../location/unrest/acts.mjs";
import { keptTable, placeKeeping } from "../location/unrest/store.mjs";
import { ENCOUNTER_DRAWN } from "./constants.mjs";
import { encounterUse } from "./encounter-use.mjs";

/** @typedef {import("../location/unrest/fields.mjs").UnrestPlace} UnrestPlace */
/** @typedef {{layers: import("./encounter-use.mjs").Layer[], fields: {encounterEvery?: number | null}}} Zones */
/** @typedef {{every: number | null, everyFrom: string | null, distance: string | null, entryOnly: boolean}} Cadence what the zones, the settings and the import state */

/**
 * What a delve throws on where a place keeps its table, null where none does: every throw lands
 * on a row, met or empty, and the place's own interval gives way to a zone's.
 * @param {unknown} formation
 * @param {unknown} zones `delveZones`'s answer
 * @param {Cadence} cadence
 */
export function keptParams(formation, zones, { every, everyFrom, distance, entryOnly }) {
  const { layers, fields } = /** @type {Zones} */ (zones);
  const kept = placeKeeping(encounterUse(/** @type {Parameters<typeof encounterUse>[0]} */ (formation), layers).choice.uuid);
  if (!kept) return null;
  const own = (fields.encounterEvery ?? 0) > 0 || entryOnly ? null : kept.system.unrest.kept.every;
  return {
    zones, die: keptTable(kept)?.formula ?? null, every: own ?? every, target: 1, distance, entryOnly, kept,
    from: { die: null, every: own === null ? everyFrom : null, target: null, distance: distance ? "import" : null },
  };
}

/**
 * Make the throw on a kept table. On a scheduled one those drawn arrive when the clock reaches the rounds rolled.
 * @param {unknown} party
 * @param {unknown} params `keptParams`'s answer
 * @param {{now: number | null, base: string}} at the clock's rounds, null for a throw off the schedule; and the base's token
 */
export async function keptCheck(party, params, { now, base }) {
  const formation = /** @type {{clock: {pendingEncounter?: object | null}}} */ (party);
  const { kept, distance: spread } = /** @type {{kept: UnrestPlace, distance: string | null}} */ (params);
  const { rounds, results } = await throwEncounter(kept);
  if (!results.length) return false;
  if (now !== null && rounds) formation.clock.pendingEncounter = { atRounds: now + rounds, minute: rounds };
  const distance = spread ? await new Roll(spread).evaluate() : null;
  /** @type {{callAll: (name: string, data: object) => unknown}} */ (/** @type {unknown} */ (Hooks)).callAll(ENCOUNTER_DRAWN, { formation, results, distance: distance?.total ?? null, base });
  return true;
}
