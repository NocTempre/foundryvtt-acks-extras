/* global game, foundry, fromUuid, CONFIG, Roll, ui */
import { MODULE_ID, TRAP_ITEM_TYPE, TRAP_ZONE_TYPE } from "./constants.mjs";
import { getPartyToken, isDown, isHurried, memberActorById, updateFormation } from "./formation-model.mjs";
import { laidOrder } from "./column.mjs";
import { segmentDistance, setWallTrap, trapWallsCrossed, wallTrap } from "./trap-walls.mjs";
import { PARTY_CHECKS, citedSource, partText, resolveCheck, savedIdOf } from "./party-rolls.mjs";
import { warmBorrowedClasses } from "../abilities/ability-rolls.mjs";
import { advanceRounds, advanceTurns } from "./turn-engine.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { saveThrow } from "../lib/saves.mjs";
import { executeAsUser, registerHandler } from "../lib/sockets.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { editedThrow, savedChange } from "../lib/throw-dialog.mjs";
import { attackDie, attackHits, autoVerdict, naturalDecidedLine, rollThrow } from "../lib/throws.mjs";
import { makeLoc } from "../lib/util.mjs";
import { centreOffset, storedPosition, tokenCentre, tokenCorner } from "../lib/token-centre.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { findZone } from "./zones.mjs";
import { THING_KINDS, trapMarks } from "../lib/place-things-logic.mjs";
import { thingsOf, updateThingOn } from "../lib/place-things.mjs";
import { behaviorsUnder, onLevels, regionDistance } from "../lib/regions.mjs";
import { sceneFeetPerPixel } from "../lib/distance-units.mjs";
import {
  RESOLUTIONS,
  STATES,
  autoSearchers,
  damageTaken,
  firingPlan,
  isBotch,
  lockAfterFailure,
  lockLevelOf,
  poleLeadRanks,
  probeSequence,
  repeatLocked,
  searcherReachFeet,
  trapFigures,
  trapStack,
  triggerFires,
  victimsOf,
  walkTrapStack,
} from "./trap-rules.mjs";
import { holdButtons } from "./trap-hold.mjs";
import { throwsAsDamage } from "../lib/dice-parts.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";
import { TRAP_ICON } from "../lib/icons.mjs";

/**
 * "Trap Zone" scene-region behavior: draw a Region over the squares a trap
 * covers, and the party walking through it is resolved by the book.
 *
 * The sequence: anyone searching the ground throws first, then the pole, then
 * the party itself rank by rank, each with its own secret die. The first throw
 * inside the trigger band ends the sequence. The reaches, the die and the band
 * are imported figures (`trapFigures`); a figure not imported is said on the
 * card and never defaulted.
 *
 * Everything the Judge sees is whispered, including a trap the party crossed
 * untouched, which is reported to the Judge alone.
 *
 * The rule itself (probe order, who is caught, the disarm throw, the botch
 * bands) is `trap-rules.mjs`, which holds no dice and no documents. This file
 * is the world: the zone's stored state, the throws, and the cards.
 */

const LANG_PREFIX = "ACKS-FORMATION.traps";
const loc = makeLoc(LANG_PREFIX);

/** The trap zone's behavior sub-type id, defined in constants.mjs so Foundry-free code can name it. */
export { TRAP_ZONE_TYPE };

/**
 * Update option marking a token write as the trap's own halt. The movement
 * hook ignores it: a halt costs no dungeon turns and must not start a second
 * trap check while the first is still resolving.
 */
export const HALT_OPTION = `${MODULE_ID}.trapHalt`;

/* -------------------------------------------- */
/*  The zone, as data                           */
/* -------------------------------------------- */

/**
 * One trap, buried in one place.
 *
 * The zone holds a reference to a trap Item and the state of this burial
 * (armed, spotted, spent), and nothing else; what the trap is belongs to the
 * trap document. A zone naming no trap resolves nothing.
 */
export class TrapZoneBehavior extends foundry.data.regionBehaviors.RegionBehaviorType {
  static LOCALIZATION_PREFIXES = ["ACKS-FORMATION.TRAP_ZONE"];

  static defineSchema() {
    const fields = foundry.data.fields;
    return {
      /** The trap Item this zone is an instance of. */
      trapUuid: new fields.DocumentUUIDField({ type: "Item" }),

      // A record of state to lang key: the config form localizes each label.
      state: new fields.StringField({
        required: true,
        initial: STATES.armed,
        choices: Object.fromEntries(Object.values(STATES).map((state) => [state, `${LANG_PREFIX}.state.${state}`])),
      }),
      /**
       * Who has already failed a hasty attempt here, and at what level.
       * Cleared by re-arming.
       */
      repeatLock: new fields.ObjectField(),
      /** The same ledger for the automatic hasty search, which has its own. */
      searchLock: new fields.ObjectField(),
      /** Has the party learned this trap is here? Not derivable from the state. */
      known: new fields.BooleanField({ initial: false }),
    };
  }
}

/** Register the behavior subtype (called from the init hook). */
export function registerTrapZone() {
  CONFIG.RegionBehavior.dataModels[TRAP_ZONE_TYPE] = TrapZoneBehavior;
  if (CONFIG.RegionBehavior.typeIcons) CONFIG.RegionBehavior.typeIcons[TRAP_ZONE_TYPE] = "fa-solid fa-triangle-exclamation";
}

/** The trap zone the party token currently stands in, if any. */
export function findTrapZone(formation) {
  return findZone(formation, TRAP_ZONE_TYPE);
}

/* -------------------------------------------- */
/*  Placements                                  */
/* -------------------------------------------- */

/**
 * Where a trap is buried, behind one interface: along a wall the party crosses,
 * over a region it walks into, or as a trap thing on the place a region is
 * linked to. The rules reach a placement only through these members; only a
 * wall halts the party.
 *
 * @typedef {object} Placement
 * @property {"zone"|"wall"|"thing"} kind
 * @property {object} doc the document the trap is stored on: a behavior, a wall or a place
 * @property {object} [region] the Region a zone or a thing is measured through
 * @property {string} uuid what a UI targets: the document's own uuid, or for a
 *   thing the place's uuid, `::` and the thing's id (never a path `fromUuid`
 *   could resolve)
 * @property {string} trapUuid
 * @property {string} state one of `STATES`
 * @property {boolean} known has the party found it?
 * @property {Record<string, number>} repeatLock
 * @property {Record<string, number>} searchLock
 * @property {(patch: object) => Promise<unknown>} write
 */

/** The region behavior as a placement. */
export function zonePlacement(zone) {
  const s = zone.behavior.system;
  return {
    kind: "zone",
    doc: zone.behavior,
    region: zone.region,
    uuid: zone.behavior.uuid,
    trapUuid: s.trapUuid ?? "",
    state: s.state,
    known: Boolean(s.known),
    repeatLock: s.repeatLock ?? {},
    searchLock: s.searchLock ?? {},
    // Objects go in as forced replacements: an update merges, so a patch
    // emptying a ledger would leave every entry standing.
    write: (patch) =>
      zone.behavior.update(
        Object.fromEntries(
          Object.entries(patch).map(([k, v]) => [
            `system.${k}`,
            v && typeof v === "object" && !Array.isArray(v) ? foundry.data.operators.ForcedReplacement.create(v) : v,
          ]),
        ),
      ),
  };
}

/**
 * A trap thing of a place as a placement. `region` is the Region it is reached
 * through, which is where its distance is measured. The thing's `state` object
 * holds the state and both lock ledgers; it is `known` when it is not `hidden`
 * or a scene search has shown it, and `handled` when walking in never springs it. `write` closes over the place and the thing's id and nothing else:
 * `updateThingOn` reads the list again at the write, so two writes from one
 * older snapshot each change only the keys they name.
 *
 * @param {Actor} place the location actor holding the thing
 * @param {object} thing a thing of kind trap, in its signed shape
 * @param {object} region the Region the place is reached through
 * @returns {Placement}
 */
export function thingPlacement(place, thing, region) {
  const held = thing.state ?? {};
  const id = thing.id;
  const { shown, known, handled } = trapMarks(thing);
  return {
    kind: "thing",
    doc: place,
    region,
    uuid: `${place.uuid}::${id}`,
    trapUuid: thing.ref ?? "",
    state: Object.values(STATES).includes(held.state) ? held.state : STATES.armed,
    known,
    handled,
    repeatLock: held.repeatLock ?? {},
    searchLock: held.searchLock ?? {},
    write: (patch) => {
      const state = {};
      for (const key of ["state", "repeatLock", "searchLock"]) if (key in patch) state[key] = patch[key];
      const change = { state };
      if ("known" in patch) change.hidden = !patch.known;
      if (patch.known === false && shown) state.shown = false;
      return updateThingOn(place, id, change);
    },
  };
}

/** The place linked to a Region, or null where the location feature or the link is absent. */
const placeOfRegion = (region) => globalThis.acksExtras?.location?.scenes?.locationOfRegion?.(region) ?? null;

/**
 * The places linked to the Regions a token stands in, as `{place, region}`: in
 * the scene's Region order, each place once, through the first of its Regions
 * the token stands in.
 */
function placesUnder(token) {
  const standing = token?.regions;
  if (!standing?.size) return [];
  const out = [];
  for (const region of token.parent?.regions ?? []) {
    if (!standing.has(region)) continue;
    const place = placeOfRegion(region);
    if (place && out.every((held) => !(held.place.uuid === place.uuid))) out.push({ place, region });
  }
  return out;
}

/** The trap things of a place, as placements through `region`; `armedOnly` keeps those still set. */
function trapThingsOf(place, region, { armedOnly = false } = {}) {
  return thingsOf(place)
    .filter((thing) => thing.kind === THING_KINDS.TRAP)
    .map((thing) => thingPlacement(place, thing, region))
    .filter((placement) => !armedOnly || placement.state === STATES.armed);
}

/** A trapped wall as a placement. */
export function wallPlacement(wall) {
  const t = wallTrap(wall) ?? {};
  return {
    kind: "wall",
    doc: wall,
    uuid: wall.uuid,
    trapUuid: t.trapUuid ?? "",
    state: t.state ?? STATES.armed,
    known: Boolean(t.known),
    repeatLock: t.repeatLock ?? {},
    searchLock: t.searchLock ?? {},
    write: (patch) => setWallTrap(wall, patch),
  };
}

/** The trap document a placement names, or null. */
export async function trapFor(placement) {
  if (!placement?.trapUuid) return null;
  const item = await fromUuid(placement.trapUuid);
  return item?.type === TRAP_ITEM_TYPE ? item : null;
}

/**
 * Every armed trap the party meets on a move, in the order it meets them: each
 * trapped wall crossed along the path, by distance from `from`, then each armed
 * Trap Zone behavior on every region the party stands in (a region carrying
 * two trap behaviors answers twice), in the scene's region order, then each
 * armed trap thing of the places linked to those regions that walking in springs
 * (each place once, in the same order; a `handled` one waits for a hand). Traps stack: one placement does not hide another
 * (`trapStack` has the order).
 *
 * @returns {Promise<Array<{placement: Placement, haltAt: object|null, approach: object|null}>>}
 *   `haltAt` is where a wall's line was met and `approach` where the party
 *   came from, both in centre coordinates, so a halt pulls up on the near side
 *   of the line; a zone and a thing have neither
 */
export async function livePlacements(formation, { from = null, to = null } = {}) {
  const token = getPartyToken(formation);
  const walls = [];
  if (token && from && to) {
    // `from`/`to` arrive as the token's top-left corner; what meets a tripwire
    // is its centre, so the path is shifted onto it before anything is
    // intersected, and `haltParty` shifts the crossing back.
    const path = [from, to].map((p) => tokenCentre(token, token.parent, p));
    for (const hit of trapWallsCrossed(token.parent, path[0], path[1], String(token.level ?? ""))) {
      if (hit.trap.state !== STATES.armed) continue;
      walls.push({ placement: wallPlacement(hit.wall), haltAt: hit.at, approach: path[0], t: hit.at.t });
    }
  }
  const zones = token
    ? behaviorsUnder(token, TRAP_ZONE_TYPE)
        .filter(({ behavior }) => behavior.system.state === STATES.armed)
        .map(zonePlacement)
    : [];
  const things = placesUnder(token).flatMap(({ place, region }) => trapThingsOf(place, region, { armedOnly: true })).filter((placement) => !placement.handled);
  return trapStack({ walls, zones: [...zones, ...things] });
}

/**
 * The first live placement the party meets, the earliest crossed wall before
 * any region, or none; `livePlacements` has the rest.
 */
export async function livePlacement(formation, opts = {}) {
  const [first] = await livePlacements(formation, opts);
  return first ?? { placement: null, haltAt: null, approach: null };
}

/* -------------------------------------------- */
/*  Everything within reach                     */
/* -------------------------------------------- */

/**
 * The ground the party covered, in canvas pixels and centre coordinates; a
 * standing party is a zero-length segment at its own centre.
 *
 * @returns {{scene: Scene.Implementation, level: string | null, seg: [number, number, number, number], gs: number, feetPerPixel: number, halfToken: number}|null}
 *   null for a scene that says no cell size: no distance in feet can be read off it
 */
function partyPath(formation, { from = null, to = null } = {}) {
  const token = getPartyToken(formation);
  if (!token) return null;
  const scene = token.parent;
  const gs = scene.grid.size;
  const feetPerPixel = sceneFeetPerPixel(scene);
  if (!(feetPerPixel > 0)) return null;
  const half = centreOffset(token, scene);
  const centre = (p) => tokenCentre(token, scene, p);
  const a = centre(from ?? storedPosition(token));
  const b = centre(to ?? storedPosition(token));
  return {
    scene,
    level: token.level,
    gs,
    seg: [a.x, a.y, b.x, b.y],
    // Distances are measured from the token's edge, not its centre: a party
    // token is often larger than a square.
    halfToken: Math.max(half.dx, half.dy),
    feetPerPixel,
  };
}

/** How far a placement lies from the ground the party covered, in feet. */
function placementDistanceFeet(placement, path) {
  if (!path) return Infinity;
  // A zone, and a thing through the Region its place is linked to, is measured
  // by core's geometry (`regionDistance`): ground the party stands on is zero
  // away, a hole is not ground, and a region with none is out of reach.
  const px = placement.kind === "wall" ? segmentDistance(path.seg, placement.doc.c) : regionDistance(placement.region, path.seg);
  return Math.max(0, px - path.halfToken) * path.feetPerPixel;
}

/**
 * How far from the party a trap can be and still be worked on, in feet: the
 * imported trapbreak reach, else 0, which reaches only a trap the party's
 * token is touching or standing in.
 */
export function trapbreakReach() {
  return trapFigures().trapbreakReachFeet ?? 0;
}

/**
 * Every trap placed on this scene, as placements: trapped walls, enabled Trap
 * Zone behaviors, and every trap thing of each place linked to a Region of the
 * scene (each place once, through the first Region linking it), read off the
 * scene and not the canvas. A `level` leaves out what stands on another floor.
 * @param {Scene.Implementation | null | undefined} scene
 * @param {string | null} [level]
 */
export function allPlacements(scene, level = "") {
  const out = [];
  const regions = [...(scene?.regions ?? [])].filter((region) => onLevels(region, [level]));
  for (const wall of scene?.walls ?? []) {
    if (wallTrap(wall) && onLevels(wall, [level])) out.push(wallPlacement(wall));
  }
  for (const region of regions) {
    for (const behavior of region.behaviors) {
      if (behavior.type === TRAP_ZONE_TYPE && !behavior.disabled && !region.hidden) out.push(zonePlacement({ region, behavior }));
    }
  }
  const seen = new Set();
  for (const region of regions) {
    const place = placeOfRegion(region);
    if (!place || seen.has(place.uuid)) continue;
    seen.add(place.uuid);
    out.push(...trapThingsOf(place, region));
  }
  return out;
}

/**
 * The traps within `feet` of the party, nearest first, each carrying how far
 * off it is.
 *
 * @param {object} formation
 * @param {object} [opts]
 * @param {number} [opts.feet] the reach being measured; `trapbreakReach()` by
 *   default
 * @param {object} [opts.from] where the party started this move, if it moved
 * @param {object} [opts.to] where it ended
 * @returns {Array<Placement & {distanceFeet: number}>}
 */
export function placementsNear(formation, { feet = trapbreakReach(), from = null, to = null } = {}) {
  const path = partyPath(formation, { from, to });
  if (!path) return [];
  return allPlacements(path.scene, path.level)
    .map((placement) => ({ ...placement, distanceFeet: placementDistanceFeet(placement, path) }))
    .filter((p) => p.distanceFeet <= feet)
    .sort((a, b) => a.distanceFeet - b.distanceFeet);
}

/**
 * The traps within reach that the party knows about: what a Trapbreaking
 * attempt may be pointed at, and the only trap list a player-facing surface
 * may show.
 */
export function knownPlacementsNear(formation, feet = trapbreakReach()) {
  return placementsNear(formation, { feet }).filter((p) => p.known);
}

/** One placement by its `uuid` (a thing's is the place's and the thing's id), if it is within reach of the party. */
export function placementNearByUuid(formation, uuid, feet = trapbreakReach()) {
  return placementsNear(formation, { feet }).find((p) => p.uuid === uuid) ?? null;
}

/* -------------------------------------------- */
/*  Cards                                       */
/* -------------------------------------------- */

/** Whisper one card to the Judges. Traps are secret; nothing here is public, not even that dice were rolled. */
async function whisper(html, formation, rolls = []) {
  return postToJudges({
    content: html,
    rolls,
    speaker: { alias: formation?.name ?? game.i18n.localize(`${LANG_PREFIX}.title`) },
  });
}

/* -------------------------------------------- */
/*  Walking into it                             */
/* -------------------------------------------- */

/** The member record behind a marching-order row, which `isDown` reads a member's own hit points from. */
const memberOf = (formation, actorId) => formation?.members?.find((m) => m?.actorId === actorId) ?? null;

/**
 * The automatic hasty search, swept over every hidden trap the party came
 * within reach of, not merely the one it was about to step on. It runs on
 * every party move, silently, and says something only when a trap is spotted.
 * Who reaches is `autoSearchers`, by the imported reaches and the laid
 * column's rank depth.
 *
 * With no search reach imported only the front rank searches, and only the
 * trap the party crossed (`include`); the result's `reachImported` is false so
 * the card can say so.
 *
 * A searcher gets one attempt per trap per level (the `searchLock` ledger), as
 * a failed hasty search cannot be repeated until the character has grown. At
 * combat speed there is no sweep.
 *
 * @param {object} formation
 * @param {object} [opts]
 * @param {object} [opts.from] the move's start, token top-left
 * @param {object} [opts.to] the move's end
 * @param {boolean} [opts.hurried] combat speed — no automatic searching
 * @param {Placement|Placement[]} [opts.include] the placements to sweep whatever
 *   the distance says: every wall the party crossed is met however far the step
 *   carried them past it, and every zone it stands in.
 * @returns {Promise<{found: Set<string>, rows: object[], rolls: Roll[],
 *   rowsBy: Map<string, object[]>, rollsBy: Map<string, Roll[]>,
 *   reachImported: boolean}>} `rows` and `rolls` are everything thrown;
 *   `rowsBy` and `rollsBy` split them by the placement's uuid, so a card
 *   shows only its own trap's throws. `reachImported` is false when searchers
 *   stood in the party and no search reach is imported
 */
export async function sweepForTraps(formation, { from = null, to = null, hurried = false, include = null } = {}) {
  const empty = { found: new Set(), rows: [], rolls: [], rowsBy: new Map(), rollsBy: new Map(), reachImported: true };
  const included = [include ?? []].flat();
  const includedUuids = new Set(included.map((p) => p.uuid));
  if (hurried) return empty;

  const { order, rankFeet } = await laidOrder(formation);
  const figures = { ...trapFigures(), rankFeet };
  const reachOf = (row) => searcherReachFeet(row, figures);
  const actorOf = (row) => memberActorById(formation, row.actorId);
  const searchers = autoSearchers(order, figures).filter((row) => {
    const actor = actorOf(row);
    return actor && !isDown(actor, memberOf(formation, row.actorId));
  });
  if (!searchers.length) return empty;
  for (const row of searchers) await warmBorrowedClasses(actorOf(row));
  const reachImported = figures.searchFeet !== null;

  const path = partyPath(formation, { from, to });
  if (!path) return { ...empty, reachImported };

  // With no search reach imported only the crossed placement is swept.
  const reach = reachImported ? Math.max(...searchers.map((row) => reachOf(row) ?? 0)) : -1;
  const candidates = allPlacements(path.scene, path.level)
    .map((p) => ({ ...p, distanceFeet: placementDistanceFeet(p, path) }))
    .filter((p) => p.state === STATES.armed && !p.known && !p.handled && p.distanceFeet <= reach);
  for (const own of included) {
    if (own.state === STATES.armed && !own.known && candidates.every((p) => !(p.uuid === own.uuid))) {
      candidates.push({ ...own, distanceFeet: 0 });
    }
  }
  if (!candidates.length) return { ...empty, reachImported };

  const found = new Set();
  const rows = [];
  const rolls = [];
  const rowsBy = new Map();
  const rollsBy = new Map();

  for (const placement of candidates) {
    const trap = await trapFor(placement);
    const crude = Boolean(trap?.system?.crude);
    let lock = placement.searchLock;
    let spotted = false;
    const ownRows = [];
    const ownRolls = [];
    rowsBy.set(placement.uuid, ownRows);
    rollsBy.set(placement.uuid, ownRolls);

    for (const row of searchers) {
      if (spotted) break;
      // A null reach is the not-imported case: the crossed placements alone.
      const own = reachOf(row);
      if (own === null ? !includedUuids.has(placement.uuid) : placement.distanceFeet > own) continue;
      const actor = memberActorById(formation, row.actorId);
      const check = resolveCheck(actor, PARTY_CHECKS.searchHasty);
      if (!check) continue; // no Searching skill: no automatic search to make
      const level = lockLevelOf(actor);
      if (searchLedgerLocks(lock, actor.id, level)) continue;

      const crudeBonus = crude ? (figures.crude.findRemove ?? 0) : 0;
      const { asked, target, changed } = editedThrow({ modifier: check.bonus + crudeBonus, target: check.target }, null, savedChange(actor, savedIdOf(PARTY_CHECKS.searchHasty)));
      const { roll, natural } = await rollThrow({ parts: [check.bonus + crudeBonus], asked });
      rolls.push(roll);
      ownRolls.push(roll);
      const success = autoVerdict(natural, { proficient: check.proficient }) ?? roll.total >= target;
      if (success) spotted = true;
      else lock = lockAfterFailure(lock, actor.id, level);

      const breakdown = (check.parts ?? []).map(partText);
      if (crudeBonus) breakdown.push(`+${crudeBonus} ${loc("partCrude")}`);
      const thrown = {
        name: actor.name,
        total: roll.total,
        target,
        detail: breakdown.length ? `${check.source}; ${breakdown.join(", ")}` : check.source,
        decided: naturalDecidedLine({ natural, total: roll.total, target, success }),
        changed,
        outcome: game.i18n.localize(`${LANG_PREFIX}.${success ? "spotted" : "sawNothing"}`),
        emphasis: success ? "success" : "failure",
      };
      rows.push(thrown);
      ownRows.push(thrown);
    }

    if (spotted) {
      found.add(placement.uuid);
      await placement.write({ state: STATES.found, known: true, searchLock: lock });
    } else if (lock !== placement.searchLock) {
      await placement.write({ searchLock: lock });
    }
  }

  return { found, rows, rolls, rowsBy, rollsBy, reachImported };
}

/**
 * Does this ledger bar `actorId` from another hasty search at `level`? The one
 * reading of a `searchLock` ledger: `hastySearchLocked` and the sweep both
 * answer through it, the sweep over the copy it accumulates failures in.
 *
 * @param {Record<string, number>|undefined} ledger actorId → level failed at
 */
function searchLedgerLocks(ledger, actorId, level) {
  return repeatLocked(ledger, actorId, level);
}

/**
 * Has this character already failed the hasty search of this trap at this
 * level? A failed hasty search is not repeated until the character gains a
 * level, so the answer is true at the level failed at (or below) and false
 * above it. Reads the placement's `searchLock` ledger, the sweep's own.
 *
 * @param {Placement|null} placement a zone, wall or trap thing
 * @param {string} actorId
 * @param {number} level the character's level now
 * @returns {boolean} false for no placement or no actor
 */
export function hastySearchLocked(placement, actorId, level) {
  if (!placement || !actorId) return false;
  return searchLedgerLocks(placement.searchLock, actorId, level);
}

/**
 * Record that this character failed the hasty search of this trap at this
 * level, writing the `searchLock` ledger through the placement. The ledger
 * keeps the highest level failed at, so a lower one recorded later changes
 * nothing.
 *
 * @param {Placement|null} placement a zone, wall or trap thing
 * @param {string} actorId
 * @param {number} level the character's level now
 * @returns {Promise<Record<string, number>|null>} the ledger as written; null,
 *   with nothing written, for no placement or no actor
 */
export async function recordHastySearchFailure(placement, actorId, level) {
  if (!placement || !actorId) return null;
  const searchLock = lockAfterFailure(placement.searchLock, actorId, level);
  await placement.write({ searchLock });
  return searchLock;
}

/**
 * The party crosses its traps: search, then each trap in the order it is met,
 * probe and walk into it.
 *
 * Called when the party token has moved. Traps stack: every armed wall crossed,
 * every armed Trap Zone behavior the party stands in and every armed trap thing
 * of the places those regions are linked to resolves, each with
 * its own card and its own probe sequence (`livePlacements`, `walkTrapStack`).
 * The search sweeps once for all of them, and a trap found off the line of
 * march is reported on one card of its own. A wall the party found or sprang
 * halts it, and nothing beyond that wall is reached; a zone halts nothing.
 *
 * @returns {Promise<{outcome: string|null, results: Array<{outcome: string,
 *   placement: {kind: string}, victims?: object[]}>}>} each result names the
 *   kind of placement it came from, which is what `stackStops` reads to tell a
 *   halt from a zone; `outcome` is the first trap's, or "found" when only
 *   a trap off the line turned up, or null with nothing to resolve
 */
export async function runTrapCheck(formation, { from = null, to = null } = {}) {
  const stack = await livePlacements(formation, { from, to });
  const nothing = { outcome: null, results: [] };

  const { order, rankFeet } = await laidOrder(formation);
  if (!order.length) return nothing;

  // At combat speed the party loses its pole and its hasty searching (RR p. 263).
  const hurried = isHurried(formation);
  // The figures are the imported ones (RR ch. 6, Searching and Traps and
  // Trapbreaking; JJ ch. 8 for spikes); a card adds no line for one that is absent.
  const figures = trapFigures();

  /* (a) Anyone searching the ground throws first, against every hidden trap in reach. */
  const search = await sweepForTraps(formation, { from, to, hurried, include: stack.map((entry) => entry.placement) });

  // Traps the sweep found that the march does not meet are reported on one card of their own.
  const report = async (uuids) => {
    const found = uuids.filter((uuid) => search.found.has(uuid));
    if (!found.length) return 0;
    await whisper(
      renderRollCard({
        title: loc("sweepTitle"),
        subtitle: formation.name,
        note: loc("sweepNote", { count: found.length }),
        sections: [{ rows: uuids.flatMap((uuid) => search.rowsBy.get(uuid) ?? []) }],
      }),
      formation,
      uuids.flatMap((uuid) => search.rollsBy.get(uuid) ?? []),
    );
    return found.length;
  };
  const stacked = new Set(stack.map((entry) => entry.placement.uuid));
  const offLine = await report([...search.rowsBy.keys()].filter((uuid) => !stacked.has(uuid)));

  /* (b) Each trap in the order the party meets it. */
  const reached = new Set();
  const results = await walkTrapStack(stack, async (entry) => {
    reached.add(entry.placement.uuid);
    const answer = await resolveStacked(formation, entry, {
      rows: search.rowsBy.get(entry.placement.uuid) ?? [],
      rolls: [...(search.rollsBy.get(entry.placement.uuid) ?? [])],
      found: search.found.has(entry.placement.uuid),
      hurried,
      figures,
      order,
      rankFeet,
    });
    // The answer names the kind of placement it came from, so a caller can ask `stackStops` of it.
    return answer && { ...answer, placement: { kind: entry.placement.kind } };
  });

  // A trap the sweep found beyond a wall that stopped the party was never walked to: reported as off the line.
  const unreached = await report([...stacked].filter((uuid) => !reached.has(uuid)));
  return { outcome: results[0]?.outcome ?? (offLine || unreached ? "found" : null), results };
}

/**
 * One trap of the stack, resolved: found by the sweep, or crossed, or sprung.
 * Posts its own card. Answers null for a placement whose trap document is
 * gone.
 */
async function resolveStacked(formation, { placement, haltAt, approach }, { rows, rolls, found, hurried, figures, order, rankFeet }) {
  if (found) {
    await haltParty(formation, haltAt, approach);
    await whisper(
      renderRollCard({
        title: loc("foundTitle"),
        subtitle: formation.name,
        note: loc("foundNote"),
        sections: [{ rows }],
      }),
      formation,
      rolls,
    );
    return { outcome: "found" };
  }

  const trap = await trapFor(placement);
  if (!trap) return null;
  const cfg = trap.system;

  // The trap's own band wins; a trap with none reads the imported one. With no
  // die or no band the secret die cannot be rolled, so nothing springs and the
  // Judge resolves the crossing by hand.
  const triggerOn = cfg.triggerOn ?? figures.triggerOn;
  if (figures.triggerFaces === null || triggerOn === null) {
    await whisper(
      renderRollCard({
        title: loc("byHandTitle"),
        subtitle: formation.name,
        note: loc("byHandNote"),
        sections: rows.length ? [{ title: loc("searchSection"), rows }] : [],
        // A card with no search rows still tells the Judge the crossing is theirs.
        bare: true,
      }),
      formation,
      rolls,
    );
    return { outcome: "byHand" };
  }

  /* (b) and (c): the pole, then the party, each with its own secret die. */
  const poleRanks = poleLeadRanks(figures.poleLeadFeet, rankFeet);
  const probes = probeSequence(order, { pole: !hurried, poleRanks });
  const probeRows = [];
  let sprungAt = -1;

  for (let i = 0; i < probes.length; i++) {
    const probe = probes[i];
    const actor = memberActorById(formation, probe.actorId);
    if (actor && isDown(actor, memberOf(formation, probe.actorId))) continue;
    const die = await new Roll(`1d${figures.triggerFaces}`).evaluate();
    rolls.push(die);
    const fires = triggerFires(die.total, triggerOn);
    probeRows.push({
      name: probe.kind === "pole" ? loc("poleOf", { name: probe.name ?? "" }) : (probe.name ?? ""),
      total: die.total,
      detail: loc("rankDetail", { rank: probe.rank + 1 }),
      outcome: game.i18n.localize(`${LANG_PREFIX}.${fires ? "sprung" : "passed"}`),
      emphasis: fires ? "failure" : "neutral",
    });
    if (fires) {
      sprungAt = i;
      break;
    }
  }

  if (sprungAt < 0) {
    await whisper(
      renderRollCard({
        title: loc("crossedTitle"),
        subtitle: formation.name,
        note: hurried ? loc("hurriedNote") : loc("crossedNote"),
        sections: [
          ...(rows.length ? [{ title: loc("searchSection"), rows }] : []),
          { title: loc("probeSection"), rows: probeRows },
        ],
      }),
      formation,
      rolls,
    );
    return { outcome: "crossed" };
  }

  const caught = caughtBy(trap, probes, sprungAt, { rankFeet });
  await haltParty(formation, haltAt, approach);
  return fireTrap(formation, placement, trap, caught, {
    preface: [
      ...(rows.length ? [{ title: loc("searchSection"), rows }] : []),
      { title: loc("probeSection"), rows: probeRows },
    ],
    rolls,
    sprungBy: probes[sprungAt],
  });
}

/**
 * Who the trap catches where this probe sprang it: scope is the trap's, how far it reaches is the level's.
 * @param {{system: {scope: string, tier: {radiusFeet: number}}}} trap
 * @param {ReturnType<typeof probeSequence>} probes
 * @param {number} at
 * @param {{rankFeet: number|null}} depth
 */
const caughtBy = ({ system }, probes, at, { rankFeet }) => victimsOf(probes, at, { scope: system.scope, radiusFeet: system.tier.radiusFeet, rankFeet });

/**
 * Set off one trap thing of a place by hand, on the member who handled it: the
 * throws, the card and the spent state are those of a trap walked into.
 * @param {unknown} formation the member's party, or null
 * @param {Actor} place the location actor holding the thing
 * @param {string} thingId
 * @param {string} actorId the member who set it off
 * @returns {Promise<{outcome: string, victims: object[]}|null>} null where the thing names no trap, or one that is not set
 */
export async function springThing(formation, place, thingId, actorId) {
  const thing = thingsOf(place).find((held) => held.id === thingId && held.kind === THING_KINDS.TRAP);
  const placement = thing ? thingPlacement(place, thing, null) : null;
  return placement && trapIsSet(placement.state) ? springOn(formation, placement, actorId) : null;
}

/**
 * Set off a trap that lies nowhere, as a fixture does when it is used: nothing is spent, so it goes off each time.
 * @param {unknown} formation
 * @param {string} trapUuid the trap Item
 * @param {string} actorId the member it goes off on
 * @returns {Promise<{outcome: string, victims: object[]}|null>} null where the uuid names no trap
 */
export const springTrapItem = (formation, trapUuid, actorId) => springOn(formation, { trapUuid, state: STATES.armed, write: () => null }, actorId);

/**
 * Fire a placement's trap on the member who set it off, and those it catches with them.
 * @param {Parameters<typeof laidOrder>[0]|null} formation
 * @param {object} placement
 * @param {string} actorId
 */
async function springOn(formation, placement, actorId) {
  const trap = await trapFor(placement);
  const actor = memberActorById(formation, actorId);
  if (!formation || !trap || !actor) return null;
  const { order, rankFeet } = await laidOrder(formation);
  const probes = probeSequence(order, { pole: false });
  const at = probes.findIndex((probe) => probe.actorId === actorId);
  // A member the column has no seat for is caught alone.
  const caught = at === -1 ? [{ actorId, kind: "body" }] : caughtBy(trap, probes, at, { rankFeet });
  return fireTrap(formation, placement, trap, caught, { sprungBy: { name: actor.name, kind: "body" } });
}

/** Whether a trap in this state can still go off: neither disarmed nor spent. */
export const trapIsSet = (state) => state === undefined || state === STATES.armed || state === STATES.found;

/** How far short of the line the party pulls up, in pixels. */
const HALT_CLEARANCE = 4;

/**
 * Stop the party where it met the trap. A trap wall blocks nothing, so the halt
 * is applied here on detection; a region has no crossing point and needs none.
 */
async function haltParty(formation, haltAt, from = null) {
  if (!haltAt) return;
  const token = getPartyToken(formation);
  if (!token) return;

  // Stop just short of the line, on the near side: halting on it would leave
  // the party somewhere every later step departs from, springing the trap again.
  let { x, y } = haltAt;
  if (from) {
    const dx = haltAt.x - from.x;
    const dy = haltAt.y - from.y;
    const len = Math.hypot(dx, dy);
    if (len > HALT_CLEARANCE) {
      x -= (dx / len) * HALT_CLEARANCE;
      y -= (dy / len) * HALT_CLEARANCE;
    }
  }
  haltAt = { x, y };
  // The crossing is where the token's centre met the line; back the top-left
  // corner out of it. `HALT_OPTION` keeps this write out of the movement hook.
  const corner = tokenCorner(haltAt, token);
  await token.update(
    { x: Math.round(corner.x), y: Math.round(corner.y) },
    { animate: false, [HALT_OPTION]: true },
  );
  formation.clock.lastPosition = storedPosition(token);
  await updateFormation(formation);
}

/* -------------------------------------------- */
/*  Going off                                   */
/* -------------------------------------------- */

/**
 * Whether a firing's damage can be thrown; a formula that cannot is told.
 * @param {unknown} trap
 * @param {{formula: string|null}} plan
 */
function dealable(trap, { formula }) {
  if (!formula) return false;
  const { name } = /** @type {{name: string}} */ (trap);
  const fine = throwsAsDamage(formula);
  if (!fine) notifyFault("warn", game.i18n.format("ACKS-LIB.attack.badDamage", { item: name, formula }));
  return fine;
}

/**
 * The trap fires. Rolls each victim's save or the trap's attack throw, rolls
 * damage once per victim, and spends the trap.
 *
 * Damage is reported, not applied: the card carries the number and the Judge
 * writes it. See docs/formation/DECISIONS.md, "A trap reports its damage; the Judge writes it".
 */
async function fireTrap(formation, placement, trap, caught, { preface = [], rolls = [], sprungBy = null } = {}) {
  // What the trap does comes from the row its level selects; how it was built
  // (crudely or well) is the same at every level and stays on the trap.
  const tier = trap.system.tier;
  const plan = firingPlan({
    resolution: tier.resolution,
    saveKey: tier.saveKey,
    attackThrow: tier.attackThrow,
    damageFormula: tier.damageFormula,
    pitDepthFeet: tier.pitDepthFeet,
    spiked: tier.spiked,
    crude: trap.system.crude,
    onSuccess: tier.onSuccess,
  });

  const deals = dealable(trap, plan);

  const rows = [];
  const held = [];
  for (const victim of caught) {
    const actor = memberActorById(formation, victim.actorId);
    if (!actor) continue;
    const name = actor.name;
    // Did this victim beat the trap's throw? `null` when it offered none, and
    // the damage then lands whole.
    let beat = null;

    if (plan.resolution === RESOLUTIONS.save && plan.saveKey) {
      // The save counts the victim's conditions and save records; a crude trap's bonus rides as the situational figure.
      const thrown = await saveThrow(actor, plan.saveKey, { magical: false, situational: plan.saveBonus || null });
      if (thrown.roll) rolls.push(thrown.roll);
      const made = thrown.success === true;
      beat = made;
      rows.push({
        name,
        total: thrown.total ?? "—",
        target: thrown.target ?? undefined,
        detail: loc(plan.saveBonus ? "saveDetailCrude" : "saveDetail", {
          save: game.i18n.localize(`ACKS.saves.${plan.saveKey}.long`),
          bonus: plan.saveBonus,
        }),
        decided: naturalDecidedLine(thrown),
        outcome: game.i18n.localize(`${LANG_PREFIX}.${made ? "saved" : "failedSave"}`),
        emphasis: made ? "success" : "failure",
      });
    } else if (plan.resolution === RESOLUTIONS.attack) {
      const ac = Number(actor.system?.ac?.value) || 0;
      // 1d20 + modifiers against the throw value plus the target's AC; a crude
      // trap's penalty is already in `attackModifier`.
      const needed = plan.attackThrow + ac;
      // The trap throws, so no hand asks for a modifier: its figure is its own sheet's.
      const { roll, natural } = await rollThrow({ formula: attackDie(), parts: [plan.attackModifier], asked: null });
      rolls.push(roll);
      const hit = attackHits({ natural, total: roll.total, target: needed });
      beat = !hit; // beating an attack throw means it missed
      rows.push({
        name,
        total: roll.total,
        target: needed,
        detail: loc(plan.attackModifier ? "attackDetailCrude" : "attackDetail", {
          ac,
          throw: plan.attackThrow,
          penalty: plan.attackModifier,
        }),
        outcome: game.i18n.localize(`${LANG_PREFIX}.${hit ? "hit" : "missed"}`),
        emphasis: hit ? "failure" : "success",
      });
    } else if (plan.resolution === RESOLUTIONS.none) {
      rows.push({ name, total: "—", outcome: loc("judgeAdjudicates"), emphasis: "neutral" });
    } else {
      rows.push({ name, total: "—", outcome: loc("noThrow"), emphasis: "failure" });
    }

    if (beat !== true) held.push(actor.id);
    if (deals && plan.resolution !== RESOLUTIONS.none) {
      const dmg = await new Roll(plan.formula).evaluate();
      rolls.push(dmg);
      const { taken, mitigated } = damageTaken(dmg.total, beat, plan.onSuccess);
      // A trap that dealt nothing to this victim says so.
      rows.push({
        name: loc("damageTo", { name }),
        total: taken,
        detail: mitigated || taken !== dmg.total ? loc("damageMitigated", { rolled: dmg.total, formula: plan.formula }) : plan.formula,
        tooltip: plan.formula,
        outcome: loc(taken ? "damageOutcome" : "damageNone"),
        emphasis: taken ? "failure" : "success",
      });
    }
  }

  // Spent, and no longer a secret.
  await placement.write({ state: STATES.discharged, known: true });

  const buttons = holdButtons(trap, formation, held, 2);
  const notes = [loc("sprungNote", { name: sprungBy?.name ?? "" })];
  if (sprungBy?.kind === "pole") notes.push(loc("sprungByPole"));
  if (!caught.length) notes.push(loc("caughtNobody"));
  if (tier.rider) notes.push(tier.rider);

  await whisper(
    renderRollCard({
      title: loc("firedTitle", { trap: trap.name, level: trap.system.level }),
      subtitle: formation.name,
      note: notes.filter(Boolean).join(" "),
      sections: [...preface, ...(rows.length ? [{ title: loc("victimSection"), rows }] : [])],
      footnote: loc("damageIsReported"),
      buttons,
    }),
    formation,
    rolls,
  );

  return { outcome: "sprung", victims: caught };
}

/* -------------------------------------------- */
/*  Disabling it                                */
/* -------------------------------------------- */

/**
 * Thieves' tools: disabling a trap needs a set, matched by name against carried
 * gear as the pole is.
 */
export const TOOLS_ITEM_PATTERN = /thie(f|ves)'?s?\s*tools|lock\s*picks?|pick\s*locks?/i;

/** Whether the actor carries a set of thieves' tools, found by name. */
export const carriesTools = (actor) =>
  (actor?.items ?? []).some((i) => TOOLS_ITEM_PATTERN.test(i.name ?? ""));

/**
 * Every reason a character may not work on this trap right now, in the order
 * they are checked; empty when they may. A refusal that leaves nothing to work
 * on (no trap, spent, unfound) is the only one reported when it holds.
 */
export function disarmRefusals(placement, actor, mode) {
  if (!placement) return ["noZone"];
  // An unfound trap cannot be worked on, and offering it would announce it;
  // the Judge marks a discovery made some other way as spotted first.
  if (!placement.known) return ["notFound"];
  if (!placement.trapUuid) return ["noTrap"];
  if (placement.state === STATES.discharged) return ["alreadyDischarged"];
  if (placement.state === STATES.disarmed) return ["alreadyDisarmed"];
  const out = [];
  if (!carriesTools(actor)) out.push("noTools");

  const check = resolveCheck(actor, PARTY_CHECKS[mode === "hasty" ? "trapbreakHasty" : "trapbreakMethodical"]);
  if (!check) out.push("cannotTry");
  // A hasty attempt is skill-only (RR p. 267).
  else if (mode === "hasty" && !check.skilled) out.push("hastyNeedsSkill");

  const level = lockLevelOf(actor);
  if (mode === "hasty" && repeatLocked(placement.repeatLock, actor?.id, level)) out.push("alreadyFailedHasty");
  return out;
}

/**
 * Why a character may not work on this trap right now, or null if they may:
 * the first of `disarmRefusals`. Every refusal is reported before anything is
 * rolled.
 */
export function disarmRefusal(placement, actor, mode) {
  return disarmRefusals(placement, actor, mode)[0] ?? null;
}

/**
 * The refusals a Judge may work past, with a warning in their place: the
 * character's tools, and a failed hasty try at this level. Every other refusal
 * stays a block for the Judge too, `hastyNeedsSkill` among them: the hasty
 * column takes no Adventuring throw (RR ch. 6, Disabling Traps, p. 267).
 */
export const SOFT_REFUSALS = Object.freeze(["noTools", "alreadyFailedHasty"]);

/**
 * What stands between this character and this trap, for one seat: `block` is
 * the refusal that stops the attempt (null when it may be made) and `warnings`
 * the soft refusals a Judge is told of and may work past. A player is blocked by
 * every refusal; a Judge only by one that is not soft. The one gate the dialog
 * shows and `attemptDisarm` enforces.
 *
 * @param {Placement|null} placement
 * @param {Actor} actor
 * @param {"hasty"|"methodical"} mode
 * @param {object} [opts]
 * @param {boolean} [opts.judge] the Judge declares this attempt (`judgeDeclares`)
 * @returns {{block: string|null, warnings: string[]}}
 */
export function disarmGate(placement, actor, mode, { judge = false } = {}) {
  const reasons = disarmRefusals(placement, actor, mode);
  if (!judge) return { block: reasons[0] ?? null, warnings: [] };
  const hard = reasons.find((r) => !SOFT_REFUSALS.includes(r));
  return hard ? { block: hard, warnings: [] } : { block: null, warnings: reasons };
}

/**
 * Work on the trap: one character, one throw, by the column of the table they
 * chose. A made throw lets the thief choose whether the trap is disarmed (and
 * so re-armable) or discharged; a plain failure ends a hasty attempt at this
 * level but leaves a methodical one open; and the imported botch bands
 * (`isBotch`; none imported, none botch) set the trap off with the thief on top
 * of it (RR ch. 6, Traps and Trapbreaking).
 *
 * @param {object} formation
 * @param {Actor} actor the character doing the work
 * @param {object} [opts]
 * @param {"hasty"|"methodical"} [opts.mode]
 * @param {number} [opts.extra] the Judge's own modifier
 * @param {boolean} [opts.spend] spend the attempt's time on the clock; the turn
 *   plan passes false, having spent its turn before anything resolves
 * @param {string|null} [opts.askUserId] the user asked whether to disarm or
 *   discharge: the thrower, which is not the client running this when a request
 *   was relayed. None, or this client's own user, asks here; an answer that
 *   never comes leaves the trap disarmed. The question never holds the card,
 *   the clock or the caller: it settles on its own, and a discharge answer is
 *   written only over a trap still disarmed.
 * @param {boolean} [opts.judge] the Judge declares this attempt (`judgeDeclares`,
 *   never read off the client running this, which a player's relayed request
 *   reaches): the soft refusals (`SOFT_REFUSALS`) are worked past and the throw
 *   is made. Absent, every refusal stops it.
 * @param {import("../lib/throw-dialog.mjs").ThrowEdit|null} [opts.edit] a target changed before the throw; a changed modifier comes in `extra`
 * @returns {Promise<{ok: boolean, reason?: string, outcome?: string, asked?: Promise<void>}>}
 *   `outcome` is `disarmed` for a made throw whatever is answered later.
 *   `asked` is present after a made throw and settles once the question has
 *   been answered and any discharge written and noted; it never rejects.
 */
export async function attemptDisarm(formation, actor, { mode = "methodical", extra = 0, targetUuid = "", spend = true, askUserId = null, judge = false, edit = null } = {}) {
  await warmBorrowedClasses(actor);
  // The target is named, never guessed: a halted party may stand at more than
  // one trap.
  const target = targetUuid
    ? placementNearByUuid(formation, targetUuid)
    : (knownPlacementsNear(formation)[0] ?? null);
  if (!target) return { ok: false, reason: "noZone" };

  const { block } = disarmGate(target, actor, mode, { judge });
  if (block) {
    notifyGuidance("warn", loc(`refuse.${block}`, { name: actor?.name ?? "" }));
    return { ok: false, reason: block };
  }

  const trap = await trapFor(target);
  if (!trap) return { ok: false, reason: "noTrap" };
  const crude = Boolean(trap.system.crude);
  const cfgKey = mode === "hasty" ? "trapbreakHasty" : "trapbreakMethodical";
  const check = resolveCheck(actor, PARTY_CHECKS[cfgKey]);

  // `resolveCheck` carries the character's bonuses in its target; the die adds
  // what is true of the trap.
  const crudeBonus = crude ? (trapFigures().crude.findRemove ?? 0) : 0;
  const typed = Number(extra) || 0;
  const { asked: change, target: needed, changed } = editedThrow({ modifier: check.bonus + crudeBonus, target: check.target }, { ...edit, by: typed }, savedChange(actor, savedIdOf(PARTY_CHECKS[cfgKey])));
  const { roll, natural } = await rollThrow({ parts: [check.bonus + crudeBonus], asked: change });
  // The natural die settles an automatic result before the total does; with
  // nothing imported the target alone decides.
  const success = autoVerdict(natural, { proficient: check.proficient }) ?? roll.total >= needed;
  const botched = isBotch(natural, mode);

  const breakdown = (check.parts ?? []).map(partText);
  if (crudeBonus) breakdown.push(`+${crudeBonus} ${loc("partCrude")}`);

  let outcome;
  let asked;
  if (success) {
    // The thief's call: a disarmed trap can be re-armed later, a discharged one
    // is spent. The disarm is written first and the question is never awaited
    // here, so an absent thrower holds up nothing.
    outcome = STATES.disarmed;
    await target.write({ state: STATES.disarmed, known: true });
    asked = dischargeIfChosen(formation, target.uuid, actor, askUserId);
  } else if (botched) {
    outcome = "botched";
  } else {
    outcome = "failed";
    if (mode === "hasty") {
      const level = lockLevelOf(actor);
      await target.write({ repeatLock: lockAfterFailure(target.repeatLock, actor.id, level) });
    }
  }

  await whisper(
    renderRollCard({
      title: loc(mode === "hasty" ? "disarmHastyTitle" : "disarmMethodicalTitle"),
      subtitle: formation?.name,
      note: loc(`disarm.${outcome}`, { name: actor.name }),
      sections: [
        {
          rows: [
            {
              name: actor.name,
              total: roll.total,
              target: needed,
              detail: breakdown.length ? `${check.source}; ${breakdown.join(", ")}` : check.source,
              trace: traceLine(roll),
              decided: naturalDecidedLine({ natural, total: roll.total, target: needed, success }),
              changed,
              outcome: loc(`disarmOutcome.${outcome}`),
              emphasis: outcome === STATES.disarmed ? "success" : "failure",
            },
          ],
        },
      ],
      footnote: outcome === "failed" && mode === "hasty"
        ? loc("stateFailedHasty", { name: actor.name, level: lockLevelOf(actor) })
        : undefined,
    }),
    formation,
    [roll],
  );

  // A botch springs it on the thief alone.
  if (botched) {
    await fireTrap(
      formation,
      target,
      trap,
      [{ actorId: actor.id, name: actor.name, rank: 0, file: 0, kind: "body" }],
      { rolls: [], sprungBy: { name: actor.name, kind: "body" } },
    );
  }

  // Time cost: a round hastily, a full turn methodically.
  if (spend) {
    if (mode === "hasty") await advanceRounds(formation, 1, { reason: "action" });
    else await advanceTurns(formation, 1, { reason: "trapbreaking" });
  }

  return asked ? { ok: true, outcome, asked } : { ok: true, outcome };
}

/**
 * Puts the disarm-or-discharge question and settles it on its own, detached
 * from the throw. Only an answer of `true` discharges, and only a trap that is
 * still `disarmed` when the answer arrives: a Judge's reset or re-arm in the
 * meantime wins. The trap is read again at the write. Never rejects; an error
 * is logged and the trap stays as it was.
 * @param {object} formation
 * @param {string} uuid the placement's `uuid`
 * @param {Actor} actor the thrower
 * @param {string|null} askUserId
 * @returns {Promise<void>}
 */
async function dischargeIfChosen(formation, uuid, actor, askUserId) {
  try {
    if ((await askDischarge(actor, askUserId)) !== true) return;
    const now = placementNearByUuid(formation, uuid, Infinity);
    if (now?.state !== STATES.disarmed) return;
    await now.write({ state: STATES.discharged });
    await whisper(`<p>${loc("dischargedAfter", { name: foundry.utils.escapeHTML(String(actor?.name ?? "")) })}</p>`, formation);
  } catch (error) {
    console.error(`${MODULE_ID} | a trap's disarm-or-discharge answer could not be applied`, error);
  }
}

/** The socket handler that puts the disarm-or-discharge question to the client it reaches. */
const ASK_DISCHARGE_HANDLER = "trapAskDischarge";

/**
 * Registers the handler a relayed disarm asks its thrower through. Once, on
 * every client, since the question is answered on the thrower's own. Only a
 * Judge's client asks (`runRelayed` stamps a player's call with their id), so a
 * player cannot open the dialog on another user's screen.
 */
export function registerTrapZoneSocket() {
  registerHandler(ASK_DISCHARGE_HANDLER, ({ name, requestUserId = null } = {}) => (requestUserId ? false : askDischargeHere(name)));
}

/**
 * Disarm, or set it off on purpose? The choice is the thrower's, and only a
 * disarmed trap can be re-armed afterwards. Asked on this client unless
 * `askUserId` names another user, whose own client puts the question; an
 * answer that does not come (offline, a seat that may not query users, a throw)
 * is not a discharge.
 * @param {Actor} actor
 * @param {string|null} [askUserId]
 * @returns {Promise<boolean>} true only when discharge was chosen.
 */
async function askDischarge(actor, askUserId = null) {
  if (!askUserId || askUserId === game.user?.id) return askDischargeHere(actor?.name);
  return (await executeAsUser(ASK_DISCHARGE_HANDLER, askUserId, { name: actor?.name ?? "" })) === true;
}

/** The dialog itself, on the client that runs it; true only for discharge. */
async function askDischargeHere(name = "") {
  const chosen = await foundry.applications.api.DialogV2.wait({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc("chooseTitle"), icon: `fa-solid ${TRAP_ICON}` },
    content: `<p>${loc("chooseHint", { name: foundry.utils.escapeHTML(String(name)) })}</p>`,
    buttons: [
      { action: "disarm", default: true, icon: "fa-solid fa-lock", label: loc("chooseDisarm"), callback: () => false },
      { action: "discharge", icon: "fa-solid fa-burst", label: loc("chooseDischarge"), callback: () => true },
    ],
  });
  // Dismissing the question leaves the trap disarmed; only the discharge button's own `true` counts.
  return chosen === true;
}

/** The id a saved change to a re-arm is kept under on the one who throws it. */
export const REARM_THROW = "rearm";

/**
 * Set a disarmed trap going again. Only a disarmed trap can be re-armed; a
 * discharged one has fired. `edit` is what a hand changed before the roll.
 */
export async function attemptRearm(formation, actor, { targetUuid = "", edit = null } = {}) {
  await warmBorrowedClasses(actor);
  const target = disarmedPlacementAt(formation, targetUuid);
  if (!target) return { ok: false, reason: "noZone" };
  if (target.state !== STATES.disarmed) {
    notifyGuidance("warn", loc("refuse.notDisarmed"));
    return { ok: false, reason: "notDisarmed" };
  }
  if (!carriesTools(actor)) {
    notifyGuidance("warn", loc("refuse.noTools", { name: actor?.name ?? "" }));
    return { ok: false, reason: "noTools" };
  }
  const check = resolveCheck(actor, PARTY_CHECKS.trapbreakMethodical);
  if (!check?.skilled) {
    notifyGuidance("warn", loc("refuse.rearmNeedsSkill", { name: actor?.name ?? "" }));
    return { ok: false, reason: "rearmNeedsSkill" };
  }

  const { asked, target: needed, changed } = editedThrow({ modifier: check.bonus, target: check.target }, edit, savedChange(actor, REARM_THROW));
  const { roll, natural } = await rollThrow({ parts: [check.bonus], asked });
  const success = autoVerdict(natural, { proficient: check.proficient }) ?? roll.total >= needed;
  // Re-armed by the party's own hand, so they still know where it is.
  if (success) await target.write({ state: STATES.armed, repeatLock: {}, known: true });

  await whisper(
    renderRollCard({
      title: loc("rearmTitle"),
      subtitle: formation?.name,
      sections: [
        {
          rows: [
            {
              name: actor.name,
              total: roll.total,
              target: needed,
              detail: citedSource(check),
              trace: traceLine(roll),
              decided: naturalDecidedLine({ natural, total: roll.total, target: needed, success }),
              changed,
              outcome: loc(success ? "rearmed" : "rearmFailed"),
              emphasis: success ? "success" : "failure",
            },
          ],
        },
      ],
    }),
    formation,
    [roll],
  );
  return { ok: true, outcome: success ? "rearmed" : "failed" };
}

/* -------------------------------------------- */
/*  Judge's controls                            */
/* -------------------------------------------- */

/**
 * Put a trap back the way it was: armed, unfound, and with both lock ledgers
 * cleared, since a rebuilt trap is not the one anybody failed against. A
 * thief's re-arm of a disarmed trap is `attemptRearm`'s throw.
 */
export async function resetTrap(placement) {
  return placement.write({ state: STATES.armed, repeatLock: {}, searchLock: {}, known: false });
}

/**
 * The Judge says the party has found it, by some way other than a Searching
 * throw; the state moves to `found` as a made throw would move it.
 */
export async function markTrapFound(placement) {
  return placement.write({ state: STATES.found, known: true });
}

/**
 * Set the mechanism, or make it safe: an armed trap goes safe and anything
 * else goes armed, except a spent trap, which defers to `resetTrap` (rebuilding
 * it drops the throws failed against the old one). Never touches `known`.
 */
export async function toggleArmed(placement) {
  if (placement.state === STATES.armed) return placement.write({ state: STATES.disarmed });
  if (placement.state === STATES.discharged) return resetTrap(placement);
  return placement.write({ state: STATES.armed });
}

/**
 * Show the trap to the party, or take it back out of sight. Writes `known` and
 * nothing else, so a trap revealed this way stays armed; `markTrapFound` is
 * the different act that also moves the state to `found`.
 */
export async function toggleKnown(placement) {
  return placement.write({ known: !placement.known });
}

/** The disarmed trap the party is standing at, nearest first. */
function disarmedPlacementAt(formation, targetUuid = "") {
  const known = knownPlacementsNear(formation);
  if (targetUuid) return known.find((p) => p.uuid === targetUuid) ?? null;
  return known.find((p) => p.state === STATES.disarmed) ?? null;
}
