/* global game, foundry, ui, Actor, CONST, Hooks */
import { rootCarrierOf, attachmentOf, carrierChain, ATTACH_ROLES } from "../lib/attachment.mjs";
import { landSpeed } from "../vehicles/vehicle-speed.mjs";
import { draftPullOf } from "../vehicles/occupants.mjs";
import { holdOf } from "../vehicles/hold.mjs";
import { isEngine } from "../vehicles/engine.mjs";
import { VEHICLE_TYPE } from "../vehicles/constants.mjs";
import { borneWeight6, creatureLoad, load6, loadStone, speedsOf } from "../lib/capacity.mjs";
import { STONE } from "../lib/item-model.mjs";
import { tenths } from "../lib/util.mjs";
import {
  carriedBody,
  DEFAULT_PARTY_IMAGE,
  FLAG_FORMATION_ID,
  MODULE_ID,
  PARTY_TOKEN_SHAPES,
  ROLES,
  ROLE_GEAR,
  ROLE_HAND_COST,
  ROLE_LABELS,
  SETTING_PARTY_TOKEN_SHAPE,
} from "./constants.mjs";
import { holdsAbility } from "./ability-bridge.mjs";
import { SUMMON_COPY_FLAG, isTemporaryAlly, summonOfData } from "../lib/summons-logic.mjs";
import { KEEP_HIT_POINTS_OPTION } from "../lib/constants.mjs";
import { atRestKnown } from "./at-rest.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { atBase, awayOf, baseLast, marchLength } from "./base-logic.mjs";
import { bodyCount, isGroupActor } from "../lib/group-logic.mjs";
import { bodyDown, tokenHasStatus, tokenHitPoints } from "../lib/hp-logic.mjs";
import { canSeeInDark } from "../lib/senses.mjs";
import { LIGHT_STATE, actorFlagLights, lightLevelOf, magicLights, sceneIsDark, writeActorLights } from "../lib/light.mjs";
import { isNightNow } from "../lib/world-time.mjs";
import { conditionValues, speedMath } from "../lib/conditions.mjs";
import { carriesItem, findCarried } from "../lib/item-model.mjs";
import { capacityStone, explorationSpeedBearing, movementBearing } from "../lib/capacity.mjs";
import { isMonsterChassis } from "../lib/actor-read.mjs";
import { placeBodies } from "../lib/body-placement.mjs";
import { equipForRole } from "./judge-override.mjs";
import { ACTOR_TYPE, ITEM_TYPE } from "../lib/vocab.mjs";
import { clearShadows } from "./shadow.mjs";
import { sceneFeetPerCell } from "../lib/distance-units.mjs";
import { combatSpeedAtPace } from "../lib/capacity.mjs";
import { roundsPerTurn } from "../lib/time-unit.mjs";
import { saveSubgroupRoles, takeSubgroupRoles } from "./subgroups.mjs";
import { serialLane } from "../lib/lanes.mjs";
import { formationSets, refuseQuiet } from "./rules.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { storedPosition } from "../lib/token-centre.mjs";
import { isSceneLeaving, isTokenLeaving } from "../lib/leaving.mjs";

/** World-setting key holding all formation records, keyed by formation id. */
export const SETTING_FORMATIONS = "formations";

/**
 * A formation record (plain object, persisted in a world setting):
 * {
 *   id: string,
 *   name: string,
 *   actorId: string|null,   // dedicated party actor
 *   sceneId: string|null,   // scene holding the party token
 *   tokenId: string|null,   // the party token on that scene
 *   members: [{ actorId, roles: string[], tokenData: object|null }],
 *   subgroups: [{ id, name, members: [{ actorId, roles }] }],  // optional; subgroups.mjs
 *   lights:  [{ id, type, bearerId, remaining, lit }],
 *   clock: {
 *     turnsTotal: number,      // dungeon turns elapsed since formation created
 *     turnsSinceRest: number,  // exploration/combat turns since last rest
 *     encounterCounter: number,// turns since last wandering-monster throw
 *     carryFeet: number,       // movement distance not yet worth a full turn
 *     winded: boolean,
 *     paused: boolean,         // suspend movement-driven turn tracking
 *   },
 * }
 *
 * Marching order is the order of `members`. All mutation happens on a GM
 * client; the world setting propagates state to everyone else.
 */

/* -------------------------------------------- */
/*  Storage                                     */
/* -------------------------------------------- */

/** Every formation, as a deep copy the caller may mutate before saving it back. */
export function getFormations() {
  const all = {};
  for (const [id, record] of Object.entries(readFormations())) all[id] = handOut(record);
  return all;
}

/**
 * What each handed-out copy was read as, keyed by the copy. `updateFormation`
 * writes only what a copy changed since then, so a copy carries one only when
 * it is handed out by the model. A writer's own clone or spread of a copy has
 * none, and is written whole.
 */
const readAs = new WeakMap();
/** @typedef {{members: ({actorId?: string, blank?: boolean, roles?: string[]} | null)[], subgroups?: unknown}} MemberRecord a stored party, as a joining reads it */

/**
 * The party's name: the linked party actor's, the one identity a Judge renames
 * in the Actors sidebar, else the record's own where no actor is linked. Every
 * reader of a name goes through a copy `handOut` made or through this.
 * @param {{name?: string, actorId?: string|null}|null} record a record, stored or copied
 */
export function partyName(record) {
  return (record?.actorId ? game.actors?.get?.(record.actorId)?.name : null) ?? record?.name;
}

/**
 * A deep copy of a stored record that remembers what it was read as. Both
 * carry the party's current name (`partyName`), so a rename is no change of
 * the copy's and is never written back to the record.
 */
function handOut(record) {
  const copy = foundry.utils.deepClone(record);
  if (copy && typeof copy === "object") {
    const name = partyName(copy);
    if (name !== undefined) copy.name = name;
    readAs.set(copy, foundry.utils.deepClone(copy));
  }
  return copy;
}

/**
 * The stored blob itself — no copy, and therefore read-only. Mutating a
 * record from here edits the live setting cache without ever persisting
 * it, and the next save writes the mutation as if it had been asked for.
 * Exists because cloning is expensive for a hot read path that never
 * writes (a token moving, a loadout recomputing, a scene sweep).
 */
export function readFormations() {
  return game.settings.get(MODULE_ID, SETTING_FORMATIONS) ?? {};
}

/** Returns the stored formation with this id, or null. */
export function getFormation(id) {
  const record = id ? readFormations()[id] : null;
  return record ? handOut(record) : null;
}

/** The formation an actor is a member of, or null. (An actor is in at most one.) */
export function getFormationForActor(actorId) {
  if (!actorId) return null;
  for (const f of Object.values(readFormations())) {
    // Callers write to what they get back (the equipment sheet lights a torch
    // through it), so the match is copied even though the search is not.
    if (f?.members?.some((m) => m?.actorId === actorId)) return handOut(f);
  }
  return null;
}

/**
 * The formation whose train includes this carrier — the party riding it,
 * leading it, or harnessed to it — or null. Carriers are never members, so
 * the answer runs through each member's carrier chain, the walk `buildTrain`
 * makes.
 */
export function formationCarrying(carrier) {
  if (!carrier?.uuid) return null;
  for (const f of Object.values(readFormations())) {
    for (const member of f?.members ?? []) {
      if (member?.blank || !member?.actorId) continue;
      const actor = getMemberActor(member);
      if (actor && carrierChain(actor).some((c) => c?.uuid === carrier.uuid)) return handOut(f);
    }
  }
  return null;
}

/** How many light sources the actor is bearing in hand — see `handsOccupied`. */
export function heldLightCount(actorId) {
  return handsOccupied(actorId).lights;
}

/**
 * Every hand the party sheet says this actor already has full, and why.
 *
 * TWO SOURCES, one answer, because the equipment feature reads the total in a
 * single question:
 *  - **lights** — a source is in hand while it burns, and while a lantern is
 *    shuttered but still carried. A fully doused one is stowed and gives the
 *    hand back.
 *  - **mapping** — the mapper works with a quill in one hand and parchment in
 *    the other for as long as the role is held (RR p. 266, one hand per piece
 *    of kit).
 * @returns {{lights: number, mapping: number, total: number}}
 */
export function handsOccupied(actorId) {
  const busy = { lights: 0, mapping: 0, total: 0 };
  if (!actorId) return busy;
  for (const f of Object.values(readFormations())) {
    for (const l of f?.lights ?? []) {
      if (l.bearerId === actorId && (l.lit || l.shielded)) busy.lights++;
    }
    for (const m of f?.members ?? []) {
      if (m?.actorId !== actorId) continue;
      for (const role of m.roles ?? []) busy.mapping += ROLE_HAND_COST[role] ?? 0;
    }
  }
  busy.total = busy.lights + busy.mapping;
  return busy;
}

/**
 * The kit this actor holds for a role that costs hands, as item ids in the
 * order the hands take them — for the mapper, the quill then the parchment
 * (`ROLE_GEAR`, one hand per piece). Empty when no formation has the actor in
 * such a role, or the actor carries none of the kit. The equipment feature
 * lists these at the hands the role has already filled, so a hand count it
 * quotes is explained by a row.
 * @returns {string[]}
 */
export function kitInHand(actorId) {
  const ids = [];
  if (!actorId) return ids;
  const actor = game.actors?.get?.(actorId);
  if (!actor) return ids;
  for (const f of Object.values(readFormations())) {
    for (const m of f?.members ?? []) {
      if (m?.actorId !== actorId) continue;
      for (const role of m.roles ?? []) {
        if (!(ROLE_HAND_COST[role] > 0)) continue;
        for (const spec of ROLE_GEAR[role] ?? []) {
          const item = findCarried(actor, spec.pattern);
          if (item && !ids.includes(item.id)) ids.push(item.id);
        }
      }
    }
  }
  return ids;
}

/**
 * Every light this actor carries as a formation member, or **null** when they
 * belong to no formation.
 *
 * Null is load-bearing: it is how `lib/light.mjs` distinguishes "a member who
 * happens to carry nothing" (an empty array — stay dark) from "not a member,
 * read the actor's own flag instead". Returning `[]` for both would leave every
 * standalone torch unlit.
 */
export function lightsForBearer(actorId) {
  if (!actorId) return null;
  let found = null;
  for (const f of Object.values(readFormations())) {
    if (!f?.members?.some((m) => m?.actorId === actorId)) continue;
    found ??= [];
    // Shallow copies: the search reads the stored blob directly, and a light
    // handed out of here must not be an editable handle on the setting cache.
    for (const l of f.lights ?? []) {
      if (l.bearerId === actorId) found.push({ ...l });
    }
  }
  return found;
}

/**
 * Every formation's light entries, by formation id, as shallow copies: the
 * carried-light figure (`lib/carried-light-figure.mjs`) reads them through the
 * shared namespace to recompute their radii.
 */
export function lightRecords() {
  /** @type {Record<string, Array<Record<string, unknown>>>} */
  const found = {};
  for (const [id, record] of Object.entries(/** @type {Record<string, unknown>} */ (readFormations()))) {
    const lights = isRecord(record) && Array.isArray(record["lights"]) ? record["lights"] : [];
    found[id] = lights.filter(isRecord).map((light) => ({ ...light }));
  }
  return found;
}

/**
 * Store radii on formation light entries, `{formationId: [{id, bright, dim}]}`, in one write: an entry the record no longer holds is skipped, and a record whose entries already hold the radii is not written.
 * @param {Record<string, Array<{id: string, bright: number | null, dim: number | null}>>} radii
 */
export async function storeLightRadii(radii) {
  const ids = Object.keys(radii);
  return patchFormations(ids, (/** @type {{lights?: Array<{id?: string, bright?: unknown, dim?: unknown}>}} */ record, /** @type {string} */ id) => {
    let changed = false;
    for (const light of record.lights ?? []) {
      const own = radii[id]?.find((candidate) => candidate.id === light.id);
      if (!own || (light.bright === own.bright && light.dim === own.dim)) continue;
      light.bright = own.bright;
      light.dim = own.dim;
      changed = true;
    }
    return changed ? undefined : false;
  });
}

/**
 * Every write to the formations setting funnels through one queue, so two
 * async flows can never interleave their read-modify-write halves. A rejected
 * save does not hold the next one.
 */
const enqueueSave = serialLane();

/**
 * The one way the ledger is written. `mutate` receives the ledger read INSIDE
 * the lock and returns `false` to write nothing; the lock and the read are a
 * single act here so no writer can hold a copy from before its turn in the
 * queue. Every exported writer below goes through this.
 */
function commit(mutate) {
  return enqueueSave(async () => {
    const all = foundry.utils.deepClone(readFormations());
    const result = await mutate(all);
    if (result === false) return false;
    for (const record of Object.values(all)) baseLast(record);
    await game.settings.set(MODULE_ID, SETTING_FORMATIONS, all);
    return result;
  });
}

/**
 * A whole-record write: refuses a record the ledger no longer holds rather
 * than putting it back. Only `createFormation` inserts. A copy the model
 * handed out writes only what it changed since it was read (`applyChanges`)
 * onto the record read inside the lock, so a field a patch moved while the
 * caller awaited keeps the patch's value unless this copy changed it too; the
 * copy then counts as read as it was written. A copy with no read on record
 * is written whole.
 *
 * The party token's linkage is not the copy's to write: the ledger's
 * `sceneId` and `tokenId` stand over the copy's, and where they name another
 * token, so does the ledger's `clock.lastPosition`. A teleport, a deletion or
 * an adoption heard while the caller awaited moves the linkage by patch, and
 * only a patch moves it. The copy is brought into line, so a later write from
 * it agrees.
 *
 * Nor is a member's deployment (`DEPLOYMENT_FIELDS`): each member the ledger
 * also holds, matched by actor, keeps the ledger's, and only
 * `patchDeployments` or a patch moves it.
 */
export async function updateFormation(formation) {
  await commit((all) => {
    const stored = all[formation.id];
    if (!stored) return false;
    const read = readAs.get(formation);
    takeStoredLinkage(formation, stored);
    takeStoredDeployments(formation, stored);
    if (!read) {
      all[formation.id] = formation;
      return;
    }
    // The read is brought into line as the copy was, so what the line moved in
    // the copy is not taken for the writer's own change.
    takeStoredLinkage(read, stored);
    takeStoredDeployments(read, stored);
    applyChanges(read, formation, stored);
  });
  readAs.set(formation, foundry.utils.deepClone(formation));
  return formation;
}

/** A plain record or sub-record: not a list, not null, not a document. */
function isPlain(value) {
  return Object.prototype.toString.call(value) === "[object Object]";
}

/** Equal as stored: key order is not compared, and an undefined key is an absent one. */
function sameStored(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => sameStored(v, b[i]));
  if (!isPlain(a) || !isPlain(b)) return false;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!sameStored(a[key], b[key])) return false;
  }
  return true;
}

/** A list of records each keyed by a distinct string `id` (lights, spells). */
function isIdList(value) {
  if (!Array.isArray(value)) return false;
  const ids = new Set();
  for (const el of value) {
    if (!isPlain(el) || typeof el.id !== "string" || ids.has(el.id)) return false;
    ids.add(el.id);
  }
  return true;
}

/**
 * Lay onto `target`, the record read inside the lock, each value `copy`
 * changed since it was `read`, and return `target`. A value the copy left as
 * it read it keeps the ledger's.
 * - Inside a changed sub-record only the changed keys are written, and a key
 *   the copy dropped is dropped.
 * - A key both the copy and the ledger gained since the read keeps the
 *   ledger's value; inside a sub-record, the copy fills only the keys the
 *   ledger lacks. A copy normalized with defaults gains keys it never set.
 * - Where the copy edited inside a sub-record or list element the ledger has
 *   since removed, the removal stands.
 * - A list of id-keyed records is merged element by element (`mergeIdList`);
 *   any other list the copy changed is written whole. `members` is one: its
 *   order is the marching order and its blank cells carry no id.
 */
function applyChanges(read, copy, target) {
  for (const key of new Set([...Object.keys(read), ...Object.keys(copy)])) {
    const was = read[key];
    const now = copy[key];
    if (sameStored(was, now)) continue;
    const held = target[key];
    if (now === undefined) delete target[key];
    else if (was === undefined) {
      if (held === undefined) target[key] = foundry.utils.deepClone(now);
      else if (isPlain(now) && isPlain(held)) applyChanges({}, now, held);
    } else if (isPlain(was) && isPlain(now)) {
      if (isPlain(held)) applyChanges(was, now, held);
    } else if (isIdList(was) && isIdList(now)) {
      if (isIdList(held)) target[key] = mergeIdList(was, now, held);
    } else target[key] = foundry.utils.deepClone(now);
  }
  return target;
}

/**
 * An id-keyed list merged element by element: the copy's elements in the
 * copy's order, each laid onto the ledger's element of the same id
 * (`applyChanges`), then the elements the ledger gained since the read. An
 * element the copy removed is removed; one the ledger removed stays removed.
 */
function mergeIdList(read, copy, target) {
  const wasById = new Map(read.map((el) => [el.id, el]));
  const heldById = new Map(target.map((el) => [el.id, el]));
  const merged = [];
  for (const el of copy) {
    const was = wasById.get(el.id);
    const held = heldById.get(el.id);
    if (!was) merged.push(held ? applyChanges({}, el, held) : foundry.utils.deepClone(el));
    else if (held) merged.push(applyChanges(was, el, held));
  }
  const kept = new Set(copy.map((el) => el.id));
  for (const el of target) if (!wasById.has(el.id) && !kept.has(el.id)) merged.push(el);
  return merged;
}

function takeStoredLinkage(formation, stored) {
  if (formation.sceneId === stored.sceneId && formation.tokenId === stored.tokenId) return;
  formation.sceneId = stored.sceneId ?? null;
  formation.tokenId = stored.tokenId ?? null;
  // The copy's baseline was measured on the token it named, not this one.
  formation.clock = { ...formation.clock, lastPosition: stored.clock?.lastPosition ?? null };
}

/**
 * Targeted mutation for background writers (map sessions, cleanup hooks):
 * re-reads the record fresh inside the save lock, applies `mutate` to that
 * copy only, and persists. `mutate` may return `false` to decline, with its
 * guards checked against this fresh copy, not the stale one it was called
 * with.
 */
export async function patchFormation(id, mutate) {
  let absent = false;
  let target = null;
  const applied = await commit(async (all) => {
    const record = all[id];
    if (!record) {
      absent = true;
      return false;
    }
    target = record;
    return (await mutate(record)) === false ? false : record;
  });
  if (absent) return null;
  readAs.set(target, foundry.utils.deepClone(target));
  return applied === false ? target : applied;
}

/**
 * `patchFormation` over many records in ONE ledger write. Each id the ledger
 * holds is handed to `mutate` as a copy read inside the lock, with its id; a
 * return of `false` leaves that record as it was, and an id the ledger no
 * longer holds is skipped. The ledger is written once, and only when some
 * record changed, so a whole-ledger writer on another window has one write to
 * interleave with, not one for each record.
 * @param {string[]} ids
 * @param {(draft: object, id: string) => (boolean|void|Promise<boolean|void>)} mutate
 * @returns {Promise<string[]>} the ids written
 */
export async function patchFormations(ids, mutate) {
  const written = [];
  await commit(async (all) => {
    for (const id of ids) {
      if (!all[id]) continue;
      const draft = foundry.utils.deepClone(all[id]);
      if ((await mutate(draft, id)) === false) continue;
      all[id] = draft;
      written.push(id);
    }
    return written.length ? undefined : false;
  });
  return written;
}

/**
 * The fields of a member record that say where the member's body is: the
 * token they stand as and its scene, a stack out on the map, the combat that
 * took them over, a deliberate detach (`detached`), the camp they sleep in
 * (`camped`: "out" on the map, "in" the party token), and the token stashed
 * while they ride inside. Patches move them: a deploy, a recall, a combat
 * taking members over, a move between scenes, a stash's hit points, a camp.
 */
const DEPLOYMENT_FIELDS = [
  "deployedTokenId",
  "deployedSceneId",
  "deployedStack",
  "deployedCombatId",
  "camped",
  "detached",
  "tokenData",
];

/** Copy `from`'s deployment onto `to`; a field `from` lacks is removed from `to`. */
function copyDeployment(from, to) {
  for (const key of DEPLOYMENT_FIELDS) {
    if (from[key] === undefined) delete to[key];
    else to[key] = foundry.utils.deepClone(from[key]);
  }
}

function takeStoredDeployments(formation, stored) {
  const kept = new Map((stored.members ?? []).filter((m) => m?.actorId).map((m) => [m.actorId, m]));
  for (const member of formation.members ?? []) {
    const ledger = member?.actorId ? kept.get(member.actorId) : null;
    if (ledger) copyDeployment(ledger, member);
  }
}

/**
 * Write the deployment of `members`, records in the copy `formation` that
 * moved it, onto the ledger's records of the same actors. A member the ledger
 * no longer holds is skipped.
 * @returns {Promise<object|null>} the stored record, or null when it is gone
 */
export function patchDeployments(formation, members) {
  const moving = members.filter((m) => m?.actorId);
  return patchFormation(formation.id, (record) => {
    for (const member of moving) {
      const ledger = record.members?.find((m) => m?.actorId === member.actorId);
      if (ledger) copyDeployment(member, ledger);
    }
  });
}

/** Creates and stores a new formation with this name, optionally tied to a party actor, and returns it. */
export async function createFormation(name, { actorId = null } = {}) {
  const id = foundry.utils.randomID();
  const formation = {
    id,
    name: name || game.i18n.localize("ACKS-FORMATION.app.defaultName"),
    actorId,
    sceneId: null,
    tokenId: null,
    tableId: null,
    frontage: 1,
    members: [],
    lights: [],
    spells: [],
    combat: null,
    clock: {
      turnsTotal: 0,
      turnsSinceRest: 0,
      encounterCounter: 0,
      carryFeet: 0,
      winded: false,
      paused: false,
    },
  };
  // The only insert in the feature, and it mints the id it inserts under —
  // which is why `updateFormation` can refuse every record it does not find.
  await commit((all) => {
    all[id] = formation;
  });
  readAs.set(formation, foundry.utils.deepClone(formation));
  return formation;
}

/** Deletes the stored record of the formation with this id. */
export async function deleteFormationRecord(id) {
  await commit((all) => {
    delete all[id];
  });
}

/** Find the formation whose party token matches the given token document. */
export function formationForToken(tokenDoc) {
  const id = tokenDoc?.getFlag?.(MODULE_ID, FLAG_FORMATION_ID);
  return id ? getFormation(id) : null;
}

/* -------------------------------------------- */
/*  Derived data                                */
/* -------------------------------------------- */

/**
 * The world actor a member entry is made from, or null. A summon member's own
 * `actorId` is minted for it, since several of one creature's tokens share one
 * world copy, and `baseActorId` names that copy; every other member's `actorId`
 * is the actor.
 */
export function getMemberActor(member) {
  return game.actors.get(member?.baseActorId ?? member?.actorId) ?? null;
}

/**
 * The world actor behind the member `formation` holds under this row id, for
 * the plan rows, trap victims and other payloads that carry an id and not the
 * member. An id no member holds reads as the actor of that id.
 */
export function memberActorById(formation, actorId) {
  return getMemberActor(formation?.members?.find((m) => m?.actorId === actorId) ?? { actorId });
}

/** Is this member a summon riding in or deployed from the party, under an id of its own? */
export const isSummonMember = (member) => Boolean(member?.baseActorId);

/** Does this actor hold the Mapping proficiency (RR ch. 3), by its capability or an ability of that name? */
export const actorMapsProficiently = (actor) => holdsAbility(actor, "kw:mapping", /mapping/i);

/**
 * Whether this member owes no rest: the winded marker skips them, and so does
 * the turn plan's rest, and the night's allowance reads it. An Endurance
 * ability, by its capability (an imported one, or any carrying it by
 * `provides`) or by its name (core's own). The name test is anchored at the
 * start, so a power that only ends in the word ("Profane Endurance") is never
 * read as the proficiency.
 */
export const hasEndurance = (actor) => holdsAbility(actor, "kw:endurance", /^endurance\b/i);

/**
 * Whether this body rests awake, by meditating, and may keep the watch while it does (Wakefulness, RR p. 121).
 * @param {Actor} actor
 * @returns {boolean}
 */
export const restsAwake = (actor) => holdsAbility(actor, "kw:wakefulness", /^wakefulness$/iu);

/**
 * Can this member work the mapper's kit now? Not when the actor is gone, the
 * party has left the member behind, the cell is a stack (no single pair of
 * hands), or the member is down or dead.
 */
export function memberCanWork(member, actor = getMemberActor(member)) {
  return Boolean(actor) && !member?.left && !isStackMember(member) && !isCasualty(actor, member);
}

/** The members holding the Mapper role, in marching order, working or not. */
export function mapperMembers(formation) {
  return realMembers(formation).filter((m) => m.roles?.includes("mapper"));
}

/**
 * The actor of the first member holding the Mapper role who can work the kit,
 * or null. The party has several mappers when it wants them; the one who can
 * work holds a new map.
 */
export function getMapperActor(formation) {
  const member = mapperMembers(formation).find((m) => memberCanWork(m));
  return member ? getMemberActor(member) : null;
}

/** Is a mapper who can work the kit proficient in Mapping (RR ch. 6, "Marching and Mapping")? */
export function mapperIsProficient(formation) {
  return mapperMembers(formation).some((m) => memberCanWork(m) && actorMapsProficiently(getMemberActor(m)));
}

/** A character's encumbrance in whole stone, from the one reader of a character's load (lib's `load6`). */
export const encumbranceOf = (actor) => (actor?.type === ACTOR_TYPE.character
  ? Math.round(load6(actor) / STONE)
  : Number(actor?.system?.encumbrance?.value ?? 0));

/**
 * A character's maximum encumbrance in stone, as core derived it (the primitive
 * answers with core's own maximum, a GM's forced max included); null where core
 * derived none, as on a seat that owns nothing of the character. Nothing here
 * states a maximum of its own.
 */
const maxStoneOf = (actor) => capacityStone(actor);

/**
 * The speed in feet per turn of a character bearing `stone`, as the system's
 * own movement calculation gives it (`explorationSpeedBearing`); null where the
 * system answers none, and where there is no maximum to bear against.
 */
const paceBearing = (actor, stone) => {
  const max = maxStoneOf(actor);
  return max == null ? null : explorationSpeedBearing({ stone, max, mod: actor?.system?.movement?.mod });
};

const FINE = 1e6;
/**
 * A creature's speed under what it bears, its rider and packs included (lib's
 * `creatureLoad`); its own speed where its load or the load rule is unknown. A
 * character's speeds already answer to their load.
 * @returns {number | null}
 */
const underLoad = (actor, speed) => {
  if (typeof speed !== "number") return null;
  const share = actor?.type === ACTOR_TYPE.character ? null : creatureLoad(actor).speedFactor;
  // Rounded first, so that a third of a speed never falls a foot short.
  return share === null ? speed : Math.floor(Math.round(speed * share * FINE) / FINE);
};

/**
 * Exploration speed in feet/turn (lib's `speedsOf`), a creature's under its load.
 */
export function explorationSpeedOf(actor) {
  return underLoad(actor, speedsOf(actor).exploration) ?? 0;
}

/**
 * The combat speed in feet per round of a character bearing `stone`, as the
 * system's own movement calculation gives it; null where the system answers none.
 */
const combatBearing = (actor, stone) => {
  const max = maxStoneOf(actor);
  return max == null ? null : movementBearing({ stone, max, mod: actor?.system?.movement?.mod })?.combat ?? null;
};

/**
 * Combat speed in feet per round, read where `explorationSpeedOf` reads the
 * same actor's pace; null where nothing answers.
 */
export function combatSpeedOf(actor) {
  return underLoad(actor, speedsOf(actor).combat);
}

/**
 * Real members of the marching order (grid cells minus blank slots). The
 * party's headcount wherever one is wanted — `members` alone also counts
 * the empty ranks a Judge left in the grid.
 */
export function realMembers(formation) {
  const cells = formation?.members;
  if (!Array.isArray(cells)) return [];
  return cells.filter((m) => m && !m.blank && m.actorId);
}

/**
 * The carriers under a party's members, each once by uuid, in the order the roster meets them:
 * the mounts, the wagons, the horse in a wagon's traces. A vehicle that stands in the order itself, with nobody aboard, is one too.
 */
export function partyCarriers(formation) {
  const seen = new Map();
  for (const member of realMembers(formation)) {
    const actor = getMemberActor(member);
    if (!actor) continue;
    for (const carrier of actor.type === VEHICLE_TYPE ? [actor, ...carrierChain(actor)] : carrierChain(actor)) if (!seen.has(carrier.uuid)) seen.set(carrier.uuid, carrier);
  }
  return [...seen.values()];
}

/**
 * Is this cell held by a STACK — one `group` actor standing for the
 * bodies it counts, rather than for itself?
 *
 * A formation occupant is either an individual or a stack, and that is the only
 * difference between them: a stack marches, fights, takes casualties and is
 * removed through the same model an individual is, at the headcount its own
 * sheet keeps.
 */
export function isStackMember(member) {
  return isGroupActor(getMemberActor(member));
}

/**
 * How many bodies this cell puts on the ground. One for an individual, one for
 * a blank (a gap is a square somebody deliberately left empty), and a stack's
 * whole living headcount for a stack.
 *
 * A member at the base marches in no square. One whose actor is gone still holds its square: the marching order should
 * not silently close up around a character whose sheet was deleted.
 */
export function cellBodies(member) {
  if (!member || member.blank || !member.actorId) return 1;
  if (atBase(member)) return 0;
  const actor = getMemberActor(member);
  return actor ? bodyCount(actor) : 1;
}

/** Every body the marching order lays out, blank squares included. */
export function formationBodies(formation) {
  return (formation?.members ?? []).reduce((n, m) => n + cellBodies(m), 0);
}

/**
 * How many bodies the party musters — the number a Judge counts heads to get.
 * Blanks are gaps, not people, so they do not count here; a stack counts as the
 * bodies it holds, not as the one row it occupies.
 */
export function partyHeadcount(formation) {
  return realMembers(formation).reduce((n, m) => n + cellBodies(m), 0);
}

/**
 * The mouths the order feeds: `{total, rows: [{member, actor, bodies}]}`, a row
 * for every real member and `total` the bodies they add to. A stack eats by the
 * living bodies it holds (`cellBodies`), a person is one body, or none once
 * dead (a stack's dead are already out of its count), and a vehicle or a member
 * whose actor is gone eats none. Any other member, a mount for one, stays one
 * body. A member left behind is not with the party: it is no row, so neither
 * its mouth nor its pack counts. One at the base still eats. Summons of one world copy share an actor and
 * so one pack and one ladder; they are one row that eats for each of them, as a
 * stack does. The one count the Supplies figure, the Mouths cell, the Supplies
 * press and End day agree on; `partyHeadcount` is the muster, which counts a
 * dead member and a vehicle as a body each.
 */
export function mouthsOf(formation) {
  const rows = [];
  const summoned = new Map();
  for (const member of realMembers(formation)) {
    if (member.left && !atBase(member)) continue;
    const actor = getMemberActor(member);
    let bodies = 1;
    if (!actor || actor.type === VEHICLE_TYPE) bodies = 0;
    else if (isGroupActor(actor)) bodies = bodyCount(actor);
    else if (isPerson(actor) && isDead(actor, member)) bodies = 0;
    const shared = actor && isSummonMember(member) ? summoned.get(actor.id) : null;
    if (shared) shared.bodies += bodies;
    else {
      const row = { member, actor, bodies };
      rows.push(row);
      if (actor && isSummonMember(member)) summoned.set(actor.id, row);
    }
  }
  return { total: rows.reduce((n, r) => n + r.bodies, 0), rows };
}

/**
 * The token holding an unlinked member's own state: the live token while they
 * are deployed, else the token stashed when they formed up. Null for a linked
 * member, and for one who never had a token — their state is the world
 * actor's. A deployed member whose token is gone falls back to the stash.
 */
export function memberOwnToken(member) {
  const id = member?.deployedTokenId;
  if (id) {
    // The recorded scene alone: the id also names a token on a scene
    // duplicated from it.
    const token = game.scenes?.get?.(member.deployedSceneId)?.tokens?.get?.(id);
    if (token) return token.actorLink ? null : token;
  }
  const stashed = member?.tokenData;
  return stashed && !stashed.actorLink ? stashed : null;
}

/**
 * This member's own hit points: an unlinked member's are kept in their own
 * token (`memberOwnToken`), anyone else's are the world actor's.
 * @returns {{value: number, max: number|null}|null}
 */
export function memberHp(member, actor = getMemberActor(member)) {
  return tokenHitPoints(member ? memberOwnToken(member) : null, actor);
}

/**
 * Down (`bodyDown`): at or below zero hit points, or marked defeated (carried,
 * dead, or dying). Given the member, it reads the member's own token
 * (`memberOwnToken`), whose figures for an unlinked member are not the world
 * actor's.
 * @param {unknown} actor
 * @param {object|null} [member]
 * @returns {boolean}
 */
export function isDown(actor, member = null) {
  return bodyDown(member ? memberOwnToken(member) : null, actor) !== null;
}

/**
 * Dead, as opposed to merely down (RR ch. 6 on who still earns a share). A
 * dead member stays on the roster and does not stop the column either way
 * it is handled; an incapacitated member is alive, cannot walk, and stops
 * the column until the party decides to carry or leave them. Read from the
 * `dead` status the system marks, on the member's own token when they are
 * unlinked.
 */
export function isDead(actor, member = null) {
  return tokenHasStatus(member ? memberOwnToken(member) : null, actor, "dead");
}

/**
 * Someone who can be a casualty at all.
 *
 * A wagon sits at zero hit points its whole life and is not wounded; nor is a
 * mule, a summoned thing, or anything else that rides along without being a
 * person. Only people can be incapacitated, and only people stop a column by
 * being left where they fell.
 */
export const isPerson = (actor) => actor?.type === "character" || actor?.type === "monster";

/**
 * Dead or unconscious: either way these legs are worth nothing, and the party
 * must carry them or leave them before it can move at all. The distinction
 * between the two states matters elsewhere — to medicine, and to what a Judge
 * tells the players — but not to arithmetic about walking. A summon member is
 * never one: it is no person, and at zero hit points it ends instead
 * (`endFallenSummon`).
 */
export const isCasualty = (actor, member = null) => !isSummonMember(member) && isPerson(actor) && isDown(actor, member);

/**
 * What a carrier bears before the casualties' share, in stone. A character's is
 * `encumbranceOf`. Core derives no encumbrance for a creature on the monster chassis, so its own is the
 * load lib reads off its items and coin (`loadStone`), to a tenth of a stone;
 * null where that cannot be read (a ridden creature whose rider's body weight
 * is not imported).
 */
const carrierBase = (actor) => {
  if (!isMonsterChassis(actor)) return encumbranceOf(actor);
  const stone = loadStone(actor);
  return stone === null ? null : tenths(stone);
};

/**
 * Carried load: each down member's body and a share of their equipment
 * encumbrance (the rescue rule, RR p. 271), split evenly among members with
 * the Carrier role. Each carrier answers its own base (`carrierBase`), its base
 * with the share (`effEnc`, null where the base is), and whether that is over
 * its capacity.
 */
export function carriedLoad(formation) {
  const members = realMembers(formation).map((m) => ({ member: m, actor: getMemberActor(m) }));
  // Casualties the party is actually hauling out. One it has left behind is
  // lying where it fell and weighs on nobody.
  const down = members.filter((e) => isCasualty(e.actor, e.member) && !e.member?.left);
  const carriers = members.filter((e) => !isDown(e.actor, e.member) && e.member.roles?.includes(ROLES.CARRIER));
  // Null until the figures are imported: a carry share nobody can compute is
  // reported as unknown rather than as zero, which would read as weightless.
  const body = carriedBody();
  const totalStone
    = body.stone == null || body.gearShare == null
      ? null
      // A casualty's kit is hauled at what it weighs: their encumbrance is a
      // walking figure, and the carrying rules that lighten it walk nowhere
      // on a stretcher.
      : down.reduce((sum, e) => sum + body.stone + (borneWeight6(e.actor) / STONE) * body.gearShare, 0);
  const sharePerCarrier
    = totalStone != null && carriers.length ? tenths(totalStone / carriers.length) : null;
  return {
    down: down.map((e) => e.actor),
    carriers: carriers.map((e) => {
      const baseEnc = carrierBase(e.actor);
      const capacity = maxStoneOf(e.actor);
      const effEnc = baseEnc === null ? null : tenths(baseEnc + sharePerCarrier);
      return {
        actor: e.actor,
        name: e.actor.name,
        baseEnc,
        effEnc,
        capacity,
        speed: effEnc === null ? null : paceBearing(e.actor, effEnc),
        over: capacity != null && effEnc !== null && effEnc > capacity,
      };
    }),
    totalStone: tenths(totalStone),
    sharePerCarrier,
  };
}

/**
 * A carrier's pace in the same unit the party's other speeds use (feet per
 * turn), for the ground the formation is travelling.
 *
 * A vessel is not asked: a party at sea moves at the ship's voyage speed,
 * which is a different clock entirely (miles per day, not feet per turn) and
 * belongs to the voyage rules rather than to marching order.
 * @param {Actor} carrier
 * @param {object} formation
 * @param {object} [o]
 * @param {number} [o.adding]  stone to price a wagon's tier with beyond its load
 */
export function carrierSpeedFor(carrier, formation, { adding = 0 } = {}) {
  // A wagon answers from its own load/speed tiers; a horse is just an actor
  // with a movement rate, so it answers the same way any member would.
  if (carrier?.type === VEHICLE_TYPE) {
    if (carrier.system?.kind !== "land") return null;
    // The whole load — freight and everyone riding — prices the tier. No
    // ground here — see docs/formation/DECISIONS.md, "Ruled: the party's
    // speeds are compared on a common UNSCALED base".
    const used = holdOf(carrier).used;
    return landSpeed(carrier.system, used == null ? null : used + adding, formation?.ground ?? null, { pull: draftPullOf(carrier) }).feetPerTurn;
  }
  return explorationSpeedOf(carrier);
}

/** The carrier setting this actor's pace, or null for an actor on their own legs, as the crew of artillery that nothing carries are. */
function pacingCarrierOf(actor) {
  const root = ATTACH_ROLES[attachmentOf(actor)?.role]?.setsPace ? rootCarrierOf(actor) : null;
  return isEngine(root) ? null : root;
}

/**
 * What one member moves at, before any dark. Riding anything means these legs
 * are not setting the pace: the root of the chain answers, so a rider whose
 * horse is in a wagon's traces travels at the wagon's pace. A Carrier moves at
 * the speed of their own encumbrance plus their share of the carried load.
 * Null where no figure answers, as for a vessel's passenger.
 */
export function memberPace(formation, member, actor = getMemberActor(member), load = carriedLoad(formation)) {
  const carrier = pacingCarrierOf(actor);
  if (carrier) return carrierSpeedFor(carrier, formation);
  if (load.down.length && member.roles?.includes(ROLES.CARRIER)) {
    return paceBearing(actor, encumbranceOf(actor) + load.sharePerCarrier);
  }
  return explorationSpeedOf(actor);
}

/**
 * What one member moves at in a round, read from the same source `memberPace`
 * reads their pace from: a carrier's own figure for a rider, the system's
 * calculation for a Carrier's loaded bearing, else `combatSpeedOf`. Null for a
 * land vehicle or any figure none answers.
 */
function memberCombat(member, actor, load) {
  const carrier = pacingCarrierOf(actor);
  if (carrier) return carrier.type === VEHICLE_TYPE ? null : combatSpeedOf(carrier);
  if (load.down.length && member.roles?.includes(ROLES.CARRIER)) {
    return combatBearing(actor, encumbranceOf(actor) + load.sharePerCarrier);
  }
  return combatSpeedOf(actor);
}

/**
 * The share of its speed a blinded creature keeps, as the conditions table
 * holds it (RR App. B, Blinded); null while the table has no figure for it.
 */
export function blindedSpeedShare() {
  const { factor } = speedMath({ statuses: ["blinded"] }, conditionValues());
  return factor < 1 ? factor : null;
}

/**
 * Whether this member holds the column at nothing: a casualty the party has
 * not left where they fell and none of its Carriers has up. Every reading of
 * the party's pace asks this one.
 * @param {object} load  `carriedLoad`
 */
export const holdsColumn = (actor, member, load) => isCasualty(actor, member) && !member.left && !load.carriers.length;

/**
 * The party moves at the pace of its slowest walking member; down members do
 * not walk, and one nobody carries (`holdsColumn`) stops the party. `dark` defaults to the scene's reading; a journey passes
 * `dark: false` because daylight is the clock's to say, not the scene's.
 * @param {object} formation
 * @param {object} [o]
 * @param {boolean} [o.dark]  whether the dark slows members who cannot see in it
 */
export function partySpeed(formation, { dark = isPartyInDark(formation) } = {}) {
  const rows = marchRows(formation, dark);
  if (!rows?.length) return 0;
  return Math.min(...rows.map((r) => r.speed));
}

/**
 * Each member on the march with the pace `partySpeed` weighs them at and the
 * round figure that goes with it, read on demand: `{member, actor, speed,
 * combat(), dimmed, blindShare}`. `dimmed` marks a member the dark slows. Null when a casualty nobody carries
 * stops the column. Down members who are carried or left do not walk.
 */
function marchRows(formation, dark) {
  const load = carriedLoad(formation);
  // Read on the first member the dark slows, so a march with nobody dimmed reads no table.
  let blindShare = null;
  const rows = [];
  for (const member of realMembers(formation)) {
    const actor = getMemberActor(member);
    if (!actor) continue;

    // A casualty moves at nothing, stopping the column until the party
    // carries them (costing the Carriers speed) or leaves them (skipped
    // here, but still on the roster).
    if (isCasualty(actor, member)) {
      if (holdsColumn(actor, member, load)) return null;
      continue; // left, or somebody has them up
    }
    let speed = memberPace(formation, member, actor, load);
    if (typeof speed !== "number") continue;
    // A member who cannot see in the dark is blinded, so they slow the whole
    // party by the imported blinded share (RR App. B, Blinded); with none
    // imported the pace stands.
    const dimmed = dark && !canSeeInDark(actor);
    if (dimmed) {
      blindShare ??= blindedSpeedShare() ?? 1;
      speed = Math.floor(Math.round(speed * blindShare * 1e6) / 1e6);
    }
    rows.push({ member, actor, speed, combat: () => memberCombat(member, actor, load), dimmed, blindShare });
  }
  return rows;
}

/**
 * The party's feet per round: the combat figure of the member whose pace sets
 * the party's, as the system derives it on that actor, with the imported blinded
 * share applied where the dark slows that member. Zero where the column is
 * stopped or nobody walks; null where the system gives that member none, so a
 * surface leaves the figure blank.
 * @param {object} formation
 * @param {object} [o]
 * @param {boolean} [o.dark]  as `partySpeed`
 */
export function partyCombatSpeed(formation, { dark = isPartyInDark(formation) } = {}) {
  const rows = marchRows(formation, dark);
  if (!rows?.length) return 0;
  const slowest = rows.reduce((a, b) => (b.speed < a.speed ? b : a));
  const combat = slowest.combat();
  if (combat == null) return null;
  return slowest.dimmed ? Math.floor(Math.round(combat * slowest.blindShare * 10 * 1e6) / 1e6) / 10 : combat;
}

/**
 * The member the party's pace answers to: the slowest figure `memberPace`
 * gives among those on the march, the first in marching order on a tie. A
 * casualty nobody carries stops the column and is that member, at 0.
 * @returns {{member: object, actor: Actor, speed: number}|null} null with nobody to read
 */
export function paceSetter(formation) {
  const load = carriedLoad(formation);
  let slowest = null;
  for (const member of realMembers(formation)) {
    const actor = getMemberActor(member);
    if (!actor) continue;
    if (isCasualty(actor, member)) {
      if (holdsColumn(actor, member, load)) return { member, actor, speed: 0 };
      continue;
    }
    const speed = memberPace(formation, member, actor, load);
    if (typeof speed === "number" && (!slowest || speed < slowest.speed)) slowest = { member, actor, speed };
  }
  return slowest;
}

/** What carries each marching member, null for one on its own legs; a member left behind is not on the march. */
const marchingCarriers = (formation) => (formation ? realMembers(formation) : []).filter((m) => !m.left).map((m) => getMemberActor(m)).filter(Boolean).map(pacingCarrierOf);

/** Is this carrier a vehicle that takes to the water? */
const afloat = (carrier) => carrier?.type === VEHICLE_TYPE && carrier.system?.kind !== "land";

/**
 * The vessel the whole marching party is aboard, the first member's where they
 * are aboard several; null while anyone marching is not on one.
 * @param {unknown} formation
 * @returns {Actor|null}
 */
export function vesselOf(formation) {
  const carriers = marchingCarriers(formation);
  return carriers.length && carriers.every(afloat) ? carriers[0] : null;
}

/**
 * How the party moves, read off what carries it: `vessel` with every marching
 * member aboard one, `vehicle` with anyone's root carrier a land vehicle (its
 * wheel and footing gates then apply), `mounted` with anyone carried by
 * anything else, otherwise `foot`. Read live, so it cannot disagree with the
 * attachments `partySpeed` reads. A member left behind is not on the march.
 */
export function derivedMovementMode(formation) {
  const roots = marchingCarriers(formation);
  const carried = roots.filter(Boolean);
  if (!carried.length) return "foot";
  if (carried.length === roots.length && carried.every(afloat)) return "vessel";
  return carried.some((c) => c.type === VEHICLE_TYPE && !afloat(c)) ? "vehicle" : "mounted";
}

/**
 * Does the party carry any light: a lit, unshuttered flame on its record, or a
 * member with a shining magic light? Presence is the state, not the figure: a
 * flame whose reach is not imported counts, and so does a magic light whose
 * bands are blank, which is what a cast writes until a reach is imported or
 * typed. A shuttered or stowed one does not, nor does one at the base.
 */
export function formationHasLight(formation) {
  const away = new Set(awayOf(formation).map((m) => m.actorId));
  if ((formation.lights ?? []).some((l) => l.lit && !l.shielded && !away.has(l.bearerId))) return true;
  return (formation.members ?? []).some((m) => {
    if (!m?.actorId || m.blank || atBase(m)) return false;
    return magicLights(getMemberActor(m)).some((light) => light.state === LIGHT_STATE.SHINING);
  });
}

/**
 * Can this actor operate without light (shadowy senses, lightless vision,
 * spell)? Owned by `lib/senses.mjs`, which answers the same reading of the
 * sheet that token vision is derived from — re-exported here so the movement
 * rules and the formation window keep their existing import.
 */
export { canSeeInDark };

/**
 * Is the party effectively in darkness? Only when no unshuttered light is lit
 * among the members (`formationHasLight`, which counts a shining light whose
 * reach is blank) and the party token's own place is dark (`lightLevelOf`, the
 * reading the Light here line takes: the sky outdoors, none under an indoors
 * Region, and what is placed on the scene). A journey's sky is its own night
 * (the Judge's word on the hour, else the clock), as `lightHere` reads it. With
 * no token on the scene the scene's sky decides (`sceneIsDark`).
 */
export function isPartyInDark(formation) {
  const scene = getPartyScene(formation);
  if (!scene || formationHasLight(formation)) return false;
  const token = getPartyToken(formation);
  const journeying = formation?.travel?.mode === "journey";
  const ground = token ? lightLevelOf(token, journeying ? { daylit: !isNightNow(formation.travel.hour) } : {}) : null;
  if (ground) return ground.level === "dark";
  return journeying ? isNightNow(formation.travel.hour) : sceneIsDark(scene);
}

/**
 * The pieces of a role's kit this actor is NOT carrying, in declaration order.
 * Empty for a role that needs no implement, and empty for a character already
 * equipped — so an empty list is always "nothing stands in the way".
 */
export function missingRoleGear(actor, role) {
  return (ROLE_GEAR[role] ?? []).filter((spec) => !carriesItem(actor, spec.pattern));
}

/**
 * Is the party hurrying (exploring at combat speed)? RR p. 263: exploration
 * speed is already the careful, quiet pace; a party CAN explore at combat
 * speed instead, but loses pole probing, mapping, and hasty searching, and
 * makes much more noise.
 */
export function isHurried(formation) {
  return formation.stance?.pace === "hurried";
}

/**
 * Set the party's pace: hurried, or careful. The record is re-read inside the
 * save lock and written only when the pace differs, so a press repeated by a
 * second seat changes nothing. Answers whether the pace changed; false too for
 * a formation that is gone.
 * @param {string} formationId
 * @param {boolean} hurried
 * @returns {Promise<boolean>}
 */
export async function setHurried(formationId, hurried) {
  let changed = false;
  const record = await patchFormation(formationId, (rec) => {
    if (isHurried(rec) === Boolean(hurried)) return false;
    rec.stance = { ...rec.stance, pace: hurried ? "hurried" : "careful" };
    changed = true;
  });
  return record ? changed : false;
}

/**
 * Feet covered per turn: exploration speed, or a hurried party's whole feet of
 * combat speed (the system's figure for that pace) over the rounds to a turn
 * (RR p. 263). Null where the system gives no combat speed.
 */
export function effectiveSpeed(formation) {
  const speed = partySpeed(formation);
  if (!isHurried(formation)) return speed;
  const combat = combatSpeedAtPace(speed);
  return combat == null ? null : Math.floor(combat) * roundsPerTurn();
}

/** Returns the formation's party actor, or null. */
export function getPartyActor(formation) {
  return formation.actorId ? (game.actors.get(formation.actorId) ?? null) : null;
}

/** Returns the scene the formation's party token is on, or null. */
export function getPartyScene(formation) {
  return formation.sceneId ? (game.scenes.get(formation.sceneId) ?? null) : null;
}

/** Returns the formation's party token document on its scene, or null. */
export function getPartyToken(formation) {
  const scene = getPartyScene(formation);
  return scene && formation.tokenId ? (scene.tokens.get(formation.tokenId) ?? null) : null;
}

/**
 * Is `tokenDoc` the token this record links as the party's? Both the id and
 * the scene: a token keeps its id across scenes (a teleport, a duplicated
 * scene), so the id alone also matches a copy on a scene the party is not on.
 * Every automation that acts for the party on a token tests this first, so a
 * pasted or duplicated twin carrying the formation flag is inert.
 * @param {{tokenId?: string|null, sceneId?: string|null}|null} formation a
 *   record, stored or copied
 * @param {TokenDocument|null} tokenDoc
 */
export function isLinkedPartyToken(formation, tokenDoc) {
  return Boolean(formation?.tokenId) && Boolean(tokenDoc?.id) && formation.tokenId === tokenDoc.id && formation.sceneId === tokenDoc.parent?.id;
}

/**
 * Whether a token is still on a scene this world holds, with no delete of it or
 * of the scene on its way. A document a hook handed out outlives its deletion, and a
 * write to it is refused by the server.
 * @param {TokenDocument} tokenDoc
 */
export const tokenStands = (tokenDoc) =>
  !isTokenLeaving(tokenDoc?.id, tokenDoc?.parent?.id) && Boolean(game.scenes.get(tokenDoc?.parent?.id)?.tokens.has(tokenDoc.id));

/**
 * Adopt `tokenDoc` as the party token of formation `formationId`: flag it,
 * link it and measure the clock from it, then mirror the party's speed onto
 * the actor. A PATCH, because a whole write keeps the ledger's linkage over a
 * copy's. Declines, leaving the flag set and the linkage alone, when the
 * record already links another token that stands on its scene. A token deleted
 * with its scene while this runs is adopted by nothing and is no fault: the
 * refused write is thrown only where the token still stands.
 * @returns {Promise<object|null>} the stored record, or null when it or the token is gone
 */
export async function adoptPartyToken(formationId, tokenDoc) {
  if (!tokenStands(tokenDoc)) return null;
  try {
    await tokenDoc.setFlag(MODULE_ID, FLAG_FORMATION_ID, formationId);
  } catch (error) {
    if (tokenStands(tokenDoc)) throw error;
    return null;
  }
  const stored = await patchFormation(formationId, (record) => {
    if (!tokenStands(tokenDoc)) return false;
    const linked = getPartyToken(record);
    if (linked && linked.id !== tokenDoc.id) return false;
    record.sceneId = tokenDoc.parent.id;
    record.tokenId = tokenDoc.id;
    record.clock = { ...record.clock, lastPosition: storedPosition(tokenDoc) };
  });
  if (stored) await syncPartyActorSpeed(foundry.utils.deepClone(stored));
  return stored;
}

/**
 * Give a party actor that no record names a formation, and flag the actor with
 * it. The one adoption a hand-made actor and the repair tool share.
 * @returns {Promise<object>} the new record
 */
export async function adoptPartyActor(actor) {
  const formation = await createFormation(actor.name, { actorId: actor.id });
  await actor.setFlag(MODULE_ID, FLAG_FORMATION_ID, formation.id);
  return formation;
}

/* -------------------------------------------- */
/*  Party actor & token                         */
/* -------------------------------------------- */

async function ensurePartyActor(formation) {
  let actor = getPartyActor(formation);
  if (actor) return actor;

  const img = game.settings.get(MODULE_ID, "partyTokenImage") || DEFAULT_PARTY_IMAGE;
  const ownership = { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE };
  if (game.settings.get(MODULE_ID, "playersMoveParty")) {
    ownership.default = CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
  }
  actor = await Actor.implementation.create({
    name: formation.name,
    type: `${MODULE_ID}.party`,
    img,
    ownership,
    prototypeToken: {
      name: formation.name,
      actorLink: true,
      displayName: CONST.TOKEN_DISPLAY_MODES.HOVER,
      disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY,
      texture: { src: img },
      sight: { enabled: true },
    },
    flags: { [MODULE_ID]: { [FLAG_FORMATION_ID]: formation.id } },
  });
  formation.actorId = actor.id;
  // Persist immediately: hooks fired by the creation above (and any later
  // failure) must find the formation already linked to its actor.
  await updateFormation(formation);
  return actor;
}

/** Create the party token at a position (usually the first member's token). */
export async function ensurePartyToken(formation, scene, x, y) {
  if (getPartyToken(formation)) return getPartyToken(formation);
  const actor = await ensurePartyActor(formation);

  const tokenData = (await actor.getTokenDocument({ x, y })).toObject();
  delete tokenData._id;
  foundry.utils.setProperty(tokenData, `flags.${MODULE_ID}.${FLAG_FORMATION_ID}`, formation.id);
  const [tokenDoc] = await scene.createEmbeddedDocuments("Token", [tokenData]);
  // A PATCH: `updateFormation` keeps the ledger's linkage over a copy's, so
  // only a patch sets `sceneId` and `tokenId`, with the baseline measured on
  // that token. The createToken hook's adoption of the scene's travel system
  // is queued ahead of this write and stands. The caller's copy then takes
  // the ledger's record, so it holds the adoption and the linkage, and what it
  // writes next carries only what it changes after this.
  const stored = await patchFormation(formation.id, (record) => {
    record.sceneId = scene.id;
    record.tokenId = tokenDoc.id;
    // Seed the movement tracker so the first drag measures from here.
    record.clock = { ...record.clock, lastPosition: storedPosition(tokenDoc) };
  });
  Object.assign(formation, foundry.utils.deepClone(stored ?? getFormation(formation.id) ?? {}));
  formation.sceneId = scene.id;
  formation.tokenId = tokenDoc.id;
  formation.name = partyName(formation);
  // The copy now holds the ledger's record, so that is what it was read as.
  readAs.set(formation, foundry.utils.deepClone(formation));
  await syncPartyActorSpeed(formation);
  return tokenDoc;
}

/**
 * Mirror the party's exploration speed onto the party actor so the system's
 * movement display (and any speed-aware tooling) shows the formation pace. The
 * member hooks fire it on every change; a party with no actor owes nothing, and
 * the pace is worked out in an entry of the party set (the speed reads the
 * journey's and the conditions' tables), so a seat whose tables did not load
 * stores nothing and says so once in the console.
 */
export async function syncPartyActorSpeed(formation) {
  if (!getPartyActor(formation)) return;
  return syncSpeedWithTables(formation);
}

/** The pace written to the party actor, run with the party's tables in hand. */
const syncSpeedWithTables = formationSets.party.command(async (formation) => {
  const actor = getPartyActor(formation);
  if (!actor) return;
  const speed = partySpeed(formation);
  const current = actor.system?.movement?.base;
  const updates = {};
  if (current !== speed) {
    updates["system.movement.base"] = speed;
    updates["system.movement.value"] = `${speed}'/turn (exploration)`;
  }
  if (Object.keys(updates).length) await actor.update(updates);
  // The name is not synced: the actor is its source (`partyName`).
}, { refuse: refuseQuiet });

/* -------------------------------------------- */
/*  Membership                                  */
/* -------------------------------------------- */

/**
 * Add an actor to a formation. If a canvas token for the actor is supplied
 * (or found on the current scene), it is stashed for later restoration and
 * removed from the canvas. The first member's token position seeds the party
 * token.
 *
 * While the party's combat is running the token is kept instead: it may be a
 * combatant's, and a combatant with no token cannot roll initiative. The
 * member is recorded as deployed in that combat, with the token and scene it
 * stands as, which is what the combat's end gathers.
 *
 * An actor another party holds is refused, unless `judge` is set: the Judge's
 * own press moves the actor out of that party (`removeMember`, nothing
 * restored) and warns which party it left. The flag is the caller's to pass,
 * for the Judge's own press only, because this runs on the Judge's client for
 * a player's request too.
 *
 * ORDERING INVARIANT (data-loss guard): the member record — including the
 * stashed token — is PERSISTED to the world setting BEFORE the canvas token
 * is deleted, and before a mover leaves its old party. Anything that fails or
 * interleaves after that point can at worst leave a duplicate, never lose the
 * character.
 */
export async function addMember(formation, actor, tokenDoc = null, { scene: searched = game.scenes.viewed ?? getPartyScene(formation), judge = false } = {}) {
  if (!actor) return formation;
  // A summoning cast's creature joins under an id of its own, and the copy it
  // was made from never joins: both checks below key on the actor's id, which
  // every wolf of one copy shares.
  if (actor.getFlag?.(MODULE_ID, SUMMON_COPY_FLAG)) {
    const token = tokenDoc ?? actor.token ?? null;
    const { summonedBy, summon } = token ? summonOfData(token.toObject?.() ?? token) : {};
    // A party in a fight is no place a summoning joins, whoever drops it: the
    // token stays in the fight and nothing is written.
    if (summon && formation.combat?.active) {
      notifyGuidance("warn", game.i18n.format("ACKS-FORMATION.warn.summonInCombat", { name: actor.name, party: formation.name }));
      return formation;
    }
    // A summon marches only in its own summoner's party.
    const summonerIn = summon && formation.members.some((m) => m?.actorId && !isSummonMember(m) && `Actor.${m.actorId}` === summonedBy);
    if (summonerIn) return addSummonMembers(formation.id, [token], formation);
    notifyGuidance("warn", game.i18n.format(summon ? "ACKS-FORMATION.warn.summonerAbsent" : "ACKS-FORMATION.warn.summonCopy", { name: actor.name }));
    return formation;
  }
  if (formation.members.some((m) => m.actorId === actor.id)) {
    notifyGuidance("warn", game.i18n.format("ACKS-FORMATION.warn.alreadyMember", { name: actor.name }));
    return formation;
  }
  // One party at a time. A player's request is refused when another party holds
  // the actor (`membership.bringInRefusal`). The Judge's own press (`judge`,
  // never read off `game.user`: the Judge's client also writes a player's
  // request) moves the actor and says which party it left, unless a fight, a
  // camp or a stack out on the map holds the member (`heldFast`).
  const holding = Object.values(getFormations()).find((f) => f.id !== formation.id && f.members.some((m) => m?.actorId === actor.id));
  const leaving = holding?.members.find((m) => m?.actorId === actor.id) ?? null;
  if (holding && (!judge || heldFast(holding, leaving))) {
    notifyGuidance("warn", game.i18n.format("ACKS-FORMATION.membership.refused.inParty", { name: actor.name, party: holding.name }));
    return formation;
  }

  // Find the actor's token on its scene if not given one explicitly. Never a
  // summon's: another character's creature is no stand-in for this actor.
  tokenDoc ??= searched?.tokens?.find((t) => t.actorId === actor.id && !t.getFlag(MODULE_ID, FLAG_FORMATION_ID) && !summonOfData(t.toObject()).summonedBy) ?? null;
  // A member out on the map under a token of the old party stands as that
  // token wherever it is, so it is the one stashed and the map keeps no second.
  if (leaving?.deployedTokenId) tokenDoc ??= game.scenes.get(leaving.deployedSceneId)?.tokens.get(leaving.deployedTokenId) ?? null;

  // With no token in hand a mover brings the stash the old party held.
  const member = { actorId: actor.id, roles: [], tokenData: tokenDoc ? tokenDoc.toObject() : (leaving ? memberStash(leaving) : null) };
  const inFight = Boolean(tokenDoc) && Boolean(formation.combat?.active) && Boolean(formation.combat.combatId);
  if (inFight) {
    member.deployedTokenId = tokenDoc.id;
    member.deployedSceneId = tokenDoc.parent?.id;
    member.deployedCombatId = formation.combat.combatId;
  }

  // Stash before destroy: the member (and its token snapshot) hit storage now.
  // Placed in the record read inside the lock: a whole `members` list written
  // from this copy would drop whoever joined since it was read.
  const outcome = { joined: false };
  const stored = /** @type {MemberRecord | null} */ (await patchFormation(formation.id, (/** @type {MemberRecord} */ record) => {
    if (record.members.some((m) => m?.actorId === actor.id)) return false;
    // A group that named this actor kept the roles it held when it left; they
    // come back where its kit allows, and the entry is emptied.
    member.roles = takeSubgroupRoles(record, actor.id, (role) => missingRoleGear(actor, role).length === 0);
    // New members fill the first empty slot in the grid, else march at the rear.
    const blankIndex = record.members.findIndex((m) => m?.blank);
    if (blankIndex === -1) record.members.push(member);
    else record.members[blankIndex] = member;
    outcome.joined = true;
    return true;
  }));
  if (stored) {
    const copies = /** @type {(MemberRecord | undefined)[]} */ ([formation, readAs.get(formation)]);
    for (const held of copies.filter((copy) => copy !== undefined)) {
      held.members = foundry.utils.deepClone(stored.members);
      held.subgroups = foundry.utils.deepClone(stored.subgroups);
    }
  }
  if (!outcome.joined) return formation;
  for (const role of member.roles) Hooks.callAll("acksExtras.roleChanged", actor, { actorId: actor.id, role, held: true });

  // The mover leaves the old party only now that the new record holds them and
  // their stash, so a failed write can leave a duplicate, never a lost
  // character. Nothing is restored: the stash is the new record's. The old
  // party's lights, spells and roles for them go with the member.
  if (holding) {
    await removeMember(getFormation(holding.id) ?? holding, actor.id, { restore: false });
    notifyGuidance("warn", game.i18n.format("ACKS-FORMATION.membership.moved", { name: actor.name, party: holding.name, into: formation.name }));
  }

  // The lights the actor carries on its own flag (struck alone, or handed back
  // by the party it just left) burn with this party from here. Stored first and
  // the flag emptied after, so a failed write leaves a duplicate and never
  // loses a light.
  const carried = actorFlagLights(actor);
  if (carried.length) {
    formation.lights.push(...carried.map((l) => ({ ...l, bearerId: actor.id })));
    await updateFormation(formation);
    await writeActorLights(actor, []);
  }

  if (tokenDoc) {
    const scene = tokenDoc.parent;
    // The first stashed token seeds the party token, wherever it stood.
    const needsPartyToken = !getPartyToken(formation);
    const { x, y } = storedPosition(tokenDoc);
    if (!inFight) await scene.deleteEmbeddedDocuments("Token", [tokenDoc.id]);
    if (needsPartyToken) await ensurePartyToken(formation, scene, x, y);
  }

  // No second write: the member is already stored, and `ensurePartyToken`
  // persists its own linkage. Re-saving the record here would only replay a
  // copy that is now older than what those steps wrote.
  await syncPartyActorSpeed(formation);
  Hooks.callAll("acksExtras.memberJoined", { formationId: formation.id, actorId: actor.id });
  return formation;
}

/**
 * Bring summoned creatures into a formation as members, one each. A summon is
 * an unlinked token of a world copy that every creature of its kind shares, so
 * each member takes an `actorId` minted for it and names the copy in
 * `baseActorId` (`getMemberActor` reads it). Only a token carrying a cast
 * record joins; any other is skipped. A party with no token on the canvas
 * takes none: a summon never seeds the party token.
 *
 * Same ordering invariant as `addMember`: ONE patch stores every member (blank
 * cells first) with its stashed token, then the tokens are deleted, then the
 * party speed is synced. No `acksExtras.memberJoined`: the joiners are
 * creatures, and the arranging that hook drives is a person's.
 *
 * @param {string} formationId
 * @param {TokenDocument[]} tokenDocs
 * @param {object} [copy] the caller's copy of the record, brought into line with
 *   the stored members so a later write of it keeps the summons
 * @returns {Promise<object|null>} the copy, or the stored record when no copy was given
 */
export async function addSummonMembers(formationId, tokenDocs, copy = null) {
  const tokens = (tokenDocs ?? []).filter((t) => t?.parent && summonOfData(t.toObject()).summon);
  const formation = copy ?? getFormation(formationId);
  if (!tokens.length || !formation || !getPartyToken(formation)) return formation ?? null;
  const joining = tokens.map((token) => ({
    token,
    member: { actorId: foundry.utils.randomID(), baseActorId: token.actorId, roles: [], tokenData: token.toObject() },
  }));
  const record = await storeSummonMembers(formationId, joining.map(({ member }) => member), copy);
  if (!record) return formation;
  // Stash before destroy: the members are in storage before any token goes.
  const perScene = new Map();
  for (const { token } of joining) perScene.set(token.parent, [...(perScene.get(token.parent) ?? []), token.id]);
  for (const [scene, ids] of perScene) await scene.deleteEmbeddedDocuments("Token", ids);
  await syncPartyActorSpeed(record);
  return formation;
}

/**
 * Store summon members in ONE patch, blank cells first, and bring the caller's
 * copy of the record into line with what was stored so a later write of it
 * keeps them.
 * @param {string} formationId
 * @param {object[]} members  rows shaped `{actorId, baseActorId, roles, tokenData}`
 * @param {object|null} copy  the caller's copy of the record
 * @returns {Promise<object|null>} the stored record, or null where the party is gone
 */
async function storeSummonMembers(formationId, members, copy) {
  const record = await patchFormation(formationId, (stored) => {
    for (const member of members) {
      const blank = stored.members.findIndex((m) => m?.blank);
      if (blank !== -1) stored.members[blank] = member;
      else stored.members.push(member);
    }
  });
  if (record && copy) {
    copy.members = foundry.utils.deepClone(record.members);
    const read = readAs.get(copy);
    if (read) read.members = foundry.utils.deepClone(record.members);
  }
  return record;
}

/**
 * Bring summoned creatures into a formation as members straight from their
 * stashed token data, with no token on any scene: the creature was made inside
 * the party token. Each stash is plain token data (an unlinked token of the
 * summon's world copy, its `delta` carrying the summoner and the cast record),
 * and a stash with no cast record is skipped. A party with no token on the
 * canvas takes none. Stores, then syncs the party speed; no
 * `acksExtras.memberJoined`, for the reason `addSummonMembers` gives.
 *
 * @param {string} formationId
 * @param {object[]} stashes  token data, each with an `actorId` naming the world copy
 * @param {object} [copy] the caller's copy of the record, as `addSummonMembers` takes it
 * @returns {Promise<string[]>} the minted member ids, one per stash stored; empty where none was
 */
export async function addSummonStashes(formationId, stashes, copy = null) {
  const formation = copy ?? getFormation(formationId);
  const kept = (stashes ?? []).filter((s) => s && typeof s === "object" && summonOfData(s).summon);
  if (!kept.length || !formation || !getPartyToken(formation)) return [];
  const members = kept.map((stash) => ({ actorId: foundry.utils.randomID(), baseActorId: stash.actorId, roles: [], tokenData: stash }));
  const record = await storeSummonMembers(formationId, members, copy);
  if (!record) return [];
  await syncPartyActorSpeed(record);
  return members.map((m) => m.actorId);
}

/**
 * Take temporary allies out of a party because their control has ended hostile
 * (a cast's creatures, `isTemporaryAlly`): the party no longer holds them, and
 * what stood for them stands on. GM only, and never a body the module cannot
 * tell is temporary, whatever ids it is handed.
 *
 * A stashed creature is amended first (`edit`, handed a deep copy of its stash,
 * returns the token data to keep), then stood on the party's scene as a token of
 * that data, beside the party's token, and only then is its row dropped, so the
 * creature is in storage or on the map at every moment. Where the party has no
 * token on a scene, or the creation fails, the amended row stays in the party
 * and is reported in `kept`. A deployed member's row is dropped with its token
 * left standing where it is. No actor is deleted and no token is removed.
 *
 * @param {string} formationId
 * @param {string[]} actorIds  row `actorId`s
 * @param {(tokenData: object) => object|null} [edit]
 * @returns {Promise<{left: {actorId: string, name: string, tokenUuid: string|null, deployed: boolean}[], kept: {actorId: string, name: string}[], amended: string[]}>}
 */
export async function ejectSummonMembers(formationId, actorIds, edit) {
  const out = { left: [], kept: [], amended: [] };
  const wanted = new Set((actorIds ?? []).filter(Boolean));
  if (!wanted.size || !game.user?.isGM) return out;
  const picked = [];
  await patchFormation(formationId, (record) => {
    for (const member of record.members ?? []) {
      if (!member?.actorId || !wanted.has(member.actorId) || !isSummonMember(member) || !isTemporaryAlly(member) || member.deployedStack) continue;
      const name = String(member.tokenData?.name || getMemberActor(member)?.name || "");
      if (member.deployedTokenId) {
        picked.push({ actorId: member.actorId, name, deployed: true, sceneId: member.deployedSceneId, tokenId: member.deployedTokenId });
        continue;
      }
      if (!member.tokenData || member.tokenData.actorLink) continue;
      const next = typeof edit === "function" ? edit(foundry.utils.deepClone(member.tokenData)) : null;
      if (next && typeof next === "object") {
        member.tokenData = next;
        out.amended.push(member.actorId);
      }
      picked.push({ actorId: member.actorId, name, deployed: false, data: foundry.utils.deepClone(member.tokenData) });
    }
    if (!out.amended.length) return false;
  });
  if (!picked.length) return out;
  const standing = picked.filter((p) => !p.deployed);
  const record = getFormation(formationId);
  const scene = record ? getPartyScene(record) : null;
  const partyToken = record ? getPartyToken(record) : null;
  const placed = new Map();
  if (standing.length && scene && partyToken) {
    try {
      const datas = standing.map((p) => foundry.utils.deepClone(p.data));
      const spots = placeBodies(scene, partyAnchor(partyToken), datas.map(tokenSquares));
      const toCreate = datas.map((data, i) => {
        data._id = foundry.utils.randomID();
        return Object.assign(data, spots[i]);
      });
      const made = await scene.createEmbeddedDocuments("Token", toCreate, { [KEEP_HIT_POINTS_OPTION]: true, keepId: true });
      // Core promises no order for the documents a batch returns, so each is matched by its id.
      // A creation a hook cut short places none: every row stays.
      const uuids = new Map((made ?? []).map((token) => [token.id, token.uuid]));
      if (made?.length === standing.length) standing.forEach((p, i) => placed.set(p.actorId, uuids.get(toCreate[i]._id) ?? null));
    } catch (error) {
      console.error(`${MODULE_ID} | a hostile summon could not be stood on the party's scene; it stays in the party`, error);
      placed.clear();
    }
  }
  const leaving = new Set([...picked.filter((p) => p.deployed).map((p) => p.actorId), ...placed.keys()]);
  for (const p of picked) {
    if (p.deployed) out.left.push({ actorId: p.actorId, name: p.name, tokenUuid: game.scenes?.get?.(p.sceneId)?.tokens?.get?.(p.tokenId)?.uuid ?? null, deployed: true });
    else if (placed.has(p.actorId)) out.left.push({ actorId: p.actorId, name: p.name, tokenUuid: placed.get(p.actorId), deployed: false });
    else out.kept.push({ actorId: p.actorId, name: p.name });
  }
  if (!leaving.size) return out;
  const after = await patchFormation(formationId, (stored) => {
    stored.members = (stored.members ?? []).filter((m) => !(m?.actorId && leaving.has(m.actorId)));
    stored.lights = (stored.lights ?? []).filter((l) => !leaving.has(l.bearerId));
    stored.spells = (stored.spells ?? []).filter((s) => !leaving.has(s.casterId));
  });
  if (after) await syncPartyActorSpeed(after);
  return out;
}

/**
 * Where a party token stands, as `placeBodies` takes an anchor: its top-left
 * corner and the level and elevation it is on, so a body put beside it reads the
 * walls and the floor the party does.
 */
function partyAnchor(partyToken) {
  const source = partyToken._source ?? partyToken;
  return { x: partyToken.x, y: partyToken.y, elevation: source.elevation ?? 0, level: typeof source.level === "string" ? source.level : undefined };
}

/** A token's size in squares, from its data. */
const tokenSquares = (data) => ({ w: data?.width ?? 1, h: data?.height ?? 1 });

/**
 * Is this member out of the party token, standing on the map rather than
 * riding inside it? An individual names its own token; a stack carries no
 * member token id and answers via its own marker instead. The one place both
 * are checked; `deployment.mjs` re-exports it, being unable to host it (it
 * imports this file).
 */
export const isMemberDeployed = (member) => Boolean(member?.deployedTokenId || member?.deployedStack);

/**
 * Is this member standing as a body the party's running combat took over?
 * Reads the record the way `combat-bridge.mjs` does: the member's own
 * `deployedCombatId` when it has one, and otherwise a deployed member with no
 * detach and no leave counts as the running combat's. Declared here because
 * `combat-bridge.mjs` imports this file.
 */
function heldByFight(formation, member) {
  const fight = formation.combat;
  if (!fight?.active || !isMemberDeployed(member)) return false;
  if (member.deployedCombatId) return member.deployedCombatId === fight.combatId;
  // A camper no combat took over is the camp's, not the fight's.
  return !member.detached && !member.left && !member.camped;
}

/**
 * Does something of this party hold the member where the Judge's move into
 * another party cannot reach it: a fight that took its token over, a camp it
 * sleeps in, or a stack of bodies out on the map? Such a member stays refused
 * to the Judge as to a player until the party lets it go.
 */
export const heldFast = (formation, member) => Boolean(member) && (heldByFight(formation, member) || Boolean(member.camped) || Boolean(member.deployedStack));

/**
 * Bring every deployed member of `members` back inside the party token before
 * their stashes are read.
 *
 * `tokenData` and `deployedTokenId` are two records of one fact — where this
 * member's body is — and only the recall knows they are mutually exclusive. It
 * refreshes the stash from the LIVE token before deleting it, so damage and
 * effects taken while detached survive into the restored token.
 *
 * Imported lazily: `deployment.mjs` imports this file, so a static import here
 * would close a cycle.
 */
async function recallDeployed(formation, members) {
  // A member asleep in the party token is recalled too: the recall wakes it.
  const deployed = (members ?? []).filter((m) => isMemberDeployed(m) || m?.camped);
  if (!deployed.length) return;
  try {
    // A camper wakes first, from the bodies the camp laid inside the party token.
    const { campActors, wakeBody } = await import("./camp-sleep.mjs");
    const { deployedTokens, recallMembers } = await import("./deployment.mjs");
    for (const member of deployed.filter((m) => m.camped)) {
      for (const actor of campActors(member, deployedTokens(member, getPartyScene(formation)))) await wakeBody(actor);
      delete member.camped;
    }
    await recallMembers(formation, { members: deployed });
  } catch (error) {
    console.error(`${MODULE_ID} | failed to recall deployed members before restoring their tokens`, error);
  }
}

/**
 * A member's stashed token as data to create again: a copy, or null when the
 * member has none or the stash names another actor. A stash is placed only
 * for the actor it names, so a member whose stash is another's is placed
 * from their own actor's token instead.
 */
export function memberStash(member) {
  const data = member?.tokenData;
  if (!data || (data.actorId && data.actorId !== (member.baseActorId ?? member.actorId))) return null;
  return foundry.utils.deepClone(data);
}

/**
 * Put stashed member tokens back on the map in one creation call. `grid`
 * restores the marching-order shape; otherwise each token takes the next
 * free square spiralling out from the party. Either way the block is
 * fitted to the scene. Consumes `tokenData` on the member records it is
 * given, clearing the stash as the cue that these characters are back on
 * the canvas.
 *
 * @param {object[]} members the member records to restore
 * @returns {Promise<number>} how many tokens were created
 */
async function restoreMemberTokens(formation, members, { grid = false } = {}) {
  // A stash whose actor is gone cannot be re-created (core's own
  // TokenDocument._preCreate resolves it to null), and Foundry creates the
  // batch in one call, so one dead member would abort every live one too.
  // A deployed member's stash is the stale pre-detach snapshot; callers
  // recall first (`recallDeployed`), and this filter guards the rest.
  const stashed = members.filter((m) => m?.tokenData && !isMemberDeployed(m) && getMemberActor(m));
  if (!stashed.length) return 0;
  const scene = getPartyScene(formation) ?? game.scenes.viewed;
  if (!scene) return 0;

  const partyToken = getPartyToken(formation);
  const anchor = partyToken ? { x: partyToken.x, y: partyToken.y } : null;
  // Read once and passed down.
  const heading = snapHeading(partyToken?.rotation);
  const origin = anchor && grid ? blockOrigin(formation, scene, anchor, { heading }) : null;
  // A column that walked a bend restores onto its own cells, a spaced one onto
  // its points where the token fits. Imported here, not at the top: column.mjs
  // imports this file.
  const columns = anchor && grid && partyToken.parent?.id === scene.id ? await import("./column.mjs") : null;
  const column = columns?.columnPlacement(formation, partyToken) ?? null;
  const fits = column ? columns.spotFits(formation, partyToken) : null;

  const toCreate = [];
  for (const member of stashed) {
    const data = memberStash(member) ?? (await getMemberActor(member).getTokenDocument()).toObject();
    delete data._id;
    toCreate.push(data);
  }
  // Off the grid of the marching order the members stand on the free squares beside the party token, all laid out at once.
  const spots = anchor && !grid ? placeBodies(scene, partyAnchor(partyToken), toCreate.map(tokenSquares)) : null;
  if (anchor) {
    stashed.forEach((member, i) => {
      const data = toCreate[i];
      const cell = formation.members.indexOf(member);
      const spot = column?.[cell]?.[0];
      const { x, y } = grid
        ? (spot ? columns.deploySpot(spot, { w: data.width, h: data.height, gs: Number(scene.grid?.size), fits }) : cellPosition(formation, scene, origin, cell, heading))
        : spots[i];
      data.x = x;
      data.y = y;
    });
  }

  await scene.createEmbeddedDocuments("Token", toCreate, { [KEEP_HIT_POINTS_OPTION]: true });
  for (const member of stashed) member.tokenData = null;
  return toCreate.length;
}

/**
 * Hand the lights each of these members bears back to the member's own flag,
 * where `bearerLights` reads them once the member is in no party. A summon bears
 * none of its own: its actor is the copy every creature of its kind shares.
 */
async function handBackLights(formation, members) {
  for (const member of members) {
    if (!member?.actorId || isSummonMember(member)) continue;
    const lights = (formation.lights ?? []).filter((l) => l.bearerId === member.actorId);
    const actor = lights.length ? getMemberActor(member) : null;
    if (actor) await writeActorLights(actor, [...actorFlagLights(actor), ...lights]);
  }
}

/**
 * Take several members out of the formation at the cost of ONE write.
 *
 * The batched primitive: every departing member's token is restored in one
 * creation call and the record is saved once, so the sheet refresh and the
 * environment sync that ride on that save happen once too — not once per
 * character. `removeMember` is this called with a single id.
 *
 * @param {string[]} actorIds the actors to drop
 * @param {object} [opts]
 * @param {boolean} [opts.restore] put their stashed tokens back on the map. A
 *   member the party's running combat deployed is neither recalled nor restored:
 *   its token stays where it stands, since its combatant stands on it.
 */
export async function removeMembers(formation, actorIds, { restore = true } = {}) {
  const leaving = new Set((actorIds ?? []).filter(Boolean));
  if (!leaving.size) return formation;
  // A summoner takes its summons with it. The stash names the summoner, a
  // deployed summon's included: its pre-deploy stash is kept until recall.
  const summoners = new Set([...leaving].map((id) => `Actor.${id}`));
  for (const m of formation.members) {
    if (isSummonMember(m) && m.actorId && summoners.has(summonOfData(m.tokenData).summonedBy)) leaving.add(m.actorId);
  }
  const departing = formation.members.filter((m) => m?.actorId && leaving.has(m.actorId));
  if (!departing.length) return formation;

  // The recall finds a member only while the record still lists it, so a
  // deployed member's token is brought in before the member is dropped.
  const returning = restore ? departing.filter((m) => !heldByFight(formation, m)) : [];
  await recallDeployed(formation, returning);

  // A group that names a departing member keeps the roles it held, for a bring-in.
  for (const m of departing) saveSubgroupRoles(formation, m.actorId, m.roles);
  formation.members = formation.members.filter((m) => !(m?.actorId && leaving.has(m.actorId)));
  // A leaver's lights go back to its own flag; spells cast by the departing members are dropped.
  await handBackLights(formation, departing);
  formation.lights = formation.lights.filter((l) => !leaving.has(l.bearerId));
  formation.spells = (formation.spells ?? []).filter((s) => !leaving.has(s.casterId));

  if (restore) await restoreMemberTokens(formation, returning);
  await syncPartyActorSpeed(formation);
  await updateFormation(formation);
  return formation;
}

/** Removes one member from the formation, restoring its token unless `restore` is false; see `removeMembers`. */
export async function removeMember(formation, actorId, { restore = true } = {}) {
  return removeMembers(formation, [actorId], { restore });
}

/** Whether the scene the party stood on is deleted, or its delete is on its way. A party never placed on one has none to lose. */
const partySceneGone = (formation) => Boolean(formation.sceneId) && (!getPartyScene(formation) || isSceneLeaving(formation.sceneId));

/**
 * Dissolve a formation without touching its party actor: restore every
 * stashed member token, remove the party token, and delete the record. With the
 * party's scene deleted no token is put back, and the Judge is told.
 * Both the second half of `disband` and the cleanup for a formation whose
 * party actor is already gone. See docs/formation/DECISIONS.md, "Phantom
 * records are pruned before anything else".
 */
export async function dissolveFormation(formation) {
  // A lost party's true-position markers have no episode once the record goes.
  await clearShadows(formation.id).catch((error) => console.error(`${MODULE_ID} | failed to clear shadow tokens`, error));
  try {
    await recallDeployed(formation, formation.members);
    // Read after the recall, which waits on the server while a scene can go.
    const stranded = partySceneGone(formation) && formation.members.some((m) => m?.tokenData);
    if (stranded) notifyGuidance("warn", game.i18n.format("ACKS-FORMATION.warn.disbandSceneGone", { name: formation.name }));
    const restored = stranded ? 0 : await restoreMemberTokens(formation, formation.members, { grid: true });
    // Clear every stash in one write, and only when there was a stash to clear.
    // The creation above is a single call, so there is no half-restored state to
    // guard against: either the tokens are on the canvas and the stashes go, or
    // nothing happened and a retry starts over from an untouched record.
    if (restored) {
      await patchFormation(formation.id, (rec) => {
        for (const stored of rec.members ?? []) stored.tokenData = null;
      });
    }
  } catch (error) {
    console.error(`${MODULE_ID} | failed to restore member tokens`, error);
  }
  try {
    await handBackLights(formation, formation.members);
  } catch (error) {
    console.error(`${MODULE_ID} | failed to hand the members' lights back`, error);
  }
  // The scene can vanish while the restoration above awaits, and its delete can
  // throw regardless; the record goes either way, or it is left orphaned. A
  // scene whose delete this client has sent takes the token with it, and a
  // write to it now reaches the server after that delete and fails there.
  try {
    const scene = getPartyScene(formation);
    const live = scene && !isSceneLeaving(scene.id) ? game.scenes.get(scene.id) : null;
    if (live && formation.tokenId && live.tokens.get(formation.tokenId)) {
      await live.deleteEmbeddedDocuments("Token", [formation.tokenId]);
    }
  } catch (error) {
    console.error(`${MODULE_ID} | failed to delete the party token`, error);
  } finally {
    await deleteFormationRecord(formation.id);
  }
}

/** Restore all member tokens, then remove the party token, actor, and record. */
export async function disband(formation) {
  await dissolveFormation(formation);
  // The record is already gone, so the deleteActor cleanup hook finds nothing
  // to do — no recursion.
  const actor = getPartyActor(formation);
  if (actor) await actor.delete();
}

/**
 * Drop every formation whose party actor no longer exists (restoring
 * anything stashed inside first). Runs once at ready on the primary GM,
 * the backstop for a record orphaned by a crash mid-flow, and again when the
 * column's stored frontage lands. Restoring member tokens places them by the
 * column's spacing, so it waits until that is known (`atRestKnown`)
 * and puts nobody back by an unspaced layout.
 */
export async function pruneFormations() {
  for (const formation of Object.values(getFormations())) {
    if (formation.actorId && game.actors.get(formation.actorId)) continue;
    if (!atRestKnown(formation)) return;
    console.info(`${MODULE_ID} | pruning formation "${formation.name}" — its party actor is gone`);
    try {
      await dissolveFormation(formation);
    } catch (error) {
      console.error(`${MODULE_ID} | failed to prune formation "${formation.name}"`, error);
    }
  }
}

/** Swap two grid cells (member↔member or member↔blank). */
export async function swapCells(formation, index, delta) {
  const target = index + delta;
  const count = marchLength(formation);
  if (index < 0 || index >= count || target < 0 || target >= count) return formation;
  const cells = formation.members;
  [cells[index], cells[target]] = [cells[target], cells[index]];
  await updateFormation(formation);
  return formation;
}

/** Append an empty slot to the marching grid. */
export async function addBlank(formation) {
  formation.members.push({ blank: true });
  await updateFormation(formation);
  return formation;
}

/** Remove the blank cell at a grid position. */
export async function removeBlank(formation, index) {
  if (formation.members[index]?.blank) {
    formation.members.splice(index, 1);
    await updateFormation(formation);
  }
  return formation;
}

/* -------------------------------------------- */
/*  Marching shape & placement                  */
/* -------------------------------------------- */

/**
 * The marching order as a companion module consumes it: one row per real
 * member, in file order, with the rank/file cell computed from the
 * current frontage and the member's roles named. No token snapshots ride
 * along. Published on `api.formation.marchingOrder`, a versioned contract
 * a trap module keys on.
 */
export function marchingOrder(formation) {
  const frontage = getFrontage(formation);
  return realMembers(formation).map((member, index) => {
    const actor = getMemberActor(member);
    return {
      actorId: member.actorId,
      name: actor?.name ?? null,
      roles: [...(member.roles ?? [])],
      rank: Math.floor(index / frontage),
      file: index % frontage,
    };
  });
}

/**
 * How many march abreast (RR p. 264). A read of stored state: a missing or
 * corrupt value degrades to single file; the number a Judge types is
 * validated where it is typed, so a bad entry is refused rather than
 * rounded here.
 */
export function getFrontage(formation) {
  const stored = Math.floor(Number(formation?.frontage));
  return Number.isFinite(stored) && stored >= 1 ? stored : 1;
}

/**
 * The cell offset a sheet's arrow (`up`, `down`, `left`, `right`) moves a cell
 * by in a grid `frontage` wide: a rank up or down, one cell along a rank, and 0
 * where the arrow points off a left or right edge or names no direction. The one
 * reading of an arrow, for the player's move and the press of a blank cell.
 */
export function arrowDelta(frontage, index, dir) {
  if (dir === "up") return -frontage;
  if (dir === "down") return frontage;
  if (dir === "left") return index % frontage === 0 ? 0 : -1;
  if (dir === "right") return index % frontage === frontage - 1 ? 0 : 1;
  return 0;
}

/**
 * Ranks deep at the current frontage. Measured in BODIES, so a stack takes up
 *  the ground it actually covers.
 */
export function partyDepth(formation, count = formationBodies(formation)) {
  return Math.max(1, Math.ceil(Math.max(count, 1) / getFrontage(formation)));
}

/**
 * The marching order as the column lays it on the party token's scene: the
 * rows `marchingOrder` gives, with each member's rank and file taken from the
 * seat of the member's first body (`columnFor`), so a blank square and every
 * body of a stack take their ground and a file a wall squeezes out stands a
 * rank back. Internal: the trap sequence reads it, and `marchingOrder`, the
 * published contract, stays as it is.
 *
 * Where no column is laid (no party token on its scene, or a scene that lays
 * none) the answer is `marchingOrder`. `rankFeet` is the imported rank
 * interval where the scene is spaced, else the scene's own cell in feet (an
 * unspaced column lays one body per cell), else null where the scene says
 * neither.
 * @param {object} formation
 * @returns {Promise<{order: object[], rankFeet: number|null}>}
 */
export async function laidOrder(formation) {
  const token = getPartyToken(formation);
  const cellFeet = sceneFeetPerCell(token?.parent) || null;
  // column.mjs imports this file; loaded here, after both have evaluated.
  const laid = token ? (await import("./column.mjs")).columnFor(formation, token) : null;
  if (!laid?.column) return { order: marchingOrder(formation), rankFeet: cellFeet };
  const order = [];
  let body = 0;
  for (const member of formation.members ?? []) {
    if (member && !member.blank && member.actorId) {
      const seat = laid.seats[body] ?? { rank: 0, file: 0 };
      order.push({ actorId: member.actorId, name: getMemberActor(member)?.name ?? null, roles: [...(member.roles ?? [])], rank: seat.rank, file: seat.file });
    }
    body += cellBodies(member);
  }
  return { order, rankFeet: laid.rankFeet ?? cellFeet };
}

/**
 * The world's default party shape (`SETTING_PARTY_TOKEN_SHAPE`), `order` before
 * `init` or on a stored value that is no shape.
 */
export function defaultPartyShape() {
  try {
    const stored = game.settings.get(MODULE_ID, SETTING_PARTY_TOKEN_SHAPE);
    return PARTY_TOKEN_SHAPES.includes(stored) ? stored : PARTY_TOKEN_SHAPES[0];
  } catch {
    return PARTY_TOKEN_SHAPES[0];
  }
}

/**
 * What this party's token is on the map (`PARTY_TOKEN_SHAPES`): the shape its
 * sheet chose, else the world's default.
 */
export function partyTokenShape(formation) {
  const own = formation?.tokenShape;
  return PARTY_TOKEN_SHAPES.includes(own) ? own : defaultPartyShape();
}

/* -------------------------------------------- */
/*  Heading                                     */
/* -------------------------------------------- */

/**
 * The four cardinals a marching block can point down, as unit vectors in scene
 * space — where **y grows downward**, so south is `+y`.
 *
 * `forward` is the way the party is walking and `right` is the party's own right
 * hand. Files spread along `right` and ranks stack up BEHIND the front one
 * (against `forward`), so this pair is the whole of the rotation: no angles, no
 * trigonometry, and every offset stays an exact whole number of squares.
 */
export const HEADINGS = Object.freeze({
  south: Object.freeze({ forward: { x: 0, y: 1 }, right: { x: -1, y: 0 } }),
  west: Object.freeze({ forward: { x: -1, y: 0 }, right: { x: 0, y: -1 } }),
  north: Object.freeze({ forward: { x: 0, y: -1 }, right: { x: 1, y: 0 } }),
  east: Object.freeze({ forward: { x: 1, y: 0 }, right: { x: 0, y: 1 } }),
});

/**
 * The cardinals in the order Foundry's rotation degrees run through them, so a
 * quarter turn is one step along this list.
 */
export const HEADING_QUADRANTS = Object.freeze(["south", "west", "north", "east"]);

/**
 * Where a formation marches when nothing has said otherwise.
 *
 * South, because that is what an unrotated token already means: a formation
 * whose token is not on a scene at all and one whose token has never turned
 * must lay out the same way, and Foundry's own zero is the only value both of
 * them can agree on.
 */
export const DEFAULT_HEADING = "south";

/**
 * A token rotation snapped to the cardinal it lies nearest.
 *
 * Foundry measures `TokenDocument#rotation` in degrees with **zero facing
 * south**, running through west at 90 — and core writes that field itself every
 * time a token is dragged or walked (the `tokenAutoRotate` setting, on by
 * default), so the party token is already a record of which way the party last
 * marched. Nothing here needs storing.
 *
 * A rotation that is not a number is not a facing of zero — it is a token that
 * never answered, and it takes the default rather than pointing south by
 * accident.
 */
export function snapHeading(rotation) {
  const degrees = Number(rotation);
  if (!Number.isFinite(degrees)) return DEFAULT_HEADING;
  const quadrant = ((Math.round(degrees / 90) % 4) + 4) % 4;
  return HEADING_QUADRANTS[quadrant];
}

/** Which way this formation is marching: its party token's facing, snapped. */
export function formationHeading(formation) {
  return snapHeading(getPartyToken(formation)?.rotation);
}

/** The heading's unit vectors, falling back rather than throwing on a bad key. */
function headingVectors(heading) {
  return HEADINGS[heading] ?? HEADINGS[DEFAULT_HEADING];
}

/**
 * Folds a negative zero back to zero.
 *
 * Multiplying an offset of nothing by a negative axis produces `-0`, which is
 * arithmetically the same square and compares as a different one. Adding zero is
 * the only correction that leaves every other value — NaN included — alone.
 */
const unsigned = (n) => n + 0;

/**
 * Grid offset (in grid units) of the index-th BODY in formation shape.
 *
 * The rank/file pair is the same at every heading — the marching order does not
 * change because the party turned a corner — and only the two axes it is laid
 * against rotate. Ranks are subtracted rather than added because rank 1 walks
 * BEHIND rank 0, which is backwards along the way the party faces.
 */
export function formationOffset(formation, index, heading = formationHeading(formation)) {
  const frontage = getFrontage(formation);
  const file = index % frontage;
  const rank = Math.floor(index / frontage);
  const { forward, right } = headingVectors(heading);
  return {
    dx: unsigned(file * right.x - rank * forward.x),
    dy: unsigned(file * right.y - rank * forward.y),
  };
}

/**
 * Which BODY the given marching-order cell starts at.
 *
 * Cells and bodies are the same thing only while every occupant is one person.
 * A stack of forty pushes everything behind it forty squares down the line, so
 * the ground position of a cell is read from the bodies ahead of it and never
 * from its own index.
 */
export function cellBodyIndex(formation, cell) {
  const cells = formation?.members ?? [];
  let index = 0;
  for (let i = 0; i < cell && i < cells.length; i++) index += cellBodies(cells[i]);
  return index;
}

/**
 * How many grid cells across and down the PLAYABLE area of a scene holds, or
 * null when the scene cannot say (no grid, or dimensions not computed yet).
 * @returns {{cols: number, rows: number}|null}
 */
export function sceneGridExtent(scene) {
  const gs = scene?.grid?.size;
  const rect = scene?.dimensions?.sceneRect ?? scene?.dimensions?.rect ?? null;
  if (!gs || !rect?.width || !rect?.height) return null;
  return { cols: Math.max(1, Math.floor(rect.width / gs)), rows: Math.max(1, Math.floor(rect.height / gs)) };
}

/**
 * The widest line this scene can actually hold, or null when it cannot say.
 * The ceiling on frontage is the map, never a number chosen here.
 */
export function maxFrontage(scene) {
  return sceneGridExtent(scene)?.cols ?? null;
}

/** Pixel range a 1×1 token may occupy on this scene, or null with no scene. */
export function sceneBounds(scene) {
  const gs = scene?.grid?.size;
  const rect = scene?.dimensions?.sceneRect ?? scene?.dimensions?.rect ?? null;
  if (!gs || !rect?.width || !rect?.height) return null;
  return {
    minX: rect.x,
    minY: rect.y,
    maxX: rect.x + Math.max(0, rect.width - gs),
    maxY: rect.y + Math.max(0, rect.height - gs),
  };
}

/** A position pinned inside the scene. Unbounded scenes pass through. */
export function clampToScene(scene, x, y) {
  const bounds = sceneBounds(scene);
  if (!bounds) return { x, y };
  return {
    x: Math.min(Math.max(x, bounds.minX), bounds.maxX),
    y: Math.min(Math.max(y, bounds.minY), bounds.maxY),
  };
}

/**
 * Where the marching block's front-left cell goes so that the WHOLE block lands
 * on the scene.
 *
 * The block is shifted, never squashed: pinning each token to the edge instead
 * would pile every rear rank onto the last row. A block deeper or wider than the
 * scene itself starts hard against the edge it overruns and the per-cell clamp
 * takes over.
 *
 * Span is NOT horizontal and depth is NOT vertical — that only holds while the
 * party marches north or south, and the two exchange axes the moment it turns
 * east or west. So the clamp is written over the block's real reach in each
 * direction, which the heading's own vectors give: the front rank cell may now
 * need room to its left and above it, not only to its right and below.
 *
 * @param {{x: number, y: number}} anchor where the block would start unclamped
 *   (the party token)
 * @param {object} [opts]
 * @param {number} [opts.count] bodies to fit, when it is not the whole formation
 * @param {string} [opts.heading] a key of HEADINGS
 */
export function blockOrigin(formation, scene, anchor, { count, heading = formationHeading(formation) } = {}) {
  const gs = scene?.grid?.size ?? 0;
  const bounds = sceneBounds(scene);
  if (!bounds || !gs) return { x: anchor.x, y: anchor.y };
  const bodies = count ?? formationBodies(formation);
  // The block is as wide as the bodies actually FILL, not as wide as the frontage
  // allows: a five-strong party ordered twelve abreast is five squares wide, and
  // reserving twelve would shove it away from where the party stands.
  const span = Math.min(getFrontage(formation), Math.max(bodies, 1)) - 1;
  const depth = partyDepth(formation, bodies) - 1;
  const { forward, right } = headingVectors(heading);

  // How far the block reaches either side of the anchor along one axis, in grid
  // units. The two terms are the file spread and the rank stack; because the
  // cardinals are axis-aligned, exactly one of them is non-zero per axis, so
  // this bounding box is exact rather than conservative.
  const reach = (axis) => {
    const files = span * right[axis];
    const ranks = -depth * forward[axis];
    return { min: Math.min(0, files, ranks), max: Math.max(0, files, ranks) };
  };
  const x = reach("x");
  const y = reach("y");
  return {
    x: Math.max(bounds.minX - x.min * gs, Math.min(anchor.x, bounds.maxX - x.max * gs)),
    y: Math.max(bounds.minY - y.min * gs, Math.min(anchor.y, bounds.maxY - y.max * gs)),
  };
}

/**
 * Scene position of one marching-order cell, measured from a block origin. For
 *  a stack this is where its FIRST body stands — see `cellPositions`.
 */
export function cellPosition(formation, scene, origin, cell, heading) {
  return bodyPosition(formation, scene, origin, cellBodyIndex(formation, cell), heading);
}

/** Scene position of the index-th body of the block. */
export function bodyPosition(formation, scene, origin, body, heading = formationHeading(formation)) {
  const gs = scene?.grid?.size ?? 0;
  const { dx, dy } = formationOffset(formation, body, heading);
  return clampToScene(scene, origin.x + dx * gs, origin.y + dy * gs);
}

/**
 * Every square one marching-order cell occupies, in order: one for an
 * individual, and one per living body for a stack.
 *
 * This is what lets a stack lie in the line instead of beside it — forty
 * mercenaries at a frontage of seven fill the rest of their rank and flow into
 * the ranks behind, and the occupant that follows them starts after the last of
 * them rather than on top of the first.
 *
 * @returns {{x: number, y: number}[]} one position per body of the cell
 */
export function cellPositions(formation, scene, origin, cell, heading) {
  const first = cellBodyIndex(formation, cell);
  const bodies = cellBodies(formation?.members?.[cell]);
  return Array.from({ length: bodies }, (_, i) => bodyPosition(formation, scene, origin, first + i, heading));
}

/**
 * Reorder into an **I-formation** (RR p. 264 guidance): a FULL front line of
 * the best fighters and a FULL back line of rear guard / missile users are
 * staffed first; whatever remains — non-combatants, the vulnerable mapper,
 * spellcasters — holds the middle ranks, centered with blank slots padding
 * the edges so the utility core never walks the flanks.
 */
export async function autoArrange(formation) {
  const POLEARM = /spear|polearm|pole\s*arm|lance|pike|halberd|glaive/i;
  const frontage = getFrontage(formation);

  const entries = realMembers(formation).filter((member) => !atBase(member)).map((member, index) => {
    const actor = getMemberActor(member);
    const items = actor?.items ?? [];
    const roles = member.roles ?? [];
    const equipped = [...items].filter((i) => i.type === ITEM_TYPE.weapon && i.system?.equipped);
    const caster = [...items].some((i) => i.type === ITEM_TYPE.spell);
    const ac = Number(actor?.system?.ac?.value ?? 0);

    // Pools: front-capable, back-capable, utility (middle).
    let pool;
    let priority;
    if (roles.includes(ROLES.NONCOMBATANT) || roles.includes(ROLES.MAPPER)) {
      pool = "mid";
      priority = 0;
    } else if (roles.includes(ROLES.REARGUARD)) {
      pool = "back";
      priority = 0;
    } else if (equipped.some((w) => w.system?.missile && !w.system?.melee)) {
      pool = "back";
      priority = 1;
    } else if (caster) {
      pool = "mid";
      priority = 1;
    } else if (roles.includes(ROLES.SCOUT)) {
      pool = "front";
      priority = 0;
    } else if (equipped.some((w) => POLEARM.test(w.name))) {
      pool = "front";
      priority = 2; // spears behind the shield wall when the front is full
    } else {
      pool = "front";
      priority = 1;
    }
    return { member, index, pool, priority, ac };
  });

  const byOrder = (a, b) => a.priority - b.priority || b.ac - a.ac || a.index - b.index;
  const front = entries.filter((e) => e.pool === "front").sort(byOrder);
  const back = entries.filter((e) => e.pool === "back").sort(byOrder);
  const mid = entries.filter((e) => e.pool === "mid").sort(byOrder);

  // Staff the full front line first, then the full back line, from the most
  // combat-capable available; utility only fills lines as a last resort.
  const take = (n, ...pools) => {
    const out = [];
    for (const pool of pools) while (out.length < n && pool.length) out.push(pool.shift());
    return out;
  };
  const frontLine = take(frontage, front, back, mid);
  const backLine = take(frontage, back, front, mid);
  const middle = [...front, ...mid, ...back]; // leftovers, fighters first

  // Middle ranks: chunk to frontage, centering each rank with blank slots.
  const cells = frontLine.map((e) => e.member);
  while (middle.length) {
    const rank = middle.splice(0, frontage).map((e) => e.member);
    const pad = frontage - rank.length;
    const left = Math.floor(pad / 2);
    cells.push(
      ...Array.from({ length: left }, () => ({ blank: true })),
      ...rank,
      ...Array.from({ length: pad - left }, () => ({ blank: true })),
    );
  }
  if (backLine.length) {
    // Keep the back line the LAST rank: pad the row before it if uneven.
    const remainder = cells.length % frontage;
    if (remainder) cells.push(...Array.from({ length: frontage - remainder }, () => ({ blank: true })));
    cells.push(...backLine.map((e) => e.member));
  }

  formation.members = [...cells, ...awayOf(formation)];
  await updateFormation(formation);
  return formation;
}

/**
 * Take up or set down a role.
 *
 * TAKING one is what is gated: a role with a declared kit (`ROLE_GEAR`) needs
 * that kit in the character's hands — a pole to probe with, a quill and
 * parchment to map with. Setting a role DOWN is never gated; a character can
 * always stop doing a job.
 *
 * `override` is the Judge saying it happens anyway: the kit is supplied and the
 * hands emptied (see judge-override.mjs) instead of the role being refused.
 * @param {object} [opts]
 * @param {boolean} [opts.override] GM authority — equip rather than refuse
 */
export async function toggleRole(formation, actorId, role, { override = false } = {}) {
  const member = formation.members.find((m) => m.actorId === actorId);
  if (!member) return formation;
  member.roles ??= [];

  if (!member.roles.includes(role)) {
    const actor = getMemberActor(member);
    if (override) await equipForRole(actor, role);
    const missing = missingRoleGear(actor, role);
    if (missing.length) {
      notifyGuidance("warn",
        game.i18n.format("ACKS-FORMATION.warn.noRoleGear", {
          name: actor?.name ?? "?",
          role: game.i18n.localize(ROLE_LABELS[role] ?? role),
          items: missing.map((spec) => game.i18n.localize(spec.label)).join(", "),
        }),
      );
      // A Judge who overrode is told what could not be supplied, not stopped by
      // it — the role goes on regardless.
      if (!override) return formation;
    }
    // The kit is HELD, so the hands it takes must be spare, as a light's one
    // hand must be before it is struck. Room, not free hands (an elective
    // two-handed grip yields), read through the equipment feature as the light
    // path reads it; an unreadable count skips the check rather than refusing.
    // The override has already emptied the hands (`equipForRole`), and a Judge
    // is told what could not be emptied, not stopped by it.
    const needed = ROLE_HAND_COST[role] ?? 0;
    if (needed > 0 && !override) {
      let spare = null;
      let held = "";
      try {
        spare = globalThis.acksExtras?.equipment?.spareHands?.(actor) ?? null;
        held = globalThis.acksExtras?.equipment?.heldHandsClause?.(actor) ?? "";
      } catch (error) {
        console.error(`${MODULE_ID} | hand count failed`, error);
      }
      if (Number.isFinite(spare) && spare < needed) {
        notifyGuidance("warn",
          game.i18n.format(held ? "ACKS-FORMATION.warn.noRoleHandsHeld" : "ACKS-FORMATION.warn.noRoleHands", {
            name: actor?.name ?? "?",
            role: game.i18n.localize(ROLE_LABELS[role] ?? role),
            n: needed,
            held,
          }),
        );
        return formation;
      }
    }
    member.roles.push(role);
  } else {
    member.roles = member.roles.filter((r) => r !== role);
  }

  await updateFormation(formation);
  // A role can fill hands (the mapper's kit), so the equipment feature recomputes
  // the loadout off this exactly as it does off a light being struck.
  Hooks.callAll("acksExtras.roleChanged", getMemberActor(member), {
    actorId,
    role,
    held: member.roles.includes(role),
  });
  return formation;
}

/** Formation records and members, spread at the top of `acksExtras.formation`. */
export const publicApi = {
  getFormation,
  marchingOrder,
  getFormations,
  // Drops several members in one write.
  removeMembers,
  // Hand integration for the equipment feature: `handsOccupied` is how many
  // hands the mapper's kit fills, `kitInHand` the items it lists at them;
  // `getFormationForActor` and the light mutators let equipment's sheet
  // controls light, douse and shutter by actor.
  handsOccupied,
  heldLightCount,
  kitInHand,
  getFormationForActor,
  // Vehicles reach formation through here, not by import, since formation
  // imports vehicles (vehicles/deploy.mjs stands a deployed place beside the
  // party whose train it is in).
  formationCarrying,
  getPartyToken,
  // lib/light.mjs reads this, through the namespace, to decide which record
  // owns an actor's lights; removing it sends every member's token back to
  // its own empty actor flag.
  lightsForBearer,
  // lib/carried-light-figure.mjs recomputes the radii every light entry stores
  // through these two.
  lightRecords,
  storeLightRadii,
};
