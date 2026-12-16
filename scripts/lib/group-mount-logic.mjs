// @ts-check
/**
 * The Foundry-free half of a stack's mounts:the flag a mount's token wears to
 * name the rider it belongs to, where it stands beside that rider, what a recall
 * does with it, and the stale rider link a stored delta must not keep. A
 * mount is never a roster record and never carries the group flags, so no
 * reader of a group's deployed bodies (`deployedBodies`, `deployedTree`) sees it.
 */
import { MODULE_ID } from "./constants.mjs";

/** The token flag a mount's token wears: `{group, stack, member}`, the rider's roster record. */
export const MOUNT_FLAG = "mountOf";

/** The actor flag a world copy of a library mount carries: the uuid of the creature it was made from. */
export const MOUNT_COPY_FLAG = "mountCopyOf";

/** @typedef {{group?: string, stack?: string, member?: string}} MountFlagValue */

/**
 * The key a rider's record goes by when its mount is looked for.
 * @param {string} groupUuid
 * @param {string} stackKey
 * @param {string} memberKey
 * @returns {string}
 */
export const riderKey = (groupUuid, stackKey, memberKey) => `${groupUuid}|${stackKey}|${memberKey}`;

/**
 * The value of `MOUNT_FLAG` for a rider's record.
 * @param {string} groupUuid
 * @param {string} stackKey
 * @param {string} memberKey
 * @returns {{group: string, stack: string, member: string}}
 */
export const mountFlagFor = (groupUuid, stackKey, memberKey) => ({ group: groupUuid, stack: stackKey, member: memberKey });

/**
 * The `riderKey` a mount's token names, or "" where it names none.
 * @param {unknown} flag a stored `MOUNT_FLAG` value, whatever it holds
 * @returns {string}
 */
export function riderKeyOfMount(flag) {
  if (!flag || typeof flag !== "object") return "";
  const { group, stack, member } = /** @type {MountFlagValue} */ (flag);
  return group && stack && member ? riderKey(group, stack, member) : "";
}

/**
 * Where a rider's mount stands: the rider's own placement shifted one grid space
 * to its right, the space counted from the rider's own width.
 *
 * @param {{x: number, y: number, width?: number}} rider the rider's token (`width` in grid spaces)
 * @param {number} gridSize the scene's grid size in pixels
 * @returns {{x: number, y: number}}
 */
export function mountStandAt(rider, gridSize) {
  const width = typeof rider.width === "number" && Number.isFinite(rider.width) && rider.width > 0 ? rider.width : 1;
  const grid = Number.isFinite(gridSize) && gridSize > 0 ? gridSize : 0;
  return { x: rider.x + width * grid, y: rider.y };
}

/**
 * Whether a rider's record sends its mount out: a mount recorded dead is not placed again.
 * @param {{mount?: {dead?: boolean} | null} | null | undefined} member a roster record
 * @returns {boolean}
 */
export const mountGoes = (member) => !member?.mount?.dead;

/**
 * What a recall does with a rider's mount token.
 *  - A rider that fell leaves its mount standing where it is, no longer paired,
 *    and stores nothing.
 *  - A mount that fell is left standing too, recorded dead on the rider's record.
 *  - Any other mount is stored with its rider and taken off the board with it.
 *
 * @param {{riderFell: boolean, mountFell: boolean, delta: DeltaSource}} state `delta` is the mount's cleaned delta
 * @returns {{store: {delta: DeltaSource, dead: boolean}|null, remove: boolean, unpair: boolean}}
 */
export function mountOutcome({ riderFell, mountFell, delta }) {
  if (riderFell) return { store: null, remove: false, unpair: true };
  if (mountFell) return { store: { delta, dead: true }, remove: false, unpair: true };
  return { store: { delta, dead: false }, remove: true, unpair: false };
}

/**
 * A delta without the rider link that names a scene token's actor. The link is
 * written to the rider's token while its mount stands beside it; the token is
 * gone when the delta is stored, so the link would name nothing. A link to a
 * world actor is a hand-made attachment and stays. Returns a copy.
 *
 * @param {DeltaSource | null | undefined} delta an ActorDelta source
 * @param {string} flagKey the attachment flag's key under the module's flags
 * @returns {DeltaSource}
 */
export function dropTokenLink(delta, flagKey) {
  const copy = structuredClone(delta ?? {});
  const own = copy.flags?.[MODULE_ID];
  if (!own || typeof own !== "object") return copy;
  const links = /** @type {Record<string, {uuid?: unknown} | undefined>} */ (own);
  const uuid = links[flagKey]?.uuid;
  if (typeof uuid !== "string" || !uuid.includes(".Token.")) return copy;
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- plain stored data; the caller names the key
  delete links[flagKey];
  const flags = copy.flags ?? {};
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- plain stored data under the module's own scope
  if (!Object.keys(links).length) delete flags[MODULE_ID];
  if (!Object.keys(flags).length) delete copy.flags;
  return copy;
}

/** @typedef {{flags?: Record<string, unknown>}} DeltaSource */
