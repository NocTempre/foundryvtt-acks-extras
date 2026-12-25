// @ts-check
/* global fromUuidSync */
/**
 * What a hit does to a vehicle's structure: the structural hit points a figure
 * takes, written through the one lib registration (`registerStructureDamage`)
 * that vehicles fills. A burst handed on and a weapon's Apply both land here,
 * and an Apply's Undo puts the figure back.
 *
 * A burst that reaches a hull deals its whole figure to structure, the rule's
 * "everything" class (`siege` in `SHARE_SOURCES`, no imported share to read); an
 * Apply hands on a figure it has taken its share of already.
 * The write goes through `actor.update` on `system.shp.value`, so the
 * `updateActor` reaction in `module.mjs` (the sinking clock) fires as it does
 * for a hand edit. Who may write one is decided by the lib before this
 * runs: Foundry's ownership of the vehicle, nothing of this feature's own.
 */
import { engineFigures, isEngine } from "./engine.mjs";
import { VEHICLE_TYPE } from "./constants.mjs";
import { damageToVessel, hullValue } from "./vessel-damage.mjs";

/** @typedef {{type?: unknown, system: unknown, update: (changes: object) => Promise<unknown>}} Vehicle */

/**
 * What a vehicle has left; an engine whose box is blank stands at its type's imported figure.
 * @param {Vehicle} actor
 * @returns {number | null}
 */
const structureLeft = (actor) => /** @type {number | null} */ (hullValue(/** @type {never} */ (actor.system))) ?? (isEngine(actor) ? engineFigures(actor).shp : null);

/**
 * Lowers a vehicle's `system.shp.value` by `total`, never below zero, or sets it to `value` where one is given.
 *
 * @param {{vehicleUuid: string, total?: number, value?: number | null}} p a token's uuid or an actor's
 * @param {{resolve?: (uuid: string) => unknown}} [o] `resolve` maps a uuid to a document
 *   (`fromUuidSync` by default)
 * @returns {Promise<{ok: true, amount: number, before: number, value: number}|{ok: false, reason: string}>}
 *   `amount` is the structural damage dealt and `value` the hull left; a
 *   refusal's `reason` is `gone` (no document), `notVehicle`, or `noHull` (a
 *   blank current value is unknown, not a hull to lower)
 */
export async function writeStructureDamage({ vehicleUuid, total = 0, value: set = null }, { resolve = (uuid) => fromUuidSync(uuid) } = {}) {
  const doc = /** @type {(Partial<Vehicle> & {actor?: Vehicle | null}) | null} */ (vehicleUuid ? resolve(vehicleUuid) : null);
  const actor = /** @type {Vehicle | null} */ (doc?.actor ?? doc);
  if (!actor) return { ok: false, reason: "gone" };
  if (actor.type !== VEHICLE_TYPE) return { ok: false, reason: "notVehicle" };
  const before = structureLeft(actor);
  if (before === null) return { ok: false, reason: "noHull" };
  const amount = Number(damageToVessel(total, "siege").dealt);
  const value = set ?? Math.max(0, before - amount);
  await actor.update({ "system.shp.value": value });
  return { ok: true, amount, before, value };
}
