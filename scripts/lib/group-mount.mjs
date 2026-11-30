/* global game, foundry, ui, Roll, fromUuid */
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

const loc = makeLoc(GROUP_LANG_PREFIX);

/**
 * A token's delta as a stack stores it: derived effects off, and the rider link
 * to a mount's token (which is gone once the token is) with them.
 * @param {object} delta an ActorDelta source
 */
export const storableDelta = (delta) => cleanDelta(dropTokenLink(delta, ATTACH_FLAG));

/**
 * The mount tokens standing on `scenes`, by the rider record each names.
 * @param {Iterable<Scene>} scenes
 * @returns {Map<string, TokenDocument[]>} by `riderKey`
 */
export function mountedBodies(scenes) {
  const found = new Map();
  for (const scene of scenes ?? []) {
    for (const token of scene?.tokens ?? []) {
      const key = riderKeyOfMount(token?.getFlag?.(MODULE_ID, MOUNT_FLAG));
      if (!key) continue;
      if (!found.has(key)) found.set(key, []);
      found.get(key).push(token);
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
 * @param {Actor} group
 * @param {{uuid?: string, label?: string}} mount
 * @param {(group: Actor, tmpl: object) => Promise<{actor: Actor|null}>} resolveBase
 * @returns {Promise<Actor|null>}
 */
async function mountActor(group, mount, resolveBase) {
  const found = await findMountAwaited(mount);
  if (!found) return null;
  let doc = await fromUuid(found.uuid);
  if (doc?.documentName === "Actor" && doc.isToken) doc = doc.token?.baseActor ?? doc;
  if (doc?.documentName !== "Actor") return null;
  if (!doc.pack) return doc;
  const held = (game.actors ?? []).find((a) => a.getFlag(MODULE_ID, MOUNT_COPY_FLAG) === doc.uuid || a._stats?.compendiumSource === doc.uuid);
  if (held) return held;
  const snapshot = doc.toObject();
  for (const key of ["_id", "folder", "sort", "_stats", "ownership"]) delete snapshot[key];
  if (snapshot.flags?.[MODULE_ID]) {
    delete snapshot.flags[MODULE_ID].cookbook;
    delete snapshot.flags[MODULE_ID].templatePart;
  }
  foundry.utils.setProperty(snapshot, `flags.${MODULE_ID}.${MOUNT_COPY_FLAG}`, doc.uuid);
  const { actor } = await resolveBase(group, { label: doc.name, snapshot });
  return actor ?? null;
}

/** A new mount's hit points: its hit dice rolled as a stack's bodies are. Null where the creature names no hit dice. */
async function freshHit(actor) {
  const hd = actor.system?.hp?.hd;
  if (!hd) return null;
  try {
    return (await new Roll(String(hd)).evaluate()).total;
  } catch {
    return null;
  }
}

/** The token data of one mount, standing beside its rider. */
async function mountTokenData({ actor, scene, rider, record, group, stackKey }) {
  const place = mountStandAt(rider, scene.grid?.size ?? scene.dimensions?.size);
  const spot = { ...place, hidden: rider.hidden };
  for (const key of ["elevation", "level"]) if (rider[key] !== undefined) spot[key] = rider[key];
  const data = (await actor.getTokenDocument(spot, { parent: scene })).toObject();
  delete data._id;
  data.actorLink = false;
  const kept = record?.mount?.delta;
  if (kept && Object.keys(kept).length) data.delta = foundry.utils.deepClone(kept);
  else {
    const hp = await freshHit(actor);
    if (hp !== null) data.delta = { system: { hp: { value: hp, max: hp } } };
  }
  foundry.utils.setProperty(data, `flags.${MODULE_ID}.${MOUNT_FLAG}`, mountFlagFor(group.uuid, stackKey, record.key));
  return data;
}

/**
 * Stand the mount of a stack's row beside each rider just deployed, and pair each
 * to its rider. A rider whose record has the mount dead goes without. Everything
 * that can fail is caught: the riders are already on the scene, and one notice
 * for the whole deploy names the mount where any rider was left without it.
 *
 * @param {object} o
 * @param {Actor} o.group
 * @param {string} o.stackKey
 * @param {Scene} o.scene
 * @param {TokenDocument[]} o.riders the rider tokens the deploy made
 * @param {(group: Actor, tmpl: object) => Promise<{actor: Actor|null}>} o.resolveBase the stack-base maker, `resolveBaseActor`
 * @returns {Promise<void>}
 */
export async function standMounts({ group, stackKey, scene, riders, resolveBase }) {
  const stack = group.system.stackOf(stackKey);
  const mount = stack?.gen?.mount;
  const name = String(mount?.label ?? "").trim() || String(mount?.uuid ?? "").trim();
  if (!name) return;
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
  if (left) ui.notifications.warn(loc("warn.mountMissing", { name }));
}

/** Create the mounts and pair them; how many riders are left without one. */
async function placeMounts({ actor, scene, going, group, stackKey }) {
  const data = [];
  for (const { rider, record } of going) data.push(await mountTokenData({ actor, scene, rider, record, group, stackKey }));
  const made = await scene.createEmbeddedDocuments("Token", data, { [KEEP_HIT_POINTS_OPTION]: true });
  let left = going.length - made.length;
  for (const mounted of made) {
    const key = mounted.getFlag(MODULE_ID, MOUNT_FLAG)?.member;
    const rider = going.find((g) => g.record.key === key)?.rider;
    let paired = false;
    try {
      paired = !!rider?.actor && !!mounted.actor && (await attach(rider.actor, mounted.actor, "rider")).ok;
    } catch (err) {
      console.warn(`${MODULE_ID} | a mount could not be paired to its rider`, err);
    }
    if (paired) continue;
    left++;
    await scene.deleteEmbeddedDocuments("Token", [mounted.id]).catch(() => null);
  }
  return left;
}

/** Take the pairing off mounts left standing: they are no one's mount any more. */
export async function unpairMounts(tokens) {
  for (const token of tokens) {
    try {
      await token.unsetFlag(MODULE_ID, MOUNT_FLAG);
    } catch (err) {
      console.warn(`${MODULE_ID} | could not unpair a mount token`, err);
    }
  }
}
