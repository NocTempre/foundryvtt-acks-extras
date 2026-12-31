// @ts-check
/* global game, Hooks */
/**
 * One actor attached to another, in a stated role — a rider, a passenger, a
 * draft animal in harness, a rower, cargo lashed on. Modelled once here
 * rather than per feature.
 *
 * The binding is a flag on the ATTACHED actor naming its carrier, never a
 * roster on the carrier: one writer per fact, and one flag per actor makes
 * the attachments a forest by construction, which is what lets
 * `carrierChain` walk it and `attach` refuse a cycle.
 *
 * The flag carries `{uuid, role, station, kind}`:
 *  - `role` is the PHYSICS — which of ATTACH_ROLES applies, deciding weight
 *    and pace;
 *  - `station` is the JOB — "driver", "rowers", "captain", or a vehicle's own
 *    `crew.roles[].key` — meaningful only to the carrier that assigned it;
 *  - `kind` is the draft equivalence class for an animal in harness, kept
 *    here so unharnessing and re-harnessing does not re-guess it.
 * Older flags carry only `{uuid, role}` and read fine: absent fields are null.
 */
import { MODULE_ID } from "./constants.mjs";
import { resolveActorSync } from "./storage-read.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { isPrimaryGM } from "./util.mjs";

/** The flag an attached actor carries: `{uuid, role, station, kind}`. */
export const ATTACH_FLAG = "attachedTo";

/** The most carriers a chain walk follows. */
const CHAIN_LIMIT = 10;

/** @typedef {"rider" | "passenger" | "draft" | "crew" | "cargo"} AttachRole */
/** @typedef {{uuid: string, role: AttachRole, station: string | null, kind: string | null}} Attachment */
/** @typedef {{uuid?: string | null | undefined} | null | undefined} MaybeCarrier */

/** @typedef {{uuid?: string | null, getFlag?(scope: string, key: string): unknown}} AttachActor the part of an actor that carries a binding */
/** @typedef {AttachActor & {setFlag(scope: string, key: string, value: unknown): Promise<unknown>, unsetFlag(scope: string, key: string): Promise<unknown>}} FlagActor an actor whose binding is written */
/** @typedef {AttachActor | null | undefined} MaybeActor */
/** @typedef {{uuid: string | null, actorId: string | null, actorLink: boolean, _source: {delta?: {flags?: unknown} | null}}} BoundToken a token document as the index reads it */

/**
 * The world's actors, or undefined before there is a world to read.
 * @returns {typeof game.actors | undefined}
 */
function worldActors() {
  return typeof game === "undefined" ? undefined : game.actors;
}

/**
 * The five ways one actor rides on, in, or ahead of another.
 *
 * `bearsWeight` says whether the attached actor's mass counts against the
 * carrier's load; crew are the stated exception (RR ch. 7). `cargo` is for
 * actor-shaped freight, which weighs like cargo because it is cargo.
 *
 * `setsPace` says whether the carrier's speed replaces the attached actor's
 * when a party reckons its slowest member.
 */
export const ATTACH_ROLES = Object.freeze({
  rider: { label: "ACKS-LIB.attach.rider", bearsWeight: true, setsPace: true },
  passenger: { label: "ACKS-LIB.attach.passenger", bearsWeight: true, setsPace: true },
  draft: { label: "ACKS-LIB.attach.draft", bearsWeight: false, setsPace: true },
  crew: { label: "ACKS-LIB.attach.crew", bearsWeight: false, setsPace: true },
  cargo: { label: "ACKS-LIB.attach.cargo", bearsWeight: true, setsPace: true },
});

/**
 * @param {MaybeCarrier} doc
 * @returns {string | null}
 */
const uuidOf = (doc) => doc?.uuid ?? null;

/**
 * Whether a stored role names one of ATTACH_ROLES.
 * @param {unknown} role
 * @returns {role is AttachRole}
 */
const isAttachRole = (role) => typeof role === "string" && Object.hasOwn(ATTACH_ROLES, role);

/**
 * The raw binding on this actor, or null.
 * @param {MaybeActor} actor
 * @returns {Attachment | null}
 */
export function attachmentOf(actor) {
  /** @type {unknown} */
  const f = actor?.getFlag?.(MODULE_ID, ATTACH_FLAG);
  if (!isRecord(f)) return null;
  const { uuid, role, station, kind } = f;
  if (typeof uuid !== "string" || !uuid) return null;
  return {
    uuid,
    role: isAttachRole(role) ? role : "passenger",
    station: typeof station === "string" && station ? station : null,
    kind: typeof kind === "string" && kind ? kind : null,
  };
}

/**
 * The actor this one is attached to, or null.
 * @param {MaybeActor} actor
 * @returns {Actor.Implementation | null}
 */
export function carrierOf(actor) {
  const a = attachmentOf(actor);
  if (!a) return null;
  return resolveActorSync(a.uuid);
}

/**
 * The chain of carriers above this actor, nearest first: the horse, then the
 * wagon the horse is harnessed to. Bounded and cycle-safe — a hand-edited
 * world cannot hang a render loop here.
 * @param {MaybeActor} actor
 * @returns {Actor.Implementation[]}
 */
export function carrierChain(actor) {
  /** @type {Actor.Implementation[]} */
  const chain = [];
  /** @type {Set<string | null>} */
  const seen = new Set();
  let cur = carrierOf(actor);
  while (cur && !seen.has(cur.uuid) && chain.length < CHAIN_LIMIT) {
    chain.push(cur);
    seen.add(cur.uuid);
    cur = carrierOf(cur);
  }
  return chain;
}

/**
 * The carrier whose own legs, wheels or hull actually move: the top of the
 * chain. A rider whose horse is in a wagon's traces travels at the WAGON's
 * pace, and this is the one answer that says so.
 * @param {MaybeActor} actor
 * @returns {Actor.Implementation | null}
 */
export function rootCarrierOf(actor) {
  return carrierChain(actor).at(-1) ?? null;
}

/**
 * Is this actor attached at all, or in a particular role?
 * @param {MaybeActor} actor
 * @param {AttachRole | null} [role]
 * @returns {boolean}
 */
export function isAttached(actor, role = null) {
  const a = attachmentOf(actor);
  return a !== null && (!role || a.role === role);
}

/* -------------------------------------------------------------------- */
/*  The reverse index — a CACHE, never truth                            */
/* -------------------------------------------------------------------- */

/**
 * carrier uuid → Set of attached actor uuids, world actors first. The flag on
 * the attached actor remains the only truth — every index hit is re-verified
 * against it, so a stale index costs a wasted lookup, never a wrong answer.
 * Invalidated whole whenever an attachment may have appeared; rebuilt lazily
 * on the next read.
 * @type {Map<string, Set<string | null>> | null}
 */
let index = null;

/**
 * This module's scope inside a `flags` object, or undefined.
 * @param {unknown} flags
 * @returns {unknown}
 */
function scopeIn(flags) {
  return isRecord(flags) ? flags[MODULE_ID] : undefined;
}

/**
 * The attachment flag inside a `flags` object, or undefined.
 * @param {unknown} flags
 * @returns {unknown}
 */
function ownFlag(flags) {
  const mine = scopeIn(flags);
  return isRecord(mine) ? mine[ATTACH_FLAG] : undefined;
}

/**
 * The carrier an unlinked token's OWN delta binds its actor to, or null. A
 * flag the token only inherits from its base actor is the base's binding, and
 * the base is the one body attached by it, however many copies are placed.
 * Read from the delta's source, so no synthetic actor is built to answer.
 * @param {BoundToken | null | undefined} token
 * @returns {string | null}
 */
function tokenBinding(token) {
  if (!token || token.actorLink) return null;
  const flag = ownFlag(token._source.delta?.flags);
  return isRecord(flag) && typeof flag["uuid"] === "string" ? flag["uuid"] : null;
}

/**
 * The uuid an unlinked token's actor carries.
 * @param {BoundToken} token
 * @returns {string}
 */
const tokenActorUuid = (token) => `${token.uuid}.Actor.${token.actorId}`;

/**
 * Every carrier uuid with the uuids bound to it, read from the world's actors and its scenes' unlinked tokens.
 * @returns {Map<string, Set<string | null>>}
 */
function buildIndex() {
  /** @type {Map<string, Set<string | null>>} */
  const map = new Map();
  /**
   * @param {string} carrierUuid
   * @param {string | null} uuid
   */
  const add = (carrierUuid, uuid) => {
    const bound = map.get(carrierUuid) ?? new Set();
    bound.add(uuid);
    map.set(carrierUuid, bound);
  };
  for (const a of game.actors) {
    const at = attachmentOf(a);
    if (at) add(at.uuid, a.uuid);
  }
  for (const scene of game.scenes) {
    for (const token of scene.tokens) {
      const carrierUuid = tokenBinding(token);
      if (carrierUuid) add(carrierUuid, tokenActorUuid(token));
    }
  }
  return map;
}

const invalidateIndex = () => {
  index = null;
};

/**
 * Everyone attached to this carrier, optionally filtered by role: world
 * actors, then unlinked tokens' own actors. Derived by asking the attached
 * rather than reading a stored list, so the two can never disagree; the index
 * only says where to look.
 * @param {MaybeCarrier} carrier
 * @param {AttachRole | null} [role]
 * @returns {Actor.Implementation[]}
 */
export function attachedTo(carrier, role = null) {
  const uuid = uuidOf(carrier);
  if (!uuid || !worldActors()) return [];
  index ??= buildIndex();
  const keys = index.get(uuid);
  if (!keys?.size) return [];
  /** @type {Actor.Implementation[]} */
  const out = [];
  for (const key of keys) {
    const a = resolveActorSync(key);
    // A token linked since resolves to its base actor, which answers for itself.
    if (a?.uuid !== key) continue;
    const at = attachmentOf(a); // verify: the flag is the truth
    if (at?.uuid === uuid && (!role || at.role === role)) out.push(a);
  }
  return out;
}

/**
 * Keeps the index honest and the world tidy. Registered once by lib's
 * module.mjs:
 *  - any actor create/delete, or an update touching the flag, drops the index.
 *    A token actor's flag write is an ActorDelta update, and core calls
 *    `updateActor` for it on every client;
 *  - a token or scene created already holding a bound token, and a token
 *    linked, re-pointed or given the flag through its own document, drop it
 *    too. A token or scene deleted leaves only stale entries, which the read
 *    drops;
 *  - when a CARRIER actor is deleted, the primary GM's client detaches
 *    everyone who was attached to it — a dangling uuid already reads as
 *    unattached, but left in place it would rebind if the id were ever
 *    reused, and it dirties every scan until then.
 */
export function registerAttachmentIndex() {
  /**
   * @param {unknown} changed
   * @returns {boolean}
   */
  const touchesFlag = (changed) => {
    const mine = isRecord(changed) ? scopeIn(changed["flags"]) : undefined;
    return isRecord(mine) && ATTACH_FLAG in mine;
  };
  Hooks.on("createActor", invalidateIndex);
  Hooks.on("updateActor", (_actor, changed) => {
    if (touchesFlag(changed)) invalidateIndex();
  });
  Hooks.on("createToken", (token) => {
    if (tokenBinding(token)) invalidateIndex();
  });
  Hooks.on("createScene", (scene) => {
    if (scene.tokens.some((token) => tokenBinding(token) !== null)) invalidateIndex();
  });
  Hooks.on("updateToken", (_token, changed) => {
    if ("actorLink" in changed || "actorId" in changed || touchesFlag(changed.delta)) invalidateIndex();
  });
  Hooks.on("deleteActor", (actor) => {
    invalidateIndex();
    if (isPrimaryGM()) void detachAllFrom(actor);
  });
}

/**
 * Detach everyone attached to a deleted carrier; a failure is warned, never thrown.
 * @param {Actor.Implementation} actor
 * @returns {Promise<void>}
 */
async function detachAllFrom(actor) {
  try {
    for (const a of attachedTo(actor)) await a.unsetFlag(MODULE_ID, ATTACH_FLAG);
  } catch (error) {
    console.warn(`${MODULE_ID} | attachment cleanup failed for "${actor.name}"`, error);
  }
}

/* -------------------------------------------------------------------- */
/*  Writes                                                              */
/* -------------------------------------------------------------------- */

/**
 * Attach one actor to another. Attaching again simply moves them.
 *
 * The cycle guard walks the WHOLE chain: a carrier cannot be loaded into
 * anything it is carrying, however many levels down — a wagon does not ride
 * in the canoe it carries, even via a horse.
 *
 * @param {FlagActor | null | undefined} actor
 * @param {MaybeActor} carrier
 * @param {string} [role] one of ATTACH_ROLES
 * @param {object} [extra]
 * @param {string | null} [extra.station] the job at the carrier ("driver", "rowers", …)
 * @param {string | null} [extra.kind] draft equivalence class for an animal in harness
 * @returns {Promise<{ok: true, role: AttachRole} | {ok: false, reason: string}>}
 */
export async function attach(actor, carrier, role = "passenger", { station = null, kind = null } = {}) {
  const uuid = uuidOf(carrier);
  if (!actor || !uuid) return { ok: false, reason: "missing" };
  if (actor.uuid === uuid) return { ok: false, reason: "itself" };
  if (!isAttachRole(role)) return { ok: false, reason: "unknownRole" };
  if (carrierChain(carrier).some((c) => c.uuid === actor.uuid)) return { ok: false, reason: "circular" };
  await actor.setFlag(MODULE_ID, ATTACH_FLAG, { uuid, role, station, kind });
  return { ok: true, role };
}

/**
 * Detach one actor.
 * @param {FlagActor | null | undefined} actor
 * @returns {Promise<{ok: true} | {ok: false, reason: string}>}
 */
export async function detach(actor) {
  if (!actor || !isAttached(actor)) return { ok: false, reason: "notAttached" };
  await actor.unsetFlag(MODULE_ID, ATTACH_FLAG);
  return { ok: true };
}

/** @typedef {Attachment & {actor: string | null}} ArrangementRow */

/**
 * The arrangement, as a plain record — who was attached to what, in which
 * role, at which station. Stored so it can be put back exactly (see
 * `restoreArrangement`).
 * @param {Iterable<AttachActor> | null} [actors] the actors to read; the world's by default
 * @returns {ArrangementRow[]}
 */
export function snapshotArrangement(actors = null) {
  const pool = actors ?? worldActors() ?? [];
  return [...pool].flatMap((a) => {
    const at = attachmentOf(a);
    return at ? [{ actor: a.uuid ?? null, ...at }] : [];
  });
}

/**
 * Put a snapshot back. Actors that have since vanished are skipped.
 * @param {{actor: string, uuid: string, role: string, station?: string | null, kind?: string | null}[]} [snapshot] rows from `snapshotArrangement`, which may predate `station` and `kind`
 * @returns {Promise<number>} how many were put back
 */
export async function restoreArrangement(snapshot = []) {
  let restored = 0;
  for (const row of snapshot) {
    const actor = resolveActorSync(row.actor);
    const carrier = resolveActorSync(row.uuid);
    if (!actor || !carrier) continue;
    await attach(actor, carrier, row.role, { station: row.station ?? null, kind: row.kind ?? null });
    restored++;
  }
  return restored;
}
