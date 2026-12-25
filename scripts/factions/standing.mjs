/* global game, Hooks */
/**
 * Standing, asked of the world: which factions hold a place or a quarter,
 * what they think of a party, how they regard one another, and who is hunting
 * whom where. The pure half is `standing-logic.mjs`; this file only finds the
 * documents and reads the subjects off a formation. The standing ledger's own
 * writers are `ledger.mjs`.
 *
 * Every writer here asks Foundry's own ownership check (`mayCurate`), so a seat
 * the Judge granted OWNER on the faction curates it and any other is refused up
 * front rather than left to fail at the document layer. The hidden marks are the
 * Judge's secret: a writer never sets, clears or touches a hidden row for a seat
 * that is not a Judge's, and each writes against the STORED list, by row, so a
 * row the seat cannot read is kept as it stands.
 */
import { MODULE_ID, FACTION_TYPE, AUTHORITY_KINDS, GROUND_FLAG, HOOKS, NOBODY, RELATION_STANCES, SETTING_STANDING_STEP } from "./constants.mjs";
import {
  classStepsFor, factionRecord, huntersAmong, isWanted, regardedBy, rowsFor, subjectsOf, sumStanding,
} from "./standing-logic.mjs";
import { getFormationForActor, readFormations } from "../formation/formation-model.mjs";
import { ancestorUuids, indexPlaces } from "../lib/place-logic.mjs";
import { regionOfLocation } from "../location/scene-link.mjs";
import { allPlaces, placePackOf } from "../lib/place.mjs";

/** Is this document a faction actor? */
export const isFaction = (doc) => doc?.documentName === "Actor" && doc?.type === FACTION_TYPE;

/** May this seat write the faction's records? Foundry's ownership: a Judge always, a player where the Judge granted OWNER. */
export const mayCurate = (faction) => isFaction(faction) && Boolean(faction.isOwner);

/** Is this seat a Judge's, who alone reads and writes a hidden row? */
export const isJudge = () => Boolean(game.user?.isGM);

/** A stored row this seat may not touch: hidden, and the seat is not a Judge's. */
export const concealed = (row) => Boolean(row?.hidden) && !isJudge();

/** Every faction in the world. Compendium factions are not consulted. */
export function allFactions() {
  return (game.actors ?? []).filter((a) => a.type === FACTION_TYPE);
}

/** The factions that control a scene Region. */
export function factionsControlling(regionUuid) {
  if (!regionUuid) return [];
  return allFactions().filter((f) => f.system.controlsRegion(regionUuid));
}

/** The factions whose membership lists an actor. */
export function factionsOfMember(actorUuid) {
  if (!actorUuid) return [];
  return allFactions().filter((f) => f.system.hasMember(actorUuid));
}

/**
 * The factions that hold a PLACE: seated at it or holding it, or at a place it
 * is inside of, or controlling the quarter the place is — its own region, or
 * the region its scene link's quarter names. Synchronous: a place whose family
 * is in a compendium not yet indexed reads short until it is, so an async
 * caller awaits `placesReady(place)` first.
 */
export function factionsAt(place) {
  if (!place) return [];
  const nodes = allPlaces({ pack: placePackOf(place) });
  const index = indexPlaces(nodes);
  const chain = new Set([place.uuid, ...ancestorUuids(place.uuid, index)]);
  const region = regionOfLocation(place)?.uuid ?? "";
  return allFactions().filter((f) =>
    f.system.placeUuids.some((uuid) => chain.has(uuid)) || (region && f.system.controlsRegion(region)));
}

/** The factions whose seat or one of whose holdings is EXACTLY this place — no ancestor stands in. */
export function factionsHolding(placeUuid) {
  if (!placeUuid) return [];
  return allFactions().filter((f) => f.system.holdsPlace(placeUuid));
}

/** @typedef {{uuid: string, name: string, system: {holdsPlace: (placeUuid: string) => boolean, holdings?: {uuid: string}[], color?: string | {toString: () => string} | null}}} Holder a faction, as a place's socket reads one */
/** @typedef {{uuid: string, name: string, setFlag: (scope: string, key: string, value: string) => Promise<unknown>, unsetFlag: (scope: string, key: string) => Promise<unknown>}} Ground a place, as its socket writes it */

/**
 * The faction whose ground a place is, or null: the one in the place's socket.
 * One that holds the place comes before one merely seated at it, and
 * `GROUND_FLAG` settles which of several, or that it is nobody's.
 * @param {{uuid: string} | null | undefined} place
 * @returns {Holder | null}
 */
export function groundHolder(place) {
  if (isNobodysGround(place)) return null;
  if (!place) return null;
  const held = /** @type {Holder[]} */ (/** @type {unknown} */ (factionsHolding(place.uuid)));
  const picked = place.getFlag?.(MODULE_ID, GROUND_FLAG);
  return held.find((f) => f.uuid === picked) ?? held.find((f) => holdingOf(f, place.uuid)) ?? held[0] ?? null;
}

/** Whether a Judge said a place is nobody's ground, which its surroundings then do not answer for. */
export const isNobodysGround = (place) => place?.getFlag?.(MODULE_ID, GROUND_FLAG) === NOBODY;

/** A faction's own holding row of a place, or null: its seat is none. */
export const holdingOf = (faction, placeUuid) => (faction.system.holdings ?? []).find((h) => h.uuid === placeUuid) ?? null;

/**
 * Put a faction in a place's socket, say it is `NOBODY`'s, or empty it with null. The faction gains
 * the place as a holding, the one it replaces loses its holding, and any other
 * that holds the place keeps it. A seat is never touched.
 * @param {Ground} place
 * @param {Holder | typeof NOBODY | null} faction
 * @returns {Promise<boolean>} whether the socket now holds what was asked
 */
export async function setGroundHolder(place, faction) {
  const before = groundHolder(place);
  if (before && before.uuid === faction?.uuid) return true;
  const named = faction && faction !== NOBODY ? faction : null;
  if (named && !named.system.holdsPlace(place.uuid) && !(await addHolding(named, place))) return false;
  if (before && holdingOf(before, place.uuid)) await removeHolding(before, place.uuid);
  if (faction === NOBODY) await place.setFlag(MODULE_ID, GROUND_FLAG, NOBODY);
  else if (named) await place.setFlag(MODULE_ID, GROUND_FLAG, named.uuid);
  else await place.unsetFlag(MODULE_ID, GROUND_FLAG);
  return !named || groundHolder(place)?.uuid === named.uuid;
}

/**
 * The subject set of a formation: its party actor, every member, and every
 * organisation the party or a member belongs to.
 * @returns {{partyUuid: string, characterUuids: string[], factionUuids: string[]}}
 */
export function subjectsOfFormation(formation) {
  if (!formation) return subjectsOf();
  const { partyUuid, memberUuids } = peopleOf(formation);
  return subjectsOf({ partyUuid, memberUuids, factionUuids: factionsRostering([partyUuid, ...memberUuids]) });
}

/** A formation's party actor and members as uuids. No world scan — the caller's own follows. */
function peopleOf(formation) {
  return {
    partyUuid: formation?.actorId ? `Actor.${formation.actorId}` : "",
    memberUuids: (formation?.members ?? []).map((m) => (m?.actorId ? `Actor.${m.actorId}` : "")),
  };
}

/**
 * The subject set of one actor who speaks for a side: the actor itself as the
 * one character (a reaction is to the speaker, RR 286), the party it is or
 * marches in, and the organisations either belongs to or the actor is. Another
 * member's rows and organisations are that member's own.
 */
export function subjectsOfActor(actor) {
  if (!actor) return subjectsOf();
  const own = actor.uuid ? [actor.uuid] : [];
  const formation = Object.values(readFormations()).find((f) => f?.actorId && f.actorId === actor.id)
    ?? getFormationForActor(actor.id);
  const { partyUuid } = peopleOf(formation);
  const factionUuids = [...factionsRostering([partyUuid, ...own]), ...(isFaction(actor) ? own : [])];
  return subjectsOf({ partyUuid, memberUuids: own, factionUuids });
}

/**
 * The uuids of the factions rostering any of these actors, in one scan of the
 * world's factions however many actors are asked about.
 */
function factionsRostering(actorUuids) {
  const wanted = new Set((actorUuids ?? []).filter((u) => Boolean(u)));
  if (!wanted.size) return [];
  return allFactions().filter((f) => [...wanted].some((u) => f.system.hasMember(u))).map((f) => f.uuid);
}

/** The standing a faction holds toward a subject set, of every row unless the options narrow it (`sumStanding`). */
export function standingFor(faction, subjects, opts) {
  return sumStanding(faction?.system?.standing, subjects, opts);
}

/** The faction's rows that concern a subject set. */
export function standingRowsFor(faction, subjects, opts) {
  return rowsFor(faction?.system?.standing, subjects, opts);
}

/** Does the faction hold a `wanted` row for anyone in the subject set? */
export function isWantedBy(faction, subjects) {
  return isWanted(faction?.system?.standing, subjects);
}

/**
 * Who is hunting a subject set in a quarter: the factions controlling the
 * region that hold a `wanted` row for someone in it.
 */
export function huntersOf(regionUuid, subjects) {
  const records = allFactions().map(factionRecord);
  const uuids = new Set(huntersAmong(records, regionUuid, subjects).map((r) => r.uuid));
  return allFactions().filter((f) => uuids.has(f.uuid));
}

/**
 * The authorities an actor acts for in a quarter: watch and noble factions
 * controlling the region that list the actor as a member.
 */
export function authoritiesRostering(regionUuid, actorUuid) {
  if (!regionUuid || !actorUuid) return [];
  return factionsControlling(regionUuid).filter((f) => AUTHORITY_KINDS.has(f.system.kind) && f.system.hasMember(actorUuid));
}

/**
 * How many market-class steps the factions holding a place move it for an
 * employer, at the world's step size, from the rows a player may read, since
 * the class is shown to them. Zero with the knob off (the default),
 * with no faction at the place, or with nothing on their ledgers about the
 * employer. The henchmen feature's `effectiveMarketClass` adds this to the
 * effect-borne shift; the pool a town rolls for everyone is never moved.
 */
export function marketClassShift(location, employer) {
  const step = Number(game.settings?.get?.(MODULE_ID, SETTING_STANDING_STEP)) || 0;
  if (step <= 0 || !location) return 0;
  const subjects = subjectsOfActor(employer);
  const sum = factionsAt(location).reduce((total, f) => total + standingFor(f, subjects, { hidden: false }), 0);
  return classStepsFor(sum, step);
}

/* -------------------------------------------- */
/*  Relations                                    */
/* -------------------------------------------- */

/** How `a` regards `b`: a's own row about b, or null. Directed — b's view is b's row. */
export function relationBetween(a, b) {
  if (!isFaction(a)) return null;
  return a.system.relationTo(b?.uuid ?? b ?? "");
}

/** The reverse view: every other world faction that holds a row about this one. */
export function regardedByFactions(faction) {
  if (!faction?.uuid) return [];
  return regardedBy(allFactions().map(factionRecord), faction.uuid);
}

/**
 * Write or replace one faction's row about another. Its owner's. A hidden row
 * and the hidden mark are a Judge's alone: another seat neither changes a hidden
 * row nor sets the mark on a new one. An organisation cannot hold a row about
 * itself; a stance off the list falls back to `neutral`.
 * @param {object} opts `{stance, note, hidden}` — each kept from the existing row where omitted
 * @returns {Promise<boolean>} whether a row was written
 */
export async function setRelation(faction, other, { stance, note, hidden } = {}) {
  if (!mayCurate(faction) || !isFaction(other)) return false;
  if (faction.uuid === other.uuid) return false;
  const rows = (faction.system.relations ?? []).map((r) => r.toObject?.() ?? r);
  const current = rows.find((r) => r.uuid === other.uuid) ?? null;
  if (concealed(current)) return false;
  const next = {
    uuid: other.uuid,
    name: other.name ?? "",
    stance: RELATION_STANCES.includes(stance) ? stance : (current?.stance ?? "neutral"),
    note: note === undefined ? (current?.note ?? "") : String(note ?? ""),
    hidden: hidden === undefined || !isJudge() ? Boolean(current?.hidden) : Boolean(hidden),
  };
  await faction.update({
    "system.relations": current ? rows.map((r) => (r.uuid === other.uuid ? next : r)) : [...rows, next],
  });
  Hooks.callAll(HOOKS.RELATIONS_CHANGED, { faction: faction.uuid });
  return true;
}

/** Drop a faction's row about another. Its owner's; a hidden row is a Judge's to drop. */
export async function removeRelation(faction, otherUuid) {
  if (!mayCurate(faction) || !otherUuid) return false;
  const rows = (faction.system.relations ?? []).map((r) => r.toObject?.() ?? r);
  if (rows.some((r) => r.uuid === otherUuid && concealed(r))) return false;
  const kept = rows.filter((r) => r.uuid !== otherUuid);
  if (kept.length === rows.length) return false;
  await faction.update({ "system.relations": kept });
  Hooks.callAll(HOOKS.RELATIONS_CHANGED, { faction: faction.uuid });
  return true;
}

/* -------------------------------------------- */
/*  Holdings                                     */
/* -------------------------------------------- */

/**
 * Add a place to a faction's holdings. Its owner's; the hidden mark is set by a
 * Judge's seat only. A place already held — the
 * seat included — is refused rather than listed twice, so the seat and a
 * holding are never the same roof counted as two.
 * @param {object} opts `{note, hidden}`
 * @returns {Promise<boolean>} whether a holding was added
 */
export async function addHolding(faction, place, { note = "", hidden = false } = {}) {
  if (!mayCurate(faction) || !place?.uuid) return false;
  if (faction.system.holdsPlace(place.uuid)) return false;
  const rows = (faction.system.holdings ?? []).map((r) => r.toObject?.() ?? r);
  await faction.update({
    "system.holdings": [...rows, { uuid: place.uuid, name: place.name ?? "", note: String(note ?? ""), hidden: isJudge() && Boolean(hidden) }],
  });
  return true;
}

/** Drop a place from a faction's holdings. The seat is not one, and is not touched. Its owner's; a hidden holding is a Judge's to drop. */
export async function removeHolding(faction, placeUuid) {
  if (!mayCurate(faction) || !placeUuid) return false;
  const rows = (faction.system.holdings ?? []).map((r) => r.toObject?.() ?? r);
  if (rows.some((r) => r.uuid === placeUuid && concealed(r))) return false;
  const kept = rows.filter((r) => r.uuid !== placeUuid);
  if (kept.length === rows.length) return false;
  await faction.update({ "system.holdings": kept });
  return true;
}
