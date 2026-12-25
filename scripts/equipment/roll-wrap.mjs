/* global libWrapper, CONFIG, Hooks */
/**
 * Combat-roll integration: the equipment feature's seat at the system's attack
 * throw, and its correction of the system's encumbrance sum.
 *
 * Always-on, loadout-level modifiers (fighting-style specialization, Combat
 * Reflexes, Swashbuckling) are already folded into the system's own
 * `system.*.mod` fields by the managed loadout Active Effect — no patch
 * needed. What is per weapon and per kind of attack is answered through the
 * lib's attack seam (`lib/patches/attack-throw.mjs`): the contributor below
 * puts `attack-mods.mjs`'s rows on the throw and the damage roll, offers the
 * grip as a damage mode, and names the throw a weapon table knows of. Once an
 * attack has resolved, the post-attack hook spends its ammunition.
 */
import { MODULE_ID } from "./constants.mjs";
import { encumbranceDelta6 } from "./containers.mjs";
import { settleShot } from "./on-hit.mjs";
import { settlePoison } from "./poison.mjs";
import { settleManeuver } from "./maneuver-save.mjs";
import { rowsSettled } from "./weapon-rows.mjs";
import { equipmentSets, refuseAttack } from "./rules.mjs";
import { attackThrowRows, damageRows, attackTypesFor, damageModesFor, damageFormulaFor, dealsExtraordinaryDamage, ATTACK_TYPE } from "./attack-mods.mjs";
import { askElection } from "./attack-election.mjs";
import { addAttackContributor, attackInFlight, POST_ATTACK_HOOK } from "../lib/patches/attack-throw.mjs";
import { engineShotOf } from "./engine-carrier.mjs";
import { throwsSet } from "../lib/throws.mjs";
import { ITEM_TYPE, ACTOR_TYPE } from "../lib/vocab.mjs";

/** What the attack waits for: the weapon rows, which every answer below classifies the weapon from, the equipment tables its modifiers read, and the size step a maneuver's save reads. */
async function ready() {
  await rowsSettled();
  await equipmentSets.gear.load();
  await throwsSet.load();
}

/**
 * The attack seam's contributor for this feature; each answer fails safe to the
 * list it was given. Its `ready` is `ready` above, its `refuses` stops a
 * maneuver whose tables did not load (a throw there would be left out of the
 * attack, which would roll without the maneuver's rows), and its `prepare` asks
 * which conditional effects the attack takes (`attack-election.mjs`).
 */
export const equipmentContributor = Object.freeze({
  ready,
  /** @param {{maneuver?: unknown}} ctx */
  refuses(ctx) {
    return Boolean(ctx.maneuver) && !equipmentSets.gear.inHand() && refuseAttack({ docIds: equipmentSets.gear.missing() });
  },
  /** @type {(ctx: {actor: Actor.Implementation, weapon: Item.Implementation | null, maneuver: string | null, elected: Set<string>}, attackType: string, modifiers: object[]) => object[]} */
  attack(ctx, attackType, modifiers) {
    // An engine's crew need no proficiency with it: what an untrained one costs is the engine's own row.
    if (engineShotOf(ctx.weapon)) return modifiers;
    return [...modifiers, ...attackThrowRows(ctx.actor, ctx.weapon, attackType, { maneuver: ctx.maneuver, elected: ctx.elected })];
  },
  damage(ctx, attackType, modifiers) {
    return damageRows(ctx.actor, ctx.weapon, attackType, modifiers, { maneuver: ctx.maneuver, elected: ctx.elected });
  },
  attackTypes(item, types) {
    return attackTypesFor(item, types);
  },
  damageModes(item, attackType, modes) {
    const ctx = attackInFlight(item?.parent);
    return damageModesFor(item?.parent ?? null, item, attackType, modes, ctx?.damageMode ?? null);
  },
  damageFormula(item, mode, formula) {
    return damageFormulaFor(item, mode, formula);
  },
  extraordinary(ctx, attackType, current) {
    return dealsExtraordinaryDamage(ctx.weapon, { actor: ctx.actor, attackType, own: current, elected: ctx.elected });
  },
  prepare: askElection,
});

/**
 * Spend ammunition, or mark a thrown weapon thrown, once an attack has
 * RESOLVED, and post the on-hit card where the shot's ammunition asks one
 * (`settleShot`) and the save card of a maneuver that hit and calls a save
 * (`settleManeuver`). One attack is one shot: the system rolls one throw per
 * call. A cancelled dialog fires no post-attack hook, so it spends nothing.
 * Each is fire-and-forget: a failed decrement or post never fails the attack.
 */
function onAttackResolved(actor, ctx, outcome) {
  try {
    const item = ctx?.weapon?.id ? actor.items?.get?.(ctx.weapon.id) : null;
    if (item?.type !== ITEM_TYPE.weapon) return;
    const kind = outcome?.result?.attackType ?? ctx.type;
    const type = kind === ATTACK_TYPE.melee ? "melee" : "missile";
    // First: a spent shot can empty the poisoned stack.
    const attack = { actor, item, ctx, outcome };
    settlePoison(attack);
    settleShot({ ...attack, type });
    if (equipmentSets.gear.inHand()) settleManeuver(attack);
  } catch (error) {
    console.error(`${MODULE_ID} | ammunition consumption skipped`, error);
  }
}

/**
 * WRAPPER around AcksActor#computeEncumbrance, which the formation feature
 * reads (`system.encumbrance`, `movementacks`) for party speed. Core's own sum
 * runs untouched and the total is adjusted afterwards by `encumbranceDelta6`
 * (harness, bowquiver, bundles, the part-stone of a purse core rounds
 * away, and the load the character's effects add); where none applies the delta is 0 and this is a pass-through.
 *
 * Core calls _calculateMovement() at the END of computeEncumbrance, so an
 * adjustment must recompute movement.
 */
function onComputeEncumbrance(wrapped, ...args) {
  const result = wrapped(...args);
  try {
    if (this.type !== ACTOR_TYPE.character) return result;
    const delta6 = encumbranceDelta6(this);
    if (!delta6) return result; // common case: nothing RAW-specific applies
    const enc = this.system.encumbrance;
    const value6 = Math.max(0, Number(enc.value6 ?? 0) + delta6);
    const stones = value6 / 6;
    const max = Number(enc.max ?? 0) || 1;
    this.system.encumbrance = {
      ...enc,
      value6,
      value: Math.round(stones),
      pct: Math.clamp ? Math.clamp((stones / max) * 100, 0, 100) : Math.min(100, Math.max(0, (stones / max) * 100)),
      encumbered: stones > max,
    };
    // Core computed movement from the pre-correction weight — redo it.
    if (this.system.config?.movementAuto) this._calculateMovement();
  } catch (error) {
    console.error(`${MODULE_ID} | encumbrance wrap failed; core's value stands`, error);
  }
  return result;
}

/**
 * Register the encumbrance wrapper. What a character carries is weighed the
 * same whether or not rolls are automated, so this is registered apart from
 * the attack contributor and answers to no setting. A system whose actor class
 * has no `computeEncumbrance` (the load is computed in the actor data model)
 * leaves nothing to wrap: the registration is skipped with one debug line.
 * @returns {boolean} Whether the wrapper was registered.
 */
export function registerEncumbranceWrap() {
  if (typeof CONFIG.Actor.documentClass?.prototype?.computeEncumbrance !== "function") {
    console.debug(`${MODULE_ID} | encumbrance wrapper skipped: the actor class has no computeEncumbrance.`);
    return false;
  }
  libWrapper.register(MODULE_ID, "CONFIG.Actor.documentClass.prototype.computeEncumbrance", onComputeEncumbrance, "WRAPPER");
  console.debug(`${MODULE_ID} | encumbrance wrapper registered.`);
  return true;
}

/**
 * Take the feature's seat at the attack throw: the half the roll-automation
 * setting gates. Nothing is registered with libWrapper here; the lib's seam
 * holds the one wrapper per method and asks every contributor in turn.
 */
export function registerRollWrap() {
  addAttackContributor(equipmentContributor);
  Hooks.on(POST_ATTACK_HOOK, onAttackResolved);
  console.debug(`${MODULE_ID} | attack contributor registered.`);
}
