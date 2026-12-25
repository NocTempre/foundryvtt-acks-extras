// @ts-check
/* global Actor, fromUuidSync, CONST */
/**
 * What a party does with its base, made on the Judge's side for every seat:
 * set one up, stay there, leave gear, go back for something, gather in. A
 * player moves the characters they own; the camp itself, the fight there and
 * the gathering in are the Judge's.
 */
import { LOCATION_TYPE } from "../location/constants.mjs";
import { stackCountOf } from "../lib/item-model.mjs";
import { STORAGE_KEY, containedInOf, rowOwnerOf } from "../lib/storage-logic.mjs";
import { hasStoredGoods } from "../lib/place.mjs";
import { retrieve, stash } from "../lib/storage.mjs";
import { DEPLOYED_PATH, deployVehicle, deploymentOf, markerSpot, standMarker, strikeVehicle } from "../vehicles/deploy.mjs";
import { MODULE_ID, PARTY_CAMP_FLAG } from "./constants.mjs";
import { atBase, backInRanks, sendToBase } from "./base-logic.mjs";
import { baseOf, thingsAt } from "./base-errands.mjs";
import { deployMembers, gatherRecalled, isMemberDeployed, recallMembers } from "./deployment.mjs";
import { getFormation, getMemberActor, getPartyToken, memberActorById, partyCarriers, patchFormation } from "./formation-model.mjs";
import { userOwnsMember } from "./membership.mjs";

/** @typedef {import("./base-errands.mjs").Party} Party */
/** @typedef {import("./base-logic.mjs").Cell} Cell */
/** @typedef {import("./base-logic.mjs").Fetched} Fetched */
/** @typedef {{ok: boolean, refused?: string}} Answer `refused` keys a line under ACKS-FORMATION.base.refused */
/** @typedef {{name?: unknown, vehicleUuid?: unknown, actorIds?: unknown, actorId?: unknown, things?: unknown, there?: unknown, back?: unknown, stores?: unknown}} Args */
/** @typedef {(formation: Party, args: Args, may: (actorId: string) => boolean) => Promise<Answer>} Press */

/** The picture of a camp made for the party, core's own. */
const CAMP_ICON = "icons/svg/fire.svg";

const done = Object.freeze({ ok: true });
const refused = (/** @type {string} */ key) => ({ ok: false, refused: key });

/** @param {Party} formation */
const partyToken = (formation) => /** @type {TokenDocument|null} */ (/** @type {unknown} */ (getPartyToken(formation)));

/**
 * @param {unknown} value
 * @returns {string[]}
 */
const idsOf = (value) => (Array.isArray(value) ? value.filter((id) => typeof id === "string") : []);

/**
 * The counts a dialog sent, as whole numbers over none.
 * @param {unknown} value
 * @returns {Fetched[]}
 */
function thingsOf(value) {
  if (!Array.isArray(value)) return [];
  return value.map((/** @type {Record<string, unknown>} */ { id, n, name }) => ({ id: typeof id === "string" ? id : "", n: Math.trunc(Number(n)) || 0, name: typeof name === "string" ? name : "" })).filter(({ n }) => n > 0);
}

/**
 * Members out of the ranks and into the base, their own tokens taken in first.
 * @param {Party} formation
 * @param {string[]} actorIds
 * @param {import("./base-logic.mjs").Errand} [trip]
 */
async function send(formation, actorIds, trip) {
  const out = formation.members.filter((member) => actorIds.includes(member.actorId ?? "") && isMemberDeployed(member));
  if (out.length > 0) await recallMembers(formation, { members: out });
  await patchFormation(formation.id, (/** @type {Party} */ record) => {
    for (const actorId of actorIds) sendToBase(/** @type {{members: Cell[]}} */ (record), actorId, trip);
  });
}

/**
 * Members back into the ranks, whoever stands out beside the base taken in.
 * @param {Party} formation
 * @param {(member: Cell) => boolean} which
 */
async function bringBack(formation, which) {
  const coming = formation.members.filter((member) => atBase(member) && which(member));
  const out = coming.filter(isMemberDeployed);
  if (out.length > 0) {
    await recallMembers(formation, { members: out });
    await gatherRecalled(formation, out);
  }
  const ids = new Set(coming.map(({ actorId }) => actorId));
  await patchFormation(formation.id, (/** @type {Party} */ record) => {
    backInRanks(/** @type {{members: Cell[]}} */ (record), (member) => ids.has(member.actorId));
  });
}

/**
 * A camp of the party's own beside its token: a place that keeps goods, open for every seat to read.
 * @param {Party} formation
 * @param {string} name
 */
async function makeCampPlace(formation, name) {
  const token = partyToken(formation);
  if (!token?.parent) return null;
  const place = /** @type {Actor.Stored|undefined} */ (await Actor.create(/** @type {never} */ ({
    name,
    type: LOCATION_TYPE,
    img: CAMP_ICON,
    prototypeToken: { texture: { src: CAMP_ICON } },
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER },
    flags: { [MODULE_ID]: { [STORAGE_KEY]: { provider: true }, [PARTY_CAMP_FLAG]: true } },
  })));
  if (!place) return null;
  const stood = /** @type {{token: TokenDocument|null}} */ (await standMarker(place, token.parent, token));
  return { placeUuid: place.uuid, tokenUuid: stood.token?.uuid ?? "" };
}

/** @type {Press} */
async function setUp(formation, { name, vehicleUuid, actorIds }, may) {
  if (baseOf(formation)) return refused("stands");
  if (!partyToken(formation)) return refused("noToken");
  const called = typeof name === "string" ? name.trim() : "";
  /** @type {{placeUuid: string, tokenUuid: string}|null} */
  let stood = null;
  if (typeof vehicleUuid === "string" && vehicleUuid) {
    const wagon = /** @type {{uuid: string, id: string}[]} */ (/** @type {unknown} */ (partyCarriers(formation))).find(({ uuid }) => uuid === vehicleUuid);
    if (!wagon || !may(wagon.id)) return refused("notYours");
    const made = /** @type {{ok: boolean, markerUuid?: string|null}} */ (await deployVehicle(/** @type {never} */ (wagon)));
    if (made.ok) stood = { placeUuid: wagon.uuid, tokenUuid: made.markerUuid ?? "" };
  } else stood = await makeCampPlace(formation, called || formation.name);
  if (!stood) return refused("failed");
  const base = { ...stood, name: called };
  await patchFormation(formation.id, (/** @type {Party} */ record) => {
    record.base = base;
  });
  await send(formation, idsOf(actorIds).filter(may));
  return done;
}

/** @type {Press} */
async function stay(formation, { actorIds }, may) {
  if (!baseOf(formation)) return refused("none");
  const staying = idsOf(actorIds).filter(may);
  if (staying.length === 0) return refused("nobody");
  await send(formation, staying);
  return done;
}

/** @type {Press} */
async function gear(formation, { actorId, things }, may) {
  const place = baseOf(formation)?.place;
  if (!place) return refused("none");
  const actor = typeof actorId === "string" && may(actorId) ? /** @type {Actor.Stored|null} */ (memberActorById(formation, actorId)) : null;
  if (!actor) return refused("notYours");
  const spec = thingsOf(things).map(({ id, n }) => ({ id, quantity: n }));
  if (spec.length === 0) return refused("nothing");
  const moved = await stash(actor, place, spec, { quiet: true });
  return moved.ok ? done : refused("failed");
}

/** @type {Press} */
async function errand(formation, { actorId, things, there, back }, may) {
  if (!baseOf(formation)) return refused("none");
  if (typeof actorId !== "string" || !may(actorId)) return refused("notYours");
  const out = Math.trunc(Number(there));
  const home = Math.trunc(Number(back));
  if ([out, home].some((turns) => Number.isNaN(turns) || turns <= 0)) return refused("turns");
  const from = formation.clock.turnsTotal;
  await send(formation, [actorId], { from, there: from + out, back: from + out + home, fetch: thingsOf(things) });
  return done;
}

/** @type {Press} */
async function rejoin(formation, { actorIds }, may) {
  const coming = new Set(idsOf(actorIds).filter(may));
  if (coming.size === 0) return refused("nobody");
  await bringBack(formation, ({ actorId = "" }) => coming.has(actorId));
  return done;
}

/**
 * Whoever keeps the base stands out on the map beside it, for a fight there, or goes back in.
 * @type {Press}
 */
async function standOut(formation) {
  const token = baseOf(formation)?.token;
  if (!token) return refused("none");
  const keepers = formation.members.filter((member) => member.base && !member.base.errand);
  const out = keepers.filter(isMemberDeployed);
  if (out.length > 0) await recallMembers(formation, { members: out });
  else await deployMembers(formation, /** @type {never} */ ({ members: keepers, withDown: true, from: { sceneId: token.parent?.id, tokenId: token.id } }));
  return done;
}

/**
 * Stand the base's token beside the party's, on whichever scene that is.
 * @param {import("./base-errands.mjs").Base} base
 * @param {TokenDocument} token the party's own
 * @returns {Promise<string>} its uuid, or "" where none could be stood
 */
async function moveToken({ place, token: old }, token) {
  const scene = /** @type {Scene} */ (token.parent);
  if (old?.parent === scene) {
    await old.update(/** @type {never} */ (markerSpot(scene, token, place.prototypeToken)));
    return old.uuid ?? "";
  }
  const { token: stood } = /** @type {{token: TokenDocument|null}} */ (await standMarker(place, scene, token));
  if (!stood) return "";
  await old?.delete();
  if (deploymentOf(place)) await place.update(/** @type {never} */ ({ [`${DEPLOYED_PATH}.tokenUuid`]: stood.uuid }));
  return stood.uuid ?? "";
}

/** @type {Press} */
async function move(formation) {
  const base = baseOf(formation);
  const token = partyToken(formation);
  if (!base) return refused("none");
  if (!token) return refused("noToken");
  const tokenUuid = await moveToken(base, token);
  await patchFormation(formation.id, (/** @type {Party} */ record) => {
    record.base = { name: record.base?.name ?? "", placeUuid: base.place.uuid, tokenUuid };
  });
  return done;
}

/**
 * Give the stores back to the members who left them.
 * @param {Party} formation
 * @param {Actor.Stored} place
 */
async function handBack(formation, place) {
  for (const member of formation.members) {
    const actor = /** @type {Actor.Stored|null} */ (member.actorId ? getMemberActor(member) : null);
    if (!actor) continue;
    const theirs = thingsAt(place).filter((item) => rowOwnerOf(item) === actor.uuid && !containedInOf(item));
    if (theirs.length > 0) await retrieve(place, actor, theirs.map((item) => ({ id: item.id, quantity: stackCountOf(item) ?? 1 })));
  }
}

/**
 * One party again. An emptied camp is taken down; one that still holds goods
 * keeps its place on the map, no longer the party's base.
 * @type {Press}
 */
async function gather(formation, { stores }) {
  await bringBack(formation, () => true);
  const base = baseOf(formation);
  if (base && stores === true) await handBack(formation, base.place);
  if (base && deploymentOf(base.place)) await strikeVehicle(base.place);
  else if (base && !hasStoredGoods(base.place)) {
    await base.token?.delete();
    await base.place.delete();
  }
  await patchFormation(formation.id, (/** @type {Party} */ record) => {
    record.base = null;
  });
  return done;
}

/** @type {Readonly<Record<string, Press>>} */
const PRESSES = Object.freeze({ setUp, stay, gear, errand, rejoin, standOut, move, gather });

/** The presses that are the Judge's alone. */
const JUDGES = new Set(["standOut", "move", "gather"]);

/**
 * Make one press on the base for the user who asked.
 * @param {unknown} party
 * @param {User} user
 * @param {unknown} payload
 * @returns {Promise<Answer>}
 */
export async function baseRelay(party, user, payload) {
  const args = /** @type {Args & {op?: unknown}} */ (payload);
  const op = typeof args.op === "string" ? args.op : "";
  const press = Object.hasOwn(PRESSES, op) ? PRESSES[op] : undefined;
  /** @type {unknown} */
  const held = getFormation(/** @type {Party} */ (party).id);
  const formation = /** @type {Party|null} */ (held);
  if (!press || !formation) return refused("failed");
  if (!user.isGM && (JUDGES.has(op) || !userOwnsMember(formation, user))) return refused("notYours");
  if (formation.combat?.active) return refused("fight");
  const may = (/** @type {string} */ actorId) => user.isGM || /** @type {Actor.Stored|null} */ (fromUuidSync(`Actor.${actorId}`))?.testUserPermission(user, "OWNER") === true;
  return press(formation, args, may);
}
