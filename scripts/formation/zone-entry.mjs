/**
 * The entering throw: a party that crosses into an Encounter Zone whose
 * cadence is `entry` owes one throw on that zone's figures, in a delve and in a
 * city. A journey keeps its own (`spendJourneyMiles`), so a journeying party
 * does nothing here and writes nothing.
 *
 * A move is read in two halves. `readZoneMove` runs synchronously in the
 * `updateToken` hook, because a move queued behind it overwrites
 * `token.regions` and the path core records. `runZoneEntry` runs in the move's
 * own turn on the formation's queue, after the trap check, and compares what
 * was read with `clock.zoneIds`, the regions the party stood in after its last
 * move (the key a journey writes too). A zone is entered when the party now
 * stands in it or the path touched it and the clock did not hold it, or the
 * clock held it and the path left and came back into it (`enteredZones`).
 * Moving within a zone throws nothing; leaving and returning throws again.
 *
 * `moveHalted` writes nothing, so a zone the move did not reach still counts as
 * entered when the party gets there. A paused clock, a fight and an
 * expedition-scale map record the ids and throw nothing. The throw is the
 * Judges' only: a delve whispers the wandering throw's card
 * (`encounterCheck`), a city its own (`cityEntryThrow`).
 */
import { MODULE_ID } from "./constants.mjs";
import { getFormation, getPartyToken, patchFormation } from "./formation-model.mjs";
import { ENCOUNTER_ZONE_TYPE, entryZones } from "./encounter-zone.mjs";
import { moveHalted } from "./hazard-entry-logic.mjs";
import { travelOf } from "./travel-state.mjs";
import { enteredZones, entryThrowers } from "./zone-layers.mjs";
import { encounterCheck } from "./turn-engine.mjs";
import { cityEntryThrow } from "./settlement-turn.mjs";
import { isExpeditionScale } from "../lib/distance-units.mjs";
import { tokenCentre } from "../lib/token-centre.mjs";
import { isNightNow } from "../lib/world-time.mjs";
import { regionPathReach, regionsAt, regionsUnder } from "../lib/regions.mjs";

/**
 * What a party move did to the zones, read where the move is heard (no
 * awaiting): the zones the token stands in now, the ones its path touched and
 * crossed into (core's segments over `[origin, ...passed waypoints]`), and for
 * each of those the ids of the zones over the point it was crossed into, itself
 * among them, so a zone entered at the same moment as one inside it is told
 * apart (`entryThrowers`).
 *
 * @param {TokenDocument} tokenDoc the party token
 * @param {object} [options] the update's options; `_movement` holds the path core recorded
 * @returns {{scene: Scene, standing: string[], touched: string[], entering: string[], heldAt: Record<string, string[]>}|null}
 *   `scene` is the token's own, read now: the record's link to the party token may lag behind a token just placed
 *   null where the read failed, which `runZoneEntry` takes as nothing to do
 */
export function readZoneMove(tokenDoc, options = {}) {
  try {
    return readMove(tokenDoc, options);
  } catch (error) {
    // The move's clock and trap check run beside this read and never wait on it.
    console.error(`${MODULE_ID} | the zones a move crossed could not be read`, error);
    return null;
  }
}

function readMove(tokenDoc, options) {
  const standing = regionsUnder(tokenDoc, ENCOUNTER_ZONE_TYPE).map(({ region }) => region.id);
  const movement = options?._movement?.[tokenDoc?.id] ?? null;
  const waypoints = movement?.origin && Array.isArray(movement.passed?.waypoints) ? [movement.origin, ...movement.passed.waypoints] : [];
  const reach = regionPathReach(tokenDoc, ENCOUNTER_ZONE_TYPE, waypoints);
  const scene = tokenDoc?.parent;
  const level = (tokenDoc?._source ?? tokenDoc)?.level;
  const stored = tokenDoc?._source ?? tokenDoc;
  const heldAt = {};
  for (const id of new Set([...standing, ...reach.touched])) {
    const at = reach.at.get(id);
    const corner = at ?? { x: stored.x, y: stored.y };
    const point = tokenCentre(tokenDoc, scene, corner);
    const held = regionsAt(scene, point, { elevation: at?.elevation ?? tokenDoc?.elevation ?? 0, level: typeof level === "string" ? level : undefined }, ENCOUNTER_ZONE_TYPE).map(({ region }) => region.id);
    heldAt[id] = [...new Set([id, ...held])];
  }
  return { scene, standing, touched: reach.touched, entering: reach.entered, heldAt };
}

/**
 * Whether the party is after dark now, as the mode being played reads it: a
 * city's board and a journey each carry the Judge's word on the hour over the
 * clock, a delve reads the clock alone.
 */
function nightFor(formation) {
  const t = travelOf(formation);
  if (t.mode === "settlement") return isNightNow(t.settlement.hour);
  return isNightNow(t.mode === "journey" ? t.hour : "clock");
}

/**
 * The entry step of one move, run in its turn on the formation's queue: keep
 * `clock.zoneIds` in step with where the party stands, then throw once for each
 * entry zone entered (the smaller of any that were entered together).
 *
 * @param {string} formationId
 * @param {ReturnType<typeof readZoneMove>} move what `readZoneMove` read at the hook
 * @param {{outcome: string|null, results: object[]}|null} [check] `runTrapCheck`'s answer; a move a wall stopped does nothing
 * @returns {Promise<number>} how many throws were made
 */
export async function runZoneEntry(formationId, move, check = null) {
  const formation = getFormation(formationId);
  if (!formation || !move || moveHalted(check)) return 0;
  if (travelOf(formation).mode === "journey") return 0;

  const before = Array.isArray(formation.clock?.zoneIds) ? formation.clock.zoneIds : [];
  const entered = enteredZones({ before, standing: move.standing, touched: move.touched, entering: move.entering });
  const same = before.length === move.standing.length && before.every((id, i) => id === move.standing[i]);
  // A record that never stood in a zone gains no key.
  if (!same && (move.standing.length || before.length)) {
    await patchFormation(formationId, (record) => {
      record.clock = { ...record.clock, zoneIds: [...move.standing] };
    });
  }
  if (!entered.length) return 0;

  const fresh = getFormation(formationId) ?? formation;
  const scene = move.scene ?? getPartyToken(fresh)?.parent ?? null;
  if (!scene || fresh.clock?.paused || fresh.combat?.active || isExpeditionScale(scene)) return 0;

  const area = (id) => scene.regions?.get?.(id)?.area ?? Infinity;
  const smallestFirst = entered.map((id, i) => ({ id, i })).sort((a, b) => area(a.id) - area(b.id) || a.i - b.i).map(({ id }) => id);
  const night = nightFor(fresh);
  const held = (id) => move.heldAt?.[id] ?? [id];
  // Only a zone that states `entry` throws, so only those are weighed against one another.
  const throwing = new Map();
  for (const id of smallestFirst) {
    const zones = entryZones(scene, held(id), id, { night });
    if (zones) throwing.set(id, zones);
  }
  let thrown = 0;
  for (const id of entryThrowers([...throwing.keys()], held)) {
    const zones = throwing.get(id);
    try {
      if (travelOf(fresh).mode === "settlement") await cityEntryThrow(fresh, zones);
      else await encounterCheck(fresh, { zones, night, entering: zones.name });
      thrown++;
    } catch (error) {
      console.error(`${MODULE_ID} | the entering throw failed`, error);
    }
  }
  return thrown;
}

/**
 * Whether a move has a zone to enter or a zone to leave, read from the record
 * and the move alone: the party is not journeying (a journey keeps its own
 * throw) and it stands in, touched or entered a zone, or its clock still holds
 * one. Nothing else in `runZoneEntry` reads a table, so a move for which this
 * is false needs none loaded.
 * @param {string} formationId
 * @param {ReturnType<typeof readZoneMove>} move
 * @returns {boolean}
 */
export function zoneEntryDue(formationId, move) {
  const formation = getFormation(formationId);
  if (!formation || !move || travelOf(formation).mode === "journey") return false;
  const held = Array.isArray(formation.clock?.zoneIds) ? formation.clock.zoneIds.length : 0;
  return held > 0 || move.standing.length > 0 || move.touched.length > 0 || move.entering.length > 0;
}

/**
 * The entry step for a party put somewhere with no path to read: a hop to a
 * place's pin, a token placed on a scene. The zones it stands in now are the
 * ones it entered, and `runZoneEntry` does the rest.
 *
 * @param {string} formationId
 * @param {TokenDocument} tokenDoc the party token, as it stands after the move
 * @returns {Promise<number>} how many throws were made
 */
export function enterWhereStanding(formationId, tokenDoc) {
  return runZoneEntry(formationId, readZoneMove(tokenDoc, {}));
}
