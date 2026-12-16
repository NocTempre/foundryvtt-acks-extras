// @ts-check
/* global game, foundry, fromUuid */
/**
 * A stack's mounts, the Foundry half (`group-mount-logic.mjs` decides). When a
 * row whose generation recorded a mount deploys, each rider body made gets the
 * mount's token beside it, paired to it by the rider link (`attach`) and
 * wearing `MOUNT_FLAG` to name the rider's roster record. The mount is found as
 * the chip finds it, a library creature coming in as a world actor made once
 * and reused. It is never gated on: a mount that cannot be had, or a seat
 * Foundry does not let make it, gives riders without mounts and one notice.
 * Recall and a hand-deleted rider gather the mounts back through
 * `mountedBodies` (the reads) and the outcome in `group.mjs`.
 */
import { GROUP_LANG_PREFIX, KEEP_HIT_POINTS_OPTION, MODULE_ID } from "./constants.mjs";
import { ATTACH_FLAG, attach } from "./attachment.mjs";
import { findMountAwaited } from "./gen-chips.mjs";
import { cleanDelta, MEMBER_FLAG } from "./group-logic.mjs";
import { MOUNT_COPY_FLAG, MOUNT_FLAG, dropTokenLink, mountFlagFor, mountGoes, mountStandAt, riderKeyOfMount } from "./group-mount-logic.mjs";
import { makeLoc } from "./util.mjs";
import { libraryCopyOf } from "./doc-copy.mjs";
import { notifyGuidance } from "./notify.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {import("./group-mount-logic.mjs").DeltaSource} DeltaSource */
/** @typedef {import("./gen-chips-logic.mjs").Mount} Mount */

/**
 * A stack's roster record as the mount code reads it.
 * @typedef {object} RosterRecord
 * @property {string} key
 * @property {{delta?: DeltaSource, dead?: boolean} | null} [mount]
 */

/**
 * A group actor: its `system` answers a stack by key.
 * @typedef {Actor & {system: {stackOf: (key: string) => {gen?: {mount?: Mount | null} | null, roster: RosterRecord[]} | null}}} GroupActor
 */

/**
 * Makes the world actor a stack's base stands on from a snapshot (`resolveBaseActor`).
 * @typedef {(group: GroupActor, tmpl: {label: string, snapshot: object}) => Promise<{actor: Actor.Stored | null}>} BaseResolver
 */

/**
 * A rider token deployed beside its roster record, and the record.
 * @typedef {{rider: TokenDocument, record: RosterRecord}} GoingRider
 */

const loc = makeLoc(GROUP_LANG_PREFIX);

/**
 * Whether a resolved document is an actor.
 * @param {unknown} doc
 * @returns {doc is Actor.Stored}
 */
const isActorDoc = (doc) => isRecord(doc) && doc["documentName"] === "Actor";

/**
 * Whether an actor can roll its hit dice (the system's monster does).
 * @param {Actor.Stored} actor
 * @returns {actor is Actor.Stored & {rollHP: (reroll: boolean) => Promise<{total: number}>}}
 */
const rollsHp = (actor) => "rollHP" in actor && typeof actor.rollHP === "function";

/**
 * A token's delta as a stack stores it: derived effects off, and the rider link
 * to a mount's token (which is gone once the token is) with them.
 * @param {DeltaSource} delta an ActorDelta source
 * @returns {object}
 */
// eslint-disable-next-line @typescript-eslint/no-unsafe-return -- cleanDelta (group-logic.mjs) is untyped
export const storableDelta = (delta) => cleanDelta(dropTokenLink(delta, ATTACH_FLAG));

/**
 * The mount tokens standing on `scenes`, by the rider record each names.
 * @param {Iterable<Scene> | null | undefined} scenes
 * @returns {Map<string, TokenDocument.Stored[]>} by `riderKey`
 */
export function mountedBodies(scenes) {
  /** @type {Map<string, TokenDocument.Stored[]>} */
  const found = new Map();
  for (const scene of scenes ?? []) {
    for (const token of scene.tokens) {
      const key = riderKeyOfMount(token.getFlag(MODULE_ID, MOUNT_FLAG));
      if (!key) continue;
      const bodies = found.get(key) ?? [];
      bodies.push(token);
      found.set(key, bodies);
    }
  }
  return found;
}

/**
 * The world actor a recorded mount stands on: the creature itself where it is a
 * world actor, else the world copy already made of the library creature (or one
 * the Judge dragged out of its shelf), else a new one made through `resolveBase`
 * (the way a deployed stack's base is made from its snapshot). Null where no
 * creature is found.
 *
 * @param {GroupActor} group
 * @param {Mount | null | undefined} mount
 * @param {BaseResolver} resolveBase
 * @returns {Promise<Actor.Stored|null>}
 */
async function mountActor(group, mount, resolveBase) {
  const found = await findMountAwaited(mount);
  if (!found) return null;
  /** @type {unknown} */
  let doc = await fromUuid(found.uuid);
  if (isActorDoc(doc) && doc.isToken) doc = doc.token?.baseActor ?? doc;
  if (!isActorDoc(doc)) return null;
  if (!doc.pack) return doc;
  const held = game.actors.find((a) => a.getFlag(MODULE_ID, MOUNT_COPY_FLAG) === doc.uuid || a._stats.compendiumSource === doc.uuid);
  if (held) return held;
  const snapshot = libraryCopyOf(doc.toObject());
  foundry.utils.setProperty(snapshot, `flags.${MODULE_ID}.${MOUNT_COPY_FLAG}`, doc.uuid);
  const { actor } = await resolveBase(group, { label: doc.name, snapshot });
  return actor ?? null;
}

/**
 * A new mount's hit points: its hit dice rolled as a stack's bodies are. Null where the creature names no hit dice.
 * @param {Actor.Stored} actor
 * @returns {Promise<number | null>}
 */
async function freshHit(actor) {
  /** @type {unknown} */
  const system = actor.system;
  const hp = isRecord(system) ? system["hp"] : null;
  if (!isRecord(hp) || !hp["hd"]) return null;
  try {
    return rollsHp(actor) ? (await actor.rollHP(false)).total : null;
  } catch {
    return null;
  }
}

/**
 * The token data of one mount, standing beside its rider.
 * @param {{actor: Actor.Stored, scene: Scene, rider: TokenDocument, record: RosterRecord, group: GroupActor, stackKey: string}} args
 * @returns {Promise<Record<string, unknown>>}
 */
async function mountTokenData({ actor, scene, rider, record, group, stackKey }) {
  const place = mountStandAt(rider, scene.grid.size);
  /** @type {Record<string, unknown>} */
  const spot = { ...place, hidden: rider.hidden, elevation: rider.elevation };
  if ("level" in rider && rider.level !== undefined) spot["level"] = rider.level;
  /** @type {Record<string, unknown>} */
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- plain token source data; the rule matches the item `Uses` class by shape
  const data = (await actor.getTokenDocument(spot, { parent: scene })).toObject();
  delete data["_id"];
  data["actorLink"] = false;
  const kept = record.mount?.delta;
  if (kept && Object.keys(kept).length) {
    data["delta"] = foundry.utils.deepClone(kept);
  } else {
    const hp = await freshHit(actor);
    if (hp !== null) data["delta"] = { system: { hp: { value: hp, max: hp } } };
  }
  foundry.utils.setProperty(data, `flags.${MODULE_ID}.${MOUNT_FLAG}`, mountFlagFor(group.uuid ?? "", stackKey, record.key));
  return data;
}

/**
 * Stand the mount of a stack's row beside each rider just deployed, and pair each
 * to its rider. A rider whose record has the mount dead goes without. Everything
 * that can fail is caught: the riders are already on the scene, and one notice
 * for the whole deploy names the mount where any rider was left without it.
 *
 * @param {object} o
 * @param {GroupActor} o.group
 * @param {string} o.stackKey
 * @param {Scene} o.scene
 * @param {TokenDocument[]} o.riders the rider tokens the deploy made
 * @param {BaseResolver} o.resolveBase the stack-base maker, `resolveBaseActor`
 * @returns {Promise<void>}
 */
export async function standMounts({ group, stackKey, scene, riders, resolveBase }) {
  const stack = group.system.stackOf(stackKey);
  const mount = stack?.gen?.mount;
  const name = String(mount?.label ?? "").trim() || String(mount?.uuid ?? "").trim();
  if (!stack || !name) return;
  /** @type {GoingRider[]} */
  const going = [];
  for (const rider of riders) {
    const record = stack.roster.find((m) => m.key === rider.getFlag(MODULE_ID, MEMBER_FLAG));
    if (record && mountGoes(record)) going.push({ rider, record });
  }
  if (!going.length) return;
  let left = going.length;
  try {
    const actor = await mountActor(group, mount, resolveBase);
    if (actor) left = await placeMounts({ actor, scene, going, group, stackKey });
  } catch (err) {
    console.warn(`${MODULE_ID} | a stack's mount could not be placed`, err);
  }
  if (left) notifyGuidance("warn", loc("warn.mountMissing", { name }));
}

/**
 * Create the mounts and pair them; how many riders are left without one.
 * @param {{actor: Actor.Stored, scene: Scene, going: GoingRider[], group: GroupActor, stackKey: string}} args
 * @returns {Promise<number>}
 */
async function placeMounts({ actor, scene, going, group, stackKey }) {
  /** @type {Record<string, unknown>[]} */
  const data = [];
  for (const { rider, record } of going) data.push(await mountTokenData({ actor, scene, rider, record, group, stackKey }));
  // @ts-expect-error -- the module's own operation option is read by its token hooks and is not in Foundry's operation type
  const made = await scene.createEmbeddedDocuments("Token", data, { [KEEP_HIT_POINTS_OPTION]: true });
  let left = going.length - made.length;
  for (const mounted of made) {
    const flag = mounted.getFlag(MODULE_ID, MOUNT_FLAG);
    const key = isRecord(flag) ? flag["member"] : undefined;
    const rider = going.find((g) => g.record.key === key)?.rider;
    const riderActor = rider?.actor;
    const mountActorDoc = mounted.actor;
    let paired = false;
    try {
      paired = riderActor && mountActorDoc ? (await attach(riderActor, mountActorDoc, "rider")).ok : false;
    } catch (err) {
      console.warn(`${MODULE_ID} | a mount could not be paired to its rider`, err);
    }
    if (paired) continue;
    left++;
    await scene.deleteEmbeddedDocuments("Token", [mounted.id]).catch(() => null);
  }
  return left;
}

/**
 * Take the pairing off mounts left standing: they are no one's mount any more.
 * @param {Iterable<TokenDocument>} tokens
 * @returns {Promise<void>}
 */
export async function unpairMounts(tokens) {
  for (const token of tokens) {
    try {
      await token.unsetFlag(MODULE_ID, MOUNT_FLAG);
    } catch (err) {
      console.warn(`${MODULE_ID} | could not unpair a mount token`, err);
    }
  }
}
