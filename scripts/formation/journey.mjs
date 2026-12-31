/* global game, Hooks */
/**
 * The journey's movement engine: what a party token's drag spends while its
 * formation is on a journey, on every kind of scene.
 *
 * A drag is measured in miles, whatever the grid. One record patch writes the
 * hex trace (`travel.map` holds the map's reading) and the day's spend; the
 * world clock then runs by the hours those miles take, `acksExtras.hexEntered`
 * fires once per cadence unit walked, and each unit owes its encounter throw,
 * so a hook listener and a throw both read a record that already holds the
 * step. While a lost episode is open the drag first walks the truth
 * (`walkTheTruth`); after the spend, the day's first step off a road makes the
 * day's navigation throw (`throwDayNavigation`).
 *
 * This file is the one owner of the `acksExtras.hexEntered` and
 * `acksExtras.searchHourSpent` hooks. It sits above `turn-engine.mjs`,
 * `travel.mjs` (the record), `march.mjs` (the arithmetic) and
 * `combat-bridge.mjs`; nothing below it imports it.
 */
import { SECONDS_PER_HOUR, turnSeconds } from "../lib/time-unit.mjs";
import { isActiveGMSeat } from "../lib/util.mjs";
import { getFormation, getPartyScene, partySpeed, patchFormation, readFormations } from "./formation-model.mjs";
import { claimNavigationDay, journeyDayKey, navigationOwed, tokenCentre, traceStep } from "./travel.mjs";
import { mapReadingAt, sameReading, seatJourneyHex, storedTravelOf, travelOf, trueTravelOf } from "./travel-state.mjs";
import { beginEpisode, walkAstrayPath } from "./lost-episode.mjs";
import { reformIfOver } from "./combat-bridge.mjs";
import { breakCamp, campStands } from "./camp.mjs";
import { shadowFor } from "./shadow.mjs";
import { postNavigationThrow } from "./navigation-card.mjs";
import { travelReadout } from "./formation-view.mjs";
import { encounterTerrainOf } from "../lib/encounter-terrains.mjs";
import { cadenceMilesFor, encountersOn, maybeHexThrow } from "./encounter-card.mjs";
import { journeyZones } from "./encounter-zone.mjs";
import { SLOT_HOURS, cadenceOf, spendMarch } from "./march.mjs";
import {
  burnTurns,
  expiredEffectNotes,
  onPartyTokenMoved as onTurnClockTokenMoved,
  postNotesCard,
  snapshotRunningEffects,
} from "./turn-engine.mjs";
import { DISTANCE_UNITS, feetPerUnit, sceneMilesPerCell } from "../lib/distance-units.mjs";
import { clockReading, isNightNow, mayAdvanceWorldTime } from "../lib/world-time.mjs";
import { hexLabelFromOffset, isHexScene } from "../battlemap/terrain-paint.mjs";
import { routesOf, stepBetweenHexes } from "../battlemap/hex-routes.mjs";
import { keyedLanes } from "../lib/lanes.mjs";
import { storedPosition } from "../lib/token-centre.mjs";
import { formationSets, refuseQuiet } from "./rules.mjs";

/** Each formation's moves, so the next waits its turn. */
const moveQueues = keyedLanes();

/**
 * The party token moved: hand it to the engine its formation's mode uses,
 * one move at a time per formation, so a queued move measures from the
 * baseline the move before it wrote. `to` is where this move put the token
 * (`storedPosition`) and `primary` is whether this window does the move's
 * GM-side half (the navigation throw, the truth's walk); both are read when
 * the move is heard, since a later move overwrites the token's destination
 * and the seat's lead can change while a move waits. `afterMove`, when given,
 * runs in the same turn once the move is spent, handed `{from, to}`: `from` is
 * the clock's baseline read when this move's turn begins, before the engine
 * overwrites it, so it is the end of the move before and never a stale read
 * from when the move was heard. Resolves with the engine's own answer; a move
 * (or its `afterMove`) that throws rejects without holding the next.
 * `walked`, read with `to`, is the drag's path as core measured it
 * (`walkedFeet`), which the turn clock bills. `pace` prices a journey's miles in
 * place of the party's own speed.
 * @param {object} [options]
 * @param {boolean} [options.primary]
 * @param {{feet: number, origin: {x: number, y: number}}|null} [options.walked]
 * @param {number|null} [options.pace] miles an hour
 * @param {(span: {from: ?{x: number, y: number}, to: {x: number, y: number}}) => Promise<*>|*} [options.afterMove]
 */
export async function onPartyTokenMoved(tokenDoc, formationId, to = storedPosition(tokenDoc), { primary = isActiveGMSeat(), walked = null, pace = null, afterMove = null } = {}) {
  return moveQueues(formationId, () => (getFormation(formationId) ? spendMove(tokenDoc, formationId, to, { primary, walked, pace }, afterMove) : null));
}

/** Resolves once every move of this formation heard so far is spent. */
export const movesSpent = (formationId) => moveQueues(formationId, () => null);

/**
 * One queued move, in whatever mode: the dispatch and the `afterMove` of the
 * trap check, the entry card and the zone entry. An entry of the party set, so
 * every mode reads its tables in hand (the journey's billing and readout, the
 * turn clock's, a paused or fighting party's trap check): a seat whose tables
 * did not load spends nothing and the clock's baseline stays where it was, so
 * the next move that loads bills the distance since. The load waits inside the
 * formation's queue, which keeps the moves in the order they were heard.
 */
const spendMove = formationSets.party.command(async (tokenDoc, formationId, to, how, afterMove) => {
  const before = getFormation(formationId)?.clock?.lastPosition;
  const from = before ? { x: before.x, y: before.y } : null;
  const result = await dispatchPartyTokenMoved(tokenDoc, formationId, to, how);
  if (afterMove) await afterMove({ from, to });
  return result;
}, { refuse: refuseQuiet });

/**
 * One move, spent: a journey the Judge has paused (`clock.pausedBy ===
 * "judge"`) bills nothing and follows the token; any other journey spends
 * miles; every other mode keeps the turn clock. On the primary window a party
 * whose fight is over first reforms where the move put it (`reformIfOver`), and
 * a camp standing is broken (`breakCamp`).
 */
async function dispatchPartyTokenMoved(tokenDoc, formationId, to, { primary, walked, pace }) {
  if (primary) {
    const reforming = reformIfOver(formationId, { inPlace: true });
    if (reforming) await reforming;
    // A move breaks the camp where the party stands: the party token is the camp.
    // A fight's reform writes the baseline before it moves the token, and moves no camp.
    const stood = readFormations()[formationId]?.clock?.lastPosition;
    const stepped = !stood || stood.x !== to.x || stood.y !== to.y;
    if (stepped && campStands(readFormations()[formationId])) await breakCamp(formationId);
  }
  const formation = getFormation(formationId);
  if (!formation) return null;
  if (travelOf(formation).mode !== "journey") return onTurnClockTokenMoved(tokenDoc, formationId, to, { walked });
  if (formation.clock?.pausedBy === "judge") {
    await patchFormation(formationId, (record) => {
      record.clock = { ...record.clock, lastPosition: { x: to.x, y: to.y } };
    });
    // The hex and the reading follow the token, with nothing billed.
    await seatJourneyHex(tokenDoc, formationId, to);
    return null;
  }
  return onJourneyTokenMoved(tokenDoc, formationId, { to, primary, pace });
}

/**
 * Miles between two token positions on a scene, measured by the grid in the
 * scene's own units; a grid that cannot, or answers nothing finite, is
 * measured as the straight line in cells. Both ends are the token's top-left
 * corner, so the distance does not depend on the token's size.
 * @param {Scene} scene
 * @param {{x: number, y: number}} from
 * @param {{x: number, y: number}} to
 * @returns {number} 0 for no displacement
 */
export function journeyMilesBetween(scene, from, to) {
  return journeyMeasure(scene, from, to).miles;
}

/**
 * The drag measured as `journeyMilesBetween` does, with the grid's own count
 * of hex steps beside it: `spaces` is that count, or null where the grid gave
 * none. The step count, not the distance, says how many hexes were crossed.
 * @returns {{miles: number, spaces: number|null}}
 */
export function journeyMeasure(scene, from, to) {
  const dx = Number(to?.x) - Number(from?.x);
  const dy = Number(to?.y) - Number(from?.y);
  if (!(dx || dy) || !Number.isFinite(dx + dy)) return { miles: 0, spaces: 0 };
  const grid = scene?.grid;
  const measured = grid?.measurePath?.([{ x: from.x, y: from.y }, { x: to.x, y: to.y }]);
  let distance = Number(measured?.distance);
  if (!Number.isFinite(distance)) distance = (Math.hypot(dx, dy) / Number(grid?.size)) * Number(grid?.distance);
  if (!Number.isFinite(distance) || distance <= 0) return { miles: 0, spaces: 0 };
  const spaces = Number(measured?.spaces);
  return { miles: (distance * feetPerUnit(grid?.units)) / DISTANCE_UNITS.mi.feet, spaces: Number.isFinite(spaces) ? spaces : null };
}

/**
 * The cadence the party's scene and the imported table agree on, for this
 * territory (`cadenceOf`): `scene` may be null for a journey with no map.
 */
export function cadenceFor(territory, scene) {
  return cadenceOf({
    isHex: scene ? isHexScene(scene) : false,
    milesPerCell: scene ? sceneMilesPerCell(scene) : 0,
    mileHex: cadenceMilesFor(territory),
  });
}

/**
 * A journeying party token moved: measure the drag in miles, read the map
 * under the token (`mapReadingAt`), trace the hex it stands in when the scene
 * is a hex grid (off one, the reading alone is cached), and spend the miles.
 * This position is the baseline for the next drag.
 *
 * A drag that spent miles owes the day's navigation throw when it is the day's
 * first step off a road (`throwDayNavigation`), on the `primary` window only,
 * for the day the step began in: the key is read before the spend moves the
 * clock. `begin` is the episode opener a failed throw calls, `beginEpisode`'s
 * shape; `to` is where the move put the token (`storedPosition`).
 */
export async function onJourneyTokenMoved(tokenDoc, formationId, { begin = beginEpisode, to = storedPosition(tokenDoc), primary = isActiveGMSeat(), pace = null } = {}) {
  const scene = /** @type {Scene|null|undefined} */ (tokenDoc?.parent);
  const formation = getFormation(formationId);
  if (!scene || !formation) return null;
  const here = { x: to.x, y: to.y };
  const from = formation.clock?.lastPosition ?? here;
  const { miles, spaces } = journeyMeasure(scene, from, here);
  const point = tokenCentre(tokenDoc, scene, here);
  const map = mapReadingAt(scene, point, { at: game.time?.worldTime ?? null });
  const day = journeyDayKey(travelOf(formation));

  const spent = isHexScene(scene)
    ? await stepOnHexes(scene, tokenDoc, formation, { from, here, point, map, miles, spaces, primary, pace })
    : await spendJourneyMiles(formationId, miles, { scene, reading: map, anchor: here, crossings: spaces, pace });
  if (spent?.miles > 0 && primary) await throwDayNavigation(formationId, { begin, day });
  return spent;
}

/**
 * The hex trace a step to `point` leaves on a record whose hex and map reading are `prior` and `held`.
 * Which road, if any, the step followed is asked only where routes are drawn;
 * a move inside the hex the party stands in is no step, so the road its last
 * step walked stays the answer.
 * @param {Scene} scene
 * @param {{hex: {i: number|null, j: number|null}, map: {sceneId?: string|null, i?: number, j?: number, road?: string}|null}} stands
 * @param {{x: number, y: number}} point
 * @param {object|null} map the reading at `point`
 */
function hexTrace(scene, { hex: prior, map: held }, point, map) {
  const offset = scene.grid.getOffset(point);
  let road;
  let winding = 1;
  const standing = prior.i === offset.i && prior.j === offset.j;
  if (standing) {
    if (held?.sceneId === scene.id && held.i === offset.i && held.j === offset.j && held.road != null) road = held.road;
  } else if (routesOf(scene).length && prior.i != null && prior.j != null) {
    const step = stepBetweenHexes(scene, { i: prior.i, j: prior.j }, offset);
    road = step.on ? step.road : "none";
    if (step.on) winding = step.winding ?? 1;
  }
  return { label: hexLabelFromOffset(offset), i: offset.i, j: offset.j, map, road, winding };
}

/**
 * What a way costs before it is walked: each step's miles and seconds, priced as
 * the walk will price it, on the ground the step before it left the party on. A
 * step nobody can price takes 0 seconds.
 * @param {TokenDocument} tokenDoc
 * @param {string} formationId
 * @param {Array<{x: number, y: number}>} steps where each step puts the token's corner
 * @returns {Promise<Array<{miles: number, seconds: number, label: string}>|undefined>} undefined where the party's tables did not load
 */
export const priceSteps = formationSets.party.command((/** @type {TokenDocument} */ tokenDoc, /** @type {string} */ formationId, /** @type {Array<{x: number, y: number}>} */ steps) => {
  const scene = tokenDoc.parent;
  const secondsPerHour = clockReading()?.secondsPerHour ?? SECONDS_PER_HOUR;
  /** @type {{clock?: {lastPosition?: {x: number, y: number}}}|null} */
  let party = getFormation(formationId);
  let from = party?.clock?.lastPosition ?? storedPosition(tokenDoc);
  return steps.map((to) => {
    const { miles } = journeyMeasure(scene, from, to);
    const pace = Number(travelReadout(party, partySpeed(party, { dark: false })).milesPerHour) || 0;
    const point = tokenCentre(tokenDoc, scene, to);
    const reading = mapReadingAt(scene, point);
    const trace = isHexScene(scene) ? hexTrace(scene, travelOf(party), point, reading) : null;
    party = { ...party, travel: steppedTravel(storedTravelOf(party), { trace, reading }).travel };
    from = to;
    return { miles, seconds: pace > 0 ? Math.round((miles / pace) * secondsPerHour) : 0, label: trace?.label ?? "" };
  });
}, { refuse: refuseQuiet });

/**
 * A drag on a hex grid: the hex trace, the truth walked when an episode is
 * open (on the window that runs the automation), then the spend.
 * @param {Scene} scene
 * @param {TokenDocument} tokenDoc
 * @param {{id: string}} formation
 * @param {{from: {x: number, y: number}, here: {x: number, y: number}, point: {x: number, y: number}, map: object|null, miles: number, spaces: number|null, primary: boolean, pace: number|null}} step
 */
async function stepOnHexes(scene, tokenDoc, formation, { from, here, point, map, miles, spaces, primary, pace }) {
  const trace = hexTrace(scene, travelOf(formation), point, map);
  if (primary) await walkTheTruth(scene, tokenDoc, formation, { from, to: here });
  return spendJourneyMiles(formation.id, miles, { scene, trace, anchor: here, crossings: spaces, pace });
}

/**
 * The hexes a drag walked and where each puts the truth, pure. The believed
 * path is the grid's direct path between the token's centres before and after
 * the drag (`getDirectPath`); each hex on it past the first moves the truth by
 * that hex's displacement from the first, centre to centre.
 *
 * @param {Scene} scene  a hex scene
 * @param {object} o
 * @param {{x: number, y: number}} o.from   the token's centre before the drag
 * @param {{x: number, y: number}} o.to     the token's centre after it
 * @param {{x: number, y: number}} o.truth  the shadow's centre before the drag
 * @returns {Array<{believed: {i: number, j: number}, truth: {i: number, j: number}}>}
 *   one pair per hex entered, in order; empty for a drag inside one hex
 */
export function astrayPath(scene, { from, to, truth } = {}) {
  const grid = scene?.grid;
  if (!grid || !from || !to || !truth) return [];
  const start = grid.getOffset(from);
  const end = grid.getOffset(to);
  if (start.i === end.i && start.j === end.j) return [];
  const direct = grid.getDirectPath?.([from, to]) ?? [];
  const path = direct.length >= 2 ? direct : [start, end];
  const origin = grid.getCenterPoint(path[0]);
  return path.slice(1).map((believed) => {
    const c = grid.getCenterPoint(believed);
    const truthHex = grid.getOffset({ x: truth.x + (c.x - origin.x), y: truth.y + (c.y - origin.y) });
    return { believed: { i: believed.i, j: believed.j }, truth: { i: truthHex.i, j: truthHex.j } };
  });
}

/**
 * The drag walks the truth: while a lost episode is open, in either phase,
 * and its shadow stands on the scene the party token walked, each hex the
 * drag entered moves the shadow one step (`astrayPath`) and `walkAstrayPath`
 * records the pairs in order, in one call for the whole drag. `from` and `to`
 * are the token's top-left corners before and after.
 *
 * @returns {Promise<number>} how many hexes the truth walked
 */
export async function walkTheTruth(scene, tokenDoc, formation, { from, to, walk = walkAstrayPath } = {}) {
  if (!travelOf(formation).lost.phase || !isHexScene(scene)) return 0;
  const shadow = shadowFor(scene, formation.id);
  if (!shadow) return 0;
  const centre = (corner) => tokenCentre(tokenDoc, scene, corner);
  const pairs = astrayPath(scene, { from: centre(from), to: centre(to), truth: tokenCentre(shadow, scene) });
  if (pairs.length) {
    await walk(formation, pairs.map(({ believed, truth }) => ({ believedOffset: believed, trueOffset: truth })));
  }
  return pairs.length;
}

/**
 * The day's navigation throw, made at the day's first step off a road: when
 * `navigationOwed` says it is owed for `day` (today's where none is handed
 * in), the day is claimed inside the ledger's lock (`claimNavigationDay`) and
 * the throw is rolled, recorded and whispered (`postNavigationThrow`). The
 * caller guards the client. `begin` is the episode opener a failure calls.
 *
 * @returns {Promise<object|null>} `postNavigationThrow`'s answer, or null when nothing was owed
 */
export async function throwDayNavigation(formationId, { begin = beginEpisode, day = null } = {}) {
  const formation = getFormation(formationId);
  if (!formation) return null;
  const owed = navigationOwed(formation, { day });
  if (owed.state !== "owed") return null;
  if (!(await claimNavigationDay(formationId, owed.day))) return null;
  const fresh = getFormation(formationId);
  return fresh ? postNavigationThrow(fresh, { by: "step", begin, day: owed.day }) : null;
}

/**
 * The stored travel subtree once a step's trace or reading is applied, pure.
 */
function steppedTravel(t, { trace = null, reading = null } = {}) {
  if (trace) return traceStep(t, trace);
  if (reading && !sameReading(t.map, reading)) return { travel: { ...t, map: reading }, crossed: 0 };
  return { travel: t, crossed: 0 };
}

/**
 * Spend miles walked on a journey: the day's tally, the clock, the hooks and
 * the throws, in that order.
 *
 * One record patch applies the hex trace (or, off a hex grid, the map's
 * `reading` alone; or, for `hex`, a named hex counted as one crossing) and the
 * miles together, and re-anchors the movement baseline when an `anchor` is
 * given. The hours come from the party's speed on the current ground; a speed
 * the readout cannot price moves no clock. The cadence is the territory's the
 * step arrives in, the party's true position's while a lost episode is open
 * (`trueTravelOf`); the cadence units the walk earned (`cadenceOf`) each fire
 * `acksExtras.hexEntered` and then owe their encounter throw.
 *
 * The encounter zones under the party's true position (`journeyZones`) can
 * take the per-unit throws over. Under a composed cadence of `entry` or
 * `periods` the units still fire the hook, with `throwOwed: false`, and throw
 * nothing; under `entry`, crossing into the zone that states it throws once,
 * after the hooks. A crossing is read against `clock.zoneIds`, the regions
 * the party stood in after its last spend, which the same patch rewrites.
 *
 * @param {string} formationId
 * @param {number} miles
 * @param {object} [o]
 * @param {Scene|null} [o.scene]      the scene walked on; null for a journey with no map
 * @param {object|null} [o.trace]     a hex trace step (`traceStep`)
 * @param {object|null} [o.reading]   the map's reading under the party (`mapReadingAt`), where no trace carries one
 * @param {{label: string}|null} [o.hex]  a hex named by the Judge, counted as one crossing
 * @param {{x: number, y: number}|null} [o.anchor]  the token position to measure the next drag from
 * @param {number|null} [o.crossings]  the hex steps the grid measured for the drag; the miles in cells stand in when absent
 * @param {number|null} [o.pace]  miles an hour to price the walk at, in place of the party's own on this ground
 * @param {boolean} [o.throws]  false leaves the encounter throws out
 * @param {boolean} [o.clock]  false leaves the world's clock where it is, for hours it has passed already
 * @returns {Promise<{miles: number, hours: number, seconds: number, units: number,
 *   crossed: number, day: object, zoneEntered: boolean}|null>} null when the
 *   formation is gone; `zoneEntered` is whether the walk crossed into an
 *   `entry` zone
 */
export async function spendJourneyMiles(formationId, miles, { scene = null, trace = null, reading = null, hex = null, anchor = null, crossings = null, pace = null, throws = true, clock = true } = {}) {
  const formation = getFormation(formationId);
  if (!formation) return null;
  const before = Array.isArray(formation.clock?.zoneIds) ? formation.clock.zoneIds : [];
  // The drag is priced on the ground the party stood on and the zones it stood in before it.
  const readout = travelReadout(formation, partySpeed(formation, { dark: false }), { zoneIds: before });
  const milesPerHour = Number(pace ?? readout.milesPerHour) || 0;
  const arrived = steppedTravel(storedTravelOf(formation), { trace, reading: hex ? null : reading }).travel;
  const cadence = cadenceFor(trueTravelOf({ ...formation, travel: arrived }).territory, scene);
  const secondsPerHour = clockReading()?.secondsPerHour ?? SECONDS_PER_HOUR;

  const zones = journeyZones(formation);
  const zoneCadence = zones.fields.journeyCadence;
  const zoneIds = zones.layers.map((layer) => layer.region?.id).filter(Boolean);
  const entryId = zoneCadence === "entry" ? zones.sources.journeyCadence?.region?.id ?? null : null;
  const zoneEntered = Boolean(entryId) && !before.includes(entryId);
  const perUnit = throws && zoneCadence !== "entry" && zoneCadence !== "periods";

  let spent = null;
  let crossed = 0;
  const written = await patchFormation(formationId, (record) => {
    const t = storedTravelOf(record);
    let travel = t;
    if (trace) {
      ({ travel, crossed } = steppedTravel(t, { trace }));
      // The trace records one change of hex but a drag spans whole cells: the
      // grid's count of hex steps is the crossings, the miles in cells where
      // none was measured.
      const cell = scene ? sceneMilesPerCell(scene) : 0;
      const spanned = crossings != null && Number.isFinite(Number(crossings))
        ? Math.max(0, Math.floor(Number(crossings)))
        : (cell > 0 ? Math.floor(miles / cell + 1e-6) : 0);
      if (spanned > crossed) {
        travel = { ...travel, day: { ...travel.day, hexesEntered: (travel.day.hexesEntered ?? 0) + (spanned - crossed) } };
        crossed = spanned;
      }
    } else if (hex) {
      crossed = 1;
      travel = {
        ...t,
        hex: { ...t.hex, label: String(hex.label ?? "").trim() },
        day: { ...t.day, hexesEntered: (t.day.hexesEntered ?? 0) + 1 },
      };
    } else if (reading) {
      ({ travel } = steppedTravel(t, { reading }));
    }
    spent = spendMarch(travel.day, { miles, milesPerHour, cadence, crossed, secondsPerHour });
    record.travel = { ...travel, day: spent.day };
    if (anchor) record.clock = { ...record.clock, lastPosition: { x: anchor.x, y: anchor.y } };
    // A record that never stood in a zone gains no key.
    if (zoneIds.length || before.length) record.clock = { ...record.clock, zoneIds };
  });
  if (!written || !spent) return null;

  if (spent.seconds > 0) await advanceJourneyClock(formationId, spent.seconds, { clock });

  if (spent.units > 0 || zoneEntered) {
    const fresh = getFormation(formationId);
    if (fresh) {
      const context = hexContext(fresh, scene);
      const night = isNightNow(travelOf(fresh).hour);
      for (let n = 0; n < spent.units; n++) {
        Hooks.callAll("acksExtras.hexEntered", {
          formationId,
          ...context,
          cadence: cadence.by,
          night,
          throwOwed: encountersOn() && perUnit,
        });
        if (perUnit) await maybeHexThrow(fresh, { night, hex: context.hex });
      }
      if (zoneEntered && throws) await maybeHexThrow(fresh, { night, hex: context.hex, activity: "entry" });
    }
  }
  return { miles, hours: spent.hours, seconds: spent.seconds, units: spent.units, crossed, day: spent.day, zoneEntered };
}

/**
 * The Judge's override: the party crosses into the next hex without a drag.
 * Spends one cadence unit's miles (none when no cadence is known) against the
 * party's scene if it has one, and names the hex `label`. It owes the day's
 * navigation throw as a drag does (`throwDayNavigation`), on the pressing
 * Judge's client.
 */
export async function nextHex(formationId, label, { begin = beginEpisode } = {}) {
  const formation = getFormation(formationId);
  if (!formation) return null;
  const scene = getPartyScene(formation);
  const cadence = cadenceFor(trueTravelOf(formation).territory, scene);
  const day = journeyDayKey(travelOf(formation));
  const spent = await spendJourneyMiles(formationId, cadence.miles ?? 0, { scene, hex: { label } });
  if (spent && game.user?.isGM) await throwDayNavigation(formationId, { begin, day });
  return spent;
}

/**
 * Run the world clock forward by the seconds a journey took. Lights and tracked
 * spells burn by every whole turn the seconds add up to (the remainder is kept
 * in `clock.journeySeconds`), and effects that run out are reported. Only
 * elapsed time passes: no rest or winded accounting, no wandering-monster
 * throw, no turn count.
 * @returns {Promise<{seconds: number, notes: object[]}>}
 */
export async function advanceJourneyClock(formationId, seconds, { clock = true } = {}) {
  const whole = Math.max(0, Math.floor(Number(seconds) || 0));
  const formation = getFormation(formationId);
  if (!formation || !(whole > 0)) return { seconds: 0, notes: [] };
  const snapshot = snapshotRunningEffects(formation);
  if (clock && mayAdvanceWorldTime()) await game.time.advance(whole);

  const notes = [];
  await patchFormation(formationId, (record) => {
    const total = (Number(record.clock?.journeySeconds) || 0) + whole;
    const each = turnSeconds();
    const turns = Math.floor(total / each);
    record.clock = { ...record.clock, journeySeconds: total - turns * each };
    if (turns > 0) {
      record.lights ??= [];
      burnTurns(record, turns, notes);
      record.lights = (record.lights ?? []).filter((l) => l.lit || !Number.isFinite(l.remaining) || l.remaining > 0);
    }
  });
  const fresh = getFormation(formationId);
  if (fresh) {
    expiredEffectNotes(fresh, snapshot, notes);
    if (notes.length) await postNotesCard(fresh, notes);
  }
  return { seconds: whole, notes };
}

/**
 * An hour of the day spent searching: it marks the first unresolved search
 * slot done and runs the clock an hour. The day's `hours` are the march's
 * alone, and this leaves them standing.
 * @returns {Promise<{seconds: number, notes: object[]}>}
 */
export function spendSearchHour(formationId) {
  return spendActivityHours(formationId, ["search"]);
}

/**
 * Hours of the day spent on the listed kinds of ancillary slot: marks the first
 * unresolved slot of those kinds done (every unresolved one with `all`), adds
 * the slots' hours to the seconds the day has advanced, and runs the journey
 * clock by them. The day's `hours` stay the march's alone.
 *
 * Without `all` one slot's hour always runs the clock, even when no unresolved
 * slot is left to mark; with `all` only the slots actually marked do, so a day
 * with none left advances nothing.
 * @param {string} formationId
 * @param {string[]} kinds  the activity keys whose slots are spent
 * @param {{all?: boolean}} [options]
 * @returns {Promise<{seconds: number, notes: object[]}>}
 */
export async function spendActivityHours(formationId, kinds, { all = false } = {}) {
  const wanted = new Set(kinds);
  const secondsPerSlot = (clockReading()?.secondsPerHour ?? SECONDS_PER_HOUR) * SLOT_HOURS;
  let seconds = 0;
  await patchFormation(formationId, (record) => {
    const t = storedTravelOf(record);
    const done = [...t.day.done];
    const open = t.day.activities
      .map((a, n) => (wanted.has(a) && !done[n] ? n : -1))
      .filter((n) => n >= 0);
    const marked = all ? open : open.slice(0, 1);
    for (const n of marked) done[n] = true;
    seconds = (all ? marked.length : 1) * secondsPerSlot;
    if (!seconds) return false;
    record.travel = {
      ...t,
      day: {
        ...t.day,
        secondsAdvanced: (Number(t.day.secondsAdvanced) || 0) + seconds,
        done,
      },
    };
  });
  return advanceJourneyClock(formationId, seconds);
}

/**
 * Where the party really is, as the stocking and hook seams read it: the
 * shadow's hex and country while a lost episode is open (`trueTravelOf`), the
 * party token's otherwise.
 * @returns {{sceneId: string|null, hex: {i: number|null, j: number|null, label: string}|null,
 *   ground: string, encounterTerrain: string, territory: string, lost: boolean}}
 *   `hex` is null while the trace has named nothing; `encounterTerrain` is the
 *   pick the encounter throw would use.
 */
export function hexContext(formation, scene = null) {
  const t = trueTravelOf(formation);
  const named = t.hex.i != null || t.hex.j != null || Boolean(t.hex.label);
  return {
    sceneId: scene?.id ?? formation?.sceneId ?? null,
    hex: named ? { i: t.hex.i, j: t.hex.j, label: t.hex.label } : null,
    ground: t.ground,
    encounterTerrain: encounterTerrainOf(t),
    territory: t.territory,
    lost: Boolean(t.lost?.active),
  };
}
