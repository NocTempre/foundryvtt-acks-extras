// @ts-check
/* global CONFIG */
/**
 * Core patch: an Active Effect a wearable item transfers applies only while
 * the item is worn.
 *
 * Foundry's `Actor#allApplicableEffects` yields every `transfer` effect of
 * every owned item, and `ActiveEffect#isSuppressed` answers only for an expired
 * duration, so an effect on a ring in a pack applies as if the ring were on.
 * The wrapper on that getter adds one more reason to be suppressed, read from
 * the item's own source data (`gear.wornAt`, `system.equipped`) so it holds
 * inside the actor's first preparation. Every reader that asks `active` or
 * `appliedEffects` follows it, and an item's update re-prepares its actor, so a
 * wear change takes effect with no write of its own.
 *
 * `suppressedByWear` is the rule and is exported for the readers that need the
 * wear reason apart from the others (an expired effect is suppressed too).
 * `wearIsAsked` is the question under it, apart from the worn state and the
 * mark, for the surfaces that offer the mark.
 * Exempt, because wear is the wrong question for them:
 * - an effect carrying `flags.acks-extras.whileCarried`;
 * - an effect that writes a magic light, which `light.mjs` states as shining or
 *   stowed itself and which `magicLights` drops once suppressed;
 * - a natural weapon, or an alternate mode of one (`attackMode`), which a
 *   monster holds unequipped by design;
 * - an item that is not a wearable;
 * - an item held by an actor kind that wears no gear: only the character, the
 *   monster and the animal have a loadout or a follower card, so a place's, a
 *   party's, a group's, a template's, a faction's, a domain's or a vehicle's items
 *   keep their effects. The item sheet's wear toggle does not test its holder,
 *   so a mark can be written on such an item; there is no wearer to gate by. An unlinked token's actor is its base's kind, and its items'
 *   source is the same.
 *
 * An effect carrying a light AND other changes is exempt whole. This file is
 * the one owner of the wrapped getter.
 */
import { ANIMAL_TYPE, FLAG_WHILE_CARRIED, MODULE_ID } from "../constants.mjs";
import { canWear, isWorn } from "../item-model.mjs";
import { writesMagicLight } from "../light.mjs";
import { ACTOR_TYPE } from "../vocab.mjs";
import { isRecord } from "../sheet-rows.mjs";

/** @typedef {ActiveEffect.Implementation | null | undefined} Effect an effect, or the nothing a reader may be handed */

/** The wrapped getter's path, as libWrapper takes it. */
const TARGET = "CONFIG.ActiveEffect.documentClass.prototype.isSuppressed";

/**
 * The actor kinds a piece of gear is worn on.
 * @type {Set<string>}
 */
const WEARERS = new Set([ACTOR_TYPE.character, ACTOR_TYPE.monster, ANIMAL_TYPE]);

/**
 * Whether the effect carries the mark that exempts it from the wear rule.
 * @param {{flags?: unknown} | null | undefined} effect
 * @returns {boolean}
 */
export function isMarkedCarried(effect) {
  const flags = effect?.flags;
  const own = isRecord(flags) ? flags[MODULE_ID] : undefined;
  return isRecord(own) && Boolean(own[FLAG_WHILE_CARRIED]);
}

/**
 * Put the mark on an effect, or take it off (the flag is unset, never stored false).
 * @param {ActiveEffect.Implementation} effect
 * @param {boolean} on
 * @returns {Promise<unknown>}
 */
export function setMarkedCarried(effect, on) {
  return on ? effect.setFlag(MODULE_ID, FLAG_WHILE_CARRIED, true) : effect.unsetFlag(MODULE_ID, FLAG_WHILE_CARRIED);
}

/**
 * Whether the wear rule asks about this effect at all, whatever the item's
 * worn state and whatever mark the effect carries: it transfers from a wearable
 * item, no exemption other than the mark applies (file header), and the holder
 * is of a wearing kind. With `holderless`, an item no actor holds (a world
 * item) is asked as well, since it is asked the moment an actor of a wearing
 * kind takes it; a place's or a party's item never is.
 * @param {Effect} effect
 * @param {{holderless?: boolean}} [options]
 * @returns {boolean}
 */
export function wearIsAsked(effect, { holderless = false } = {}) {
  if (!effect?.transfer) return false;
  const item = effect.parent;
  if (item?.documentName !== "Item") return false;
  const holder = item.parent;
  if (!(holder ? WEARERS.has(holder.type) : holderless)) return false;
  const own = item.flags[MODULE_ID];
  if (own?.["naturalWeapon"] || Number(own?.["attackMode"]) > 0) return false;
  if (writesMagicLight(effect)) return false;
  return canWear(item);
}

/**
 * Whether the wear rule holds this effect back: the rule asks about it
 * (`wearIsAsked`), it carries no mark, and the item is not worn. The cheap
 * tests run first, since the getter is read for every effect on every
 * preparation.
 * @param {Effect} effect
 * @returns {boolean}
 */
export function suppressedByWear(effect) {
  if (!effect?.transfer) return false;
  const item = effect.parent;
  if (item?.documentName !== "Item") return false;
  const holderType = item.parent?.type;
  if (holderType === undefined || !WEARERS.has(holderType)) return false;
  if (isMarkedCarried(effect)) return false;
  if (isWorn(item)) return false;
  return wearIsAsked(effect);
}

/**
 * WRAPPER form: Foundry's answer stands when it is true, else the wear rule decides.
 * @this {ActiveEffect.Implementation}
 * @param {(...args: unknown[]) => boolean} wrapped
 * @param {...unknown} args
 * @returns {boolean}
 */
function onIsSuppressed(wrapped, ...args) {
  const suppressed = wrapped(...args);
  if (suppressed) return suppressed;
  try {
    return suppressedByWear(this);
  } catch (error) {
    console.error(`${MODULE_ID} | could not tell whether an item's effect is worn; Foundry's answer stands`, error);
    return suppressed;
  }
}

/**
 * The accessor descriptor for `name` along `proto`'s chain, with the object that owns it.
 * @param {object} proto
 * @param {string} name
 * @returns {{owner: object, descriptor: PropertyDescriptor} | null}
 */
function accessorOf(proto, name) {
  /** @type {object | null} */
  let owner = proto;
  while (owner) {
    const descriptor = Object.getOwnPropertyDescriptor(owner, name);
    if (descriptor) return { owner, descriptor };
    owner = Reflect.getPrototypeOf(owner);
  }
  return null;
}

/**
 * Core's config, read for the ActiveEffect document class, which is absent before the system sets it.
 * @returns {{ActiveEffect?: {documentClass?: {prototype?: object}}} | undefined}
 */
function effectConfig() {
  return CONFIG;
}

let installed = false;

/**
 * Install at `init`, before the first actor prepares. Unconditional and
 * settingless. A missing getter leaves effects applying as Foundry has them,
 * with a warning.
 */
export function installWornEffectsPatch() {
  if (installed) return;
  const proto = effectConfig()?.ActiveEffect?.documentClass?.prototype;
  const found = proto ? accessorOf(proto, "isSuppressed") : null;
  /** @type {(() => boolean) | undefined} */
  const getter = found?.descriptor.get;
  if (!found || typeof getter !== "function") {
    console.warn(`${MODULE_ID} | no ActiveEffect#isSuppressed getter to wrap; a worn item's effects apply whether or not it is worn.`);
    return;
  }
  installed = true;
  if (globalThis.libWrapper?.register) {
    globalThis.libWrapper.register(MODULE_ID, TARGET, onIsSuppressed, "WRAPPER");
    return;
  }
  Object.defineProperty(found.owner, "isSuppressed", {
    ...found.descriptor,
    /** @this {ActiveEffect.Implementation} */
    get() {
      return onIsSuppressed.call(this, () => getter.call(this));
    },
  });
}
