// @ts-check
/**
 * The flags an item keeps under this module.
 */
import { FLAG_DRINK, FLAG_DISGUISE } from "./constants.mjs";

/** Per-item override / annotation flags (on weapon & armor items). */
export const ITEM_FLAGS = Object.freeze({
  // WHICH RAW weapon-table row this document is, declared rather than read off
  // the name. Written by the annotate pass and by the Repair window; outranks
  // every other source in `weaponIdentity`.
  PROFILE_KEY: "profileKey",
  // Which grips the weapon OFFERS: "1h" | "versatile" | "2h". A capability of
  // the weapon, and the declared form of what size otherwise implies (RR
  // p. 127). Distinct from GRIP below, which is the grip a player has CHOSEN
  // this round out of the ones offered here.
  GRIPS: "grips",
  // Which proficiency CLASS the weapon belongs to (a config.WEAPON_CATEGORY
  // value), declared ahead of the table row's own. The class is what a
  // training grant is matched against, so it is the declaration that makes a
  // weapon no row identifies count as trained.
  CATEGORY: "category",
  STYLE: "style", // required fighting style key
  THROWN_STATE: "thrownAway", // runtime STATE: this weapon is away, thrown (true) or dropped ("dropped"), and awaits pick-up (weight removed)
  SHIELD_VARIANT: "shieldVariant", // JJ overlay: a form key of the imported `shieldVariants` table
  STRAP: "strap", // JJ overlay: "hand" | "back" | "front"
  HELMET: "helmet", // "light" | "heavy"
  MATERIAL: "material", // primary material, for the item-loss materials table
  HOOKED: "hooked", // true = a hooked weapon: its disarm takes the `hookedWeapon` table's parts (also the `hooked` tag in core's customTags)
  DESTROYED: "destroyed", // the item is wrecked — struck through, tagged, still carried
  BROKEN_SHAFT: "brokenShaft", // true = a long weapon whose shaft broke: it strikes as what is left of it until mended (long-weapon.mjs)
  // The archer's declaration: fire THIS stack next, ahead of the plain-first
  // rule. Its own flag because `system.equipped` cannot carry it — an
  // ammunition stack is an `item`, and only weapon/armor have that field.
  // Cleared when the stack runs out, so a spent declaration cannot silently
  // govern the next quiver.
  NOCKED: "nocked",
  // A stack of ammunition whose hit asks a save and then deals delayed damage:
  // `{saveKind, saveMod, formula, delayTurns, source, cite}`, each figure a
  // reference to a gear row's figure read at the hit (`ammo.mjs` `onHitOf`).
  ON_HIT: "onHit",
  // A consumable a bearer drinks from: `{healDice, saveKind, condition,
  // successHealDice, swigDice, ownKind}`, each figure a reference to a gear
  // row's figure read at the swig (`lib/swig-logic.mjs` `readDrink`).
  DRINK: FLAG_DRINK,
  POISON: "poison", // a dose, a coat or a venom: `{saveMod, injury, ingestion, effects, forage, source, cite, appliedAt}` (`poison-logic.mjs`)
  STRIKE: "strike", // what a creature's attack or ability forces: the same shape with `{save, type, pass, sized, from}` (`readStrike`)
  LOSS_CATEGORY: "lossCategory", // explicit position in the item-loss order
  ITEM_LOSS_AC: "itemLossAc", // armour class an armour has lost to item loss: a lasting layer, apart from the scavenged record
  LAYER: "layer", // clothing: "over" | "under" (armour)
  // {capacity: <stone>, locked, opened, concealed, fragile, lockMod, jammed} — marks an
  // item as a container. See containers.mjs for what each means; in short:
  // `locked` hides the contents from a player who has not defeated the lock,
  // `opened` records that they have, `concealed` is a tidiness toggle with no
  // secrecy behind it, `fragile` says the contents break when it is bashed, and
  // `jammed` says a pick broke in the lock, so it is not picked again.
  CONTAINER: "container",
  CONTAINED_IN: "containedIn", // id of the container item this item is stored in
  HARNESS: "harness", // adventurer's harness: relieves the wearer of the weight its `gear.relief` states
  BOWQUIVER: "bowquiver", // bowquiver: the loaded assembly counts as the figure its own text states
  NAMED: "named", // {trueName, givenName, ladder[], unlocked, revealed, guesses{}}
  WORN_HAND: "hand", // set by paper-doll normalization: "main" | "off" | "mainOff"
  GRIP: "grip", // player's chosen grip for a versatile weapon: "auto" | "1h" | "2h"
  SPELLBOOK: "spellbook", // {spells:[{name,lvl}]} — a book recording spell formulae
  DISGUISE: FLAG_DISGUISE, // {true:{name,img,cost,damage,ac}, apparent:{name,img,cost,damage,ac}, secret} — GM apparent-identity mask; `secret` is the id of the description's Secret block
});
