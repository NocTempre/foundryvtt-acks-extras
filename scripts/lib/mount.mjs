// @ts-check
/* global game, Hooks, fromUuidSync */
/**
 * Mount binding — who is riding what.
 *
 * A facade over lib/attachment.mjs: mounting is the `rider` role of the one
 * attachment relationship, stored once on the rider's flag. The API and hooks
 * here keep their mounted-combat names; only the storage moved.
 *
 * A mount need not be an `acks-extras.animal` — a character can ride a
 * monster.
 */
import { handOver } from "./storage.mjs";
import { resolveActorSync } from "./storage-read.mjs";
import { ANIMAL_TYPE } from "./constants.mjs";
import { isMonsterChassis } from "./actor-read.mjs";
import { abilityRank } from "./capabilities.mjs";
import { ACTOR_TYPE } from "./vocab.mjs";
import { isGoods, isCurrency } from "./item-model.mjs";
import { attachmentOf, attachedTo, attach, carrierOf, detach } from "./attachment.mjs";
import { notifyGuidance } from "./notify.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {import("./attachment.mjs").MaybeActor} MaybeActor an actor read for its binding */
/** @typedef {import("./attachment.mjs").FlagActor & {name: string, isOwner: boolean, system: unknown}} MountActor an actor that rides or is ridden: a binding to write, and the name, owner and data the warnings and the refusal read */

/**
 * Custom hooks other modules key off. Namespaced per the family convention.
 * `CHANGING` is asked with `(rider, mount, "mount" | "dismount")` before a rider
 * is seated or let down by hand; a listener that answers false stops it.
 */
export const MOUNT_HOOKS = Object.freeze({
  MOUNTED: "acksLibMounted",
  DISMOUNTED: "acksLibDismounted",
  CHANGING: "acksLibSeatChanging",
});

/**
 * An actor's uuid, or null.
 * @param {MaybeActor} actor
 * @returns {string | null}
 */
const uuidOf = (actor) => actor?.uuid ?? null;

/**
 * The actor this one is riding, or null.
 *
 * Resolves synchronously from the world collection: `fromUuid` is async and
 * this is called from render and roll paths that cannot await.
 * @param {MaybeActor} actor
 * @returns {Actor.Implementation | null}
 */
export function mountOf(actor) {
  const at = attachmentOf(actor);
  return at?.role === "rider" ? resolveActorSync(at.uuid) : null;
}

/**
 * The actor riding this one, or null.
 * @param {MaybeActor} actor
 * @returns {Actor.Implementation | null}
 */
export function riderOf(actor) {
  return attachedTo(actor, "rider")[0] ?? null;
}

/**
 * The creature this one sits on, as its rider or as a passenger, or null. A vehicle is no mount.
 * @param {MaybeActor} actor
 * @returns {Actor.Implementation | null}
 */
export function seatOf(actor) {
  const mount = mountOf(actor);
  if (mount || attachmentOf(actor)?.role !== "passenger") return mount;
  const carrier = carrierOf(actor);
  return carrier && (carrier.type === ACTOR_TYPE.character || isMonsterChassis(carrier)) ? carrier : null;
}

/**
 * Everyone sitting on this creature: its rider, then its passengers.
 * @param {MaybeActor} mount
 * @returns {Actor.Implementation[]}
 */
export const seatedOn = (mount) => [...attachedTo(mount, "rider"), ...attachedTo(mount, "passenger")].filter((actor) => seatOf(actor) !== null);

/**
 * Riding and Mounted Combat, read from a rider's real abilities.
 * @param {MaybeActor} rider
 * @returns {{riding: boolean, mountedCombat: boolean, either: boolean, both: boolean}}
 */
export function riderWaivers(rider) {
  const holder = /** @type {Parameters<typeof abilityRank>[0]} */ (rider);
  const riding = abilityRank(holder, "Riding", "kw:riding") > 0;
  const mountedCombat = abilityRank(holder, "Mounted Combat", "kw:mountedcombat") > 0;
  return { riding, mountedCombat, either: riding || mountedCombat, both: riding && mountedCombat };
}

/**
 * Is this actor on a mount?
 * @param {MaybeActor} actor
 * @returns {boolean}
 */
export const isMounted = (actor) => Boolean(mountOf(actor));

/**
 * Whether an actor's own data says it is not to be ridden (advisory only).
 * @param {{system: unknown}} actor
 * @returns {boolean}
 */
function refusesRider(actor) {
  /** @type {unknown} */
  const system = actor.system;
  const animal = isRecord(system) ? system["animal"] : undefined;
  return isRecord(animal) && animal["mountable"] === false;
}

/**
 * Put `rider` on `mount`.
 *
 * Any binding either actor already had is undone first — a rider has one
 * mount and a mount carries one rider, so mounting without clearing would
 * leave two riders believing they hold the same horse.
 *
 * @param {MountActor | null | undefined} rider
 * @param {MountActor | null | undefined} mount
 * @returns {Promise<boolean>} whether the binding was made
 */
export async function mountActor(rider, mount) {
  if (!rider || !mount) return false;
  if (rider === mount || uuidOf(rider) === uuidOf(mount)) {
    warn("selfMount");
    return false;
  }
  if (!rider.isOwner || !mount.isOwner) {
    warn("notOwner");
    return false;
  }
  // mountable === false only warns; it is advisory, not a block.
  if (refusesRider(mount)) warn("notMountable", { name: mount.name });

  await dismount(rider);
  await unseat(mount);

  const res = await attach(rider, mount, "rider");
  if (!res.ok) {
    warn(res.reason === "circular" ? "circular" : "selfMount");
    return false;
  }
  Hooks.callAll(MOUNT_HOOKS.MOUNTED, rider, mount);
  return true;
}

/**
 * `mountActor` as a sheet gesture makes it: the binding is said aloud, naming
 * both ends, because the drop that made it leaves nothing else on screen.
 * @param {MountActor} rider
 * @param {MountActor} mount
 * @returns {Promise<boolean>} whether the binding was made
 */
export async function ride(rider, mount) {
  if (!seatMayChange(rider, mount, "mount")) return false;
  const bound = await mountActor(rider, mount);
  if (bound) notifyGuidance("info", game.i18n.format("ACKS-LIB.mount.mounted", { rider: rider.name, mount: mount.name }));
  return bound;
}

/**
 * Whether the listeners let a hand change a seat.
 * @param {MaybeActor} rider
 * @param {MaybeActor} mount
 * @param {"mount" | "dismount"} act
 * @returns {boolean}
 */
const seatMayChange = (rider, mount, act) => /** @type {{call: (name: string, ...args: unknown[]) => boolean}} */ (Hooks).call(MOUNT_HOOKS.CHANGING, rider, mount, act);

/**
 * `dismount` as a sheet gesture makes it: the listeners are asked first.
 * @param {import("./attachment.mjs").FlagActor | null | undefined} rider
 * @returns {Promise<boolean>} whether anything changed
 */
export const getDown = async (rider) => seatMayChange(rider, mountOf(rider), "dismount") && dismount(rider);

/**
 * Is `a` riding `b`?
 * @param {MaybeActor} a
 * @param {MaybeActor} b
 * @returns {boolean}
 */
const rides = (a, b) => b !== null && b !== undefined && mountOf(a)?.uuid === b.uuid;

/**
 * The type and uuid a sheet drop carries, each blank where the drop does not state it.
 * @param {unknown} data
 * @returns {{type: unknown, uuid: string | null}}
 */
function dropOf(data) {
  const type = isRecord(data) ? data["type"] : undefined;
  const uuid = isRecord(data) ? data["uuid"] : undefined;
  return { type, uuid: typeof uuid === "string" ? uuid : null };
}

/**
 * The two drops a mount answers ahead of the sheet they land on, whichever
 * sheet the world draws the actor with. Registered by module.mjs.
 *
 * An animal dropped on a character seats the character on it; the sheet's own
 * handler, which hires what is dropped on it, never sees a mount.
 *
 * Goods dragged between a rider and the mount they ride are handed over, not
 * copied. Core's cross-actor item drop creates a copy and leaves the original
 * where it was, which between these two weighs the same kit on both: the
 * rider's own load, and again on the mount, which already bears the rider's.
 * Coin is left to the sheet it lands on, which moves it by its own rule
 * (`landCoin`).
 */
export function registerMountDrop() {
  Hooks.on("dropActorSheetData", onDropActorSheetData);
}

/**
 * The `dropActorSheetData` handler `registerMountDrop` installs.
 * @param {(MountActor & {type: string}) | null | undefined} target
 * @param {unknown} _sheet
 * @param {unknown} data
 * @returns {false | undefined} false where the mount took the drop
 */
function onDropActorSheetData(target, _sheet, data) {
  const drop = dropOf(data);
  if (drop.type === "Actor") {
    if (target?.type !== ACTOR_TYPE.character) return undefined;
    const dropped = resolveActorSync(drop.uuid);
    /** @type {string | undefined} */
    const droppedType = dropped?.type;
    if (!dropped || droppedType !== ANIMAL_TYPE) return undefined;
    void ride(target, dropped);
    return false;
  }
  if (drop.type !== "Item" || !drop.uuid) return undefined;
  /** @type {unknown} */
  const item = fromUuidSync(drop.uuid);
  const source = isRecord(item) ? item["parent"] : undefined;
  if (!isRecord(item) || !isActorDoc(source) || !isGoods(item) || isCurrency(item)) return undefined;
  if (!rides(source, target) && !rides(target, source)) return undefined;
  void handOver(source, target, [{ id: item["id"] }]);
  return false;
}

/**
 * Whether a value is an Actor document, by its `documentName`.
 * @param {unknown} value
 * @returns {value is NonNullable<MaybeActor>}
 */
function isActorDoc(value) {
  return isRecord(value) && value["documentName"] === "Actor";
}

/**
 * Take `rider` off whatever it is riding.
 * @param {import("./attachment.mjs").FlagActor | null | undefined} rider
 * @returns {Promise<boolean>} whether anything changed
 */
export async function dismount(rider) {
  const at = attachmentOf(rider);
  if (!rider || at?.role !== "rider") return false;
  const mount = resolveActorSync(at.uuid);
  await detach(rider);
  Hooks.callAll(MOUNT_HOOKS.DISMOUNTED, rider, mount ?? null);
  return true;
}

/**
 * Take whoever is riding `mount` off it. The mirror of dismount().
 * @param {MaybeActor} mount
 * @returns {Promise<boolean>}
 */
export async function unseat(mount) {
  const rider = attachedTo(mount, "rider")[0] ?? null;
  return rider ? dismount(rider) : false;
}

/**
 * The game's localizer, which a bare runtime may hold without `has`.
 * @returns {{has?: (key: string) => boolean, format: (key: string, data?: Record<string, string>) => string} | undefined}
 */
function localizer() {
  return game.i18n;
}

/**
 * Localised warning; falls back to the key when unlocalised.
 * @param {string} key
 * @param {Record<string, string>} [data]
 */
function warn(key, data = {}) {
  const full = `ACKS-LIB.mount.${key}`;
  const i18n = localizer();
  const msg = i18n?.has?.(full) ? i18n.format(full, data) : full;
  notifyGuidance("warn", msg);
}
