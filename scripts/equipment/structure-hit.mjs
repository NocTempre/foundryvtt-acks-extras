// @ts-check
/**
 * An attack on a vehicle: its Armor Class as a row on the throw, since the
 * system reads none off a vehicle, and the share of the damage its structure
 * takes (RR p. 149), stamped on the card its Apply reads. A creature's share
 * follows its size; a piece of artillery's is its own.
 */
import { LANG } from "./constants.mjs";
import { engineShotOf } from "./engine-carrier.mjs";
import { sizeKeyOf } from "../lib/actor-read.mjs";
import { addAttackContributor } from "../lib/patches/attack-throw.mjs";
import { ensure } from "../lib/tables.mjs";
import { makeLoc, numOrNull } from "../lib/util.mjs";
import { VEHICLE_TYPE } from "../vehicles/constants.mjs";
import { engineFigures, isEngine, ratingsReady } from "../vehicles/engine.mjs";
import { VOYAGES_DOC } from "../vehicles/vehicle-speed.mjs";
import { damageToVessel } from "../vehicles/vessel-damage.mjs";

/** @typedef {{label: string, value: number | string}} Row */

/** @typedef {{actor: Actor.Implementation, item: Item.Implementation | null, targetActor: Actor.Implementation | null}} AttackCtx */

const STRUCTURE_PREFIX = `${LANG}.structure`;
const loc = makeLoc(STRUCTURE_PREFIX);

/** What a creature of a size does to structure, by a key of `SHARE_SOURCES`; one smaller than these does nothing. */
/** @type {ReadonlyMap<unknown, string>} */
const SOURCE_BY_SIZE = new Map([["huge", "heavyArtillery"], ["gigantic", "siege"], ["colossal", "siege"]]);

/**
 * A vehicle's Armor Class, 0 for a blank one and for anything else.
 * @param {{type?: unknown, system: unknown} | null | undefined} actor
 * @returns {number}
 */
export function vehicleArmor(actor) {
  if (actor?.type !== VEHICLE_TYPE) return 0;
  const { ac } = /** @type {{ac?: number | null}} */ (actor.system);
  return (isEngine(actor) ? engineFigures(actor).ac : ac) ?? 0;
}

/**
 * The share of its damage an attack deals to a wooden structure, null where the import gave none.
 * @param {AttackCtx} ctx
 * @returns {number | null}
 */
function shareOf({ actor, item }) {
  const shot = engineShotOf(item);
  if (shot) return shot.load === "pitch" ? 1 : shot.figures.wood;
  /** @type {unknown} */
  const size = sizeKeyOf(actor);
  return numOrNull(damageToVessel(1, SOURCE_BY_SIZE.get(size) ?? "personal").share);
}

const contributor = Object.freeze({
  ready: () => Promise.all([ratingsReady(), ensure(VOYAGES_DOC, ["damageShares"])]),
  attack(/** @type {AttackCtx} */ ctx, /** @type {string | null} */ _type, /** @type {Row[]} */ rows) {
    const armor = vehicleArmor(ctx.targetActor);
    return armor ? [...rows, { label: loc("armor"), value: -armor }] : rows;
  },
  hitMarks: (/** @type {AttackCtx} */ ctx, /** @type {string} */ _type, /** @type {[string, unknown][]} */ marks) =>
    /** @type {[string, unknown][]} */ (/** @type {string | undefined} */ (ctx.targetActor?.type) === VEHICLE_TYPE ? [...marks, ["structure", shareOf(ctx)]] : marks),
});

/** Take the seat of attacks on vehicles at the attack throw. */
export const installStructureHit = () => {
  addAttackContributor(contributor, "automateStructureHits");
};
