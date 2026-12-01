/**
 * Shared identifiers for the equipment feature.
 *
 * Design note: mechanics live as Active Effect changes
 * keyed `flags.acks-extras.<domain>` on `ability`/`weapon`/`armor` items, not
 * as hardcoded name lists. The effect collector in effects.mjs reads them.
 */

import { MODULE_ID, FLAG_DRINK } from "../lib/constants.mjs";
export { MODULE_ID };

/** The feature's lang root — every `ACKS-EQUIPMENT.*` key hangs off it. */
export const LANG = "ACKS-EQUIPMENT";

/** Active Effect change-key prefix for this module's data-driven modifiers. */
export const EFFECT_PREFIX = `flags.${MODULE_ID}.`;

/**
 * The Item sub-type one variation is: masterwork, silvered, a crest, a name.
 * Applied to a base item by the same `containedIn` relation gear uses to sit in
 * a backpack — see `variation-items.mjs`.
 */
export { VARIATION_TYPE as VARIATION_ITEM_TYPE } from "../lib/constants.mjs";

/**
 * Effect domains — the `<domain>` in `flags.acks-extras.<domain>` change keys.
 * Numeric domains sum; string/CSV domains collect; boolean-ish domains test
 * presence.
 */
export const EFFECT_DOMAINS = Object.freeze({
  // Numeric, always-on → folded into the core `system.*.mod` fields.
  HAND_BUDGET: "handBudget", // raises the base 2-hand budget (Four Arms, monster anatomy)
  STYLE_AC: "styleAC", // Weapon & Shield spec, variant-shield AC, Swashbuckling/Blade-Dancing
  // A hand-made effect's initiative. An imported ability's typed initiative
  // modifier reaches the loadout through lib/typed-modifiers.mjs instead.
  STYLE_INIT: "styleInit",
  STYLE_ATTACK_MELEE: "styleAttackMelee", // Dual spec, slayer flats
  STYLE_ATTACK_MISSILE: "styleAttackMissile", // Missile spec
  STYLE_DAMAGE_MELEE: "styleDamageMelee", // Two-handed spec
  // Numeric, read at roll time on a natural attack (a weapon whose
  // `naturalWeapon` flag names one) or on a thrown attack only (`attack-mods.mjs`
  // `scopedRows`) and never folded into the loadout effect: core folds a thrown
  // attack into its missile modifiers, has no natural split, and the loadout
  // reaches characters only.
  ATTACK_NATURAL: "attackNatural",
  DAMAGE_NATURAL: "damageNatural",
  ATTACK_THROWN: "attackThrown",
  DAMAGE_THROWN: "damageThrown",
  // String / CSV domains.
  WEAPON_FOCUS: "weaponFocus", // CSV of Weapon Focus categories
  // Declared as the seam for a creature-kind-scoped modifier through the
  // abilities effect model (the lib's `scopeApplies`/`vsKinds`); not yet
  // read. See ROADMAP.md.
  SLAYER: "slayer", // CSV of "group:bonus" slayer entries (goblin, vermin)
  MARTIAL_WEAPONS: "martialWeapons", // CSV weapon categories added to proficiency
  WEAPON_PROF: "weaponProf", // CSV grant tokens from class training (JJ p. 290 chunks)
  ARMOR_PROF: "armourProficiency", // highest armour category granted by class training
  ARMOR_TRAINING: "armorTraining", // integer: armour categories added above class
  MANEUVER_TRICKERY: "maneuverTrickery", // CSV of Combat Trickery maneuvers
  // CSV of the kind tokens (`creatureKinds`: `human`, `demi-human`) whose wearer
  // fights non-proficiently while the item carrying this effect is worn. Read by
  // `loadout.mjs` outside `enforcementActive()`: it is a property of the suit,
  // not of the class's training. A wearer that answers to none of the kinds, a
  // character of no known race included, takes nothing.
  NON_PROFICIENT_WEARERS: "nonProficientWearers",
  // The ATTRIBUTE that replaces Strength on damage rolls Strength would have
  // modified — the bladedancer's Strength of Faith swaps in Wisdom. A string
  // domain rather than a number: the swap follows the attribute's own modifier
  // as the character's scores change, and storing the resolved number would
  // freeze it at whatever it was when the ability was granted.
  DAMAGE_ATTRIBUTE: "damageAttribute",
  // Boolean-ish domains (presence tested).
  // Weapon Finesse — DEX instead of STR on the melee attack throw. One
  // domain serves both printed versions of the rule (see
  // docs/equipment/DECISIONS.md, "2026-08-11 — the abilities bridge reads
  // the typed effect model, not the name").
  FINESSE: "finesse",
  PRECISE_SHOOTING: "preciseShooting",
  SNIPING: "sniping",
  AMBUSHING: "ambushing",
  SKIRMISHING: "skirmishing",
  UNARMED_FIGHTING: "unarmedFighting",
  BLIND_FIGHTING: "blindFighting",
  MOUNTED_COMBAT: "mountedCombat",
  RIDING: "riding",
  RUNNING: "running", // +30' base speed (≤ medium armour, ≤7 st) — consumed by movement modules (formation), not this one
  BERSERKERGANG: "berserkergang",
  // The wearer's natural attacks, or thrown attacks, deal extraordinary damage
  // (`attack-mods.mjs` `dealsExtraordinaryDamage`). Read at roll time and never
  // folded into the loadout effect; an effect that carries a `condition` marks
  // only the attacks it was elected for (`attack-election.mjs`).
  EXTRAORDINARY_NATURAL: "extraordinaryNatural",
  EXTRAORDINARY_THROWN: "extraordinaryThrown",
  FREE_SWAP: "freeSwap", // a Judge's hand-made grant; no ability sets it (a waiver of a step is `switchWaivers`' `swapWaiver` rows)
  // Declared as a seam; not yet read (see ROADMAP.md).
  NO_SHIELD_BENEFIT: "noShieldBenefit", // class lacks Weapon & Shield style
  STYLE_PROFICIENT: "styleProficient", // CSV of fighting styles the actor is trained in
});

/** Per-item override / annotation flags (on weapon & armor items). */
export const ITEM_FLAGS = Object.freeze({
  // WHICH RAW weapon-table row this document is, declared rather than read off
  // the name. Written by the annotate pass and by the Repair window; outranks
  // every other source in `weaponIdentity`.
  PROFILE_KEY: "profileKey",
  SIZE: "size", // "tiny" | "small" | "medium" | "large"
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
  SHIELD_VARIANT: "shieldVariant", // JJ overlay: buckler|auxiliary|crescent|heater|kite|phalanx
  STRAP: "strap", // JJ overlay: "hand" | "back" | "front"
  MASTERWORK: "masterwork", // {tier} — a config.MASTERWORK key, never the row it names
  HELMET: "helmet", // "light" | "heavy"
  MATERIAL: "material", // primary material, for the item-loss materials table
  HOOKED: "hooked", // true = a hooked weapon: its disarm takes the `hookedWeapon` table's parts (also the `hooked` tag in core's customTags)
  DESTROYED: "destroyed", // the item is wrecked — struck through, tagged, still carried
  SILVERED: "silvered", // RR ch.4 Silver quality: true = plating bought (price layer); on ammunition false = explicitly not
  // The archer's declaration: fire THIS stack next, ahead of the plain-first
  // rule. Its own flag because `system.equipped` cannot carry it — an
  // ammunition stack is an `item`, and only weapon/armor have that field.
  // Cleared when the stack runs out, so a spent declaration cannot silently
  // govern the next quiver.
  NOCKED: "nocked",
  // A stack of ammunition whose hit asks a save and then deals delayed damage:
  // `{saveKind, saveMod, formula, delayTurns, source, cite}`, each figure a
  // reference to a gear row's figure read at the hit (`ammo.mjs` `onHitOf`).
  // The silver precedent: a variant is a flag on its own stack.
  ON_HIT: "onHit",
  // A consumable a bearer drinks from: `{healDice, saveKind, condition,
  // successHealDice, swigDice, ownKind}`, each figure a reference to a gear
  // row's figure read at the swig (`lib/swig-logic.mjs` `readDrink`).
  DRINK: FLAG_DRINK,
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
  DISGUISE: "disguise", // {true:{name,img,cost,damage,ac}, apparent:{name,img,cost,damage,ac}, secret} — GM apparent-identity mask; `secret` is the id of the description's Secret block
});

/** The flags the item sheet owns on the item (the rest belong to their features). */
export const SHEET_FLAGS = Object.freeze({
  PINS: "pins", // roll ids pinned to the art, oldest first
  VALUE_MODE: "valueMode", // "priced" | "unknown" | "na"
  DISGUISABLE: "disguisable", // the Appearance tab's disguise drop target is offered
  DESTROYED: ITEM_FLAGS.DESTROYED, // the item is wrecked — struck through, tagged, still carried
});

/** Actor-level flags this module owns. */
export const ACTOR_FLAGS = Object.freeze({
  ACTIVE_STYLE: "activeStyle", // player's chosen style when two apply this round
  STYLES: "styles", // CSV/array of fighting styles the actor is trained in (+ single,missile)
  WEAPON_PROF: "weaponProficiency", // "all" | CSV of categories/weapon keys the actor is proficient with
  ARMOR_MAX: "armorMax", // highest armour category the actor is proficient in (default heavy)
  UNARMED_DIE: "unarmedDie", // the one NdM die this character's Unarmed Strike rolls, written by its owner from the strike's prompt
  HANDS_SETTLING: "handsSettling", // true while an import places gear; hand enforcement stands aside until it settles the hands once (hands-settle.mjs)
  WEAPON_SETS: "weaponSets", // {melee, ranged}, each {main, off, grip}: item ids the character's two hand-sets name (weapon-sets.mjs); a plan, never state
});

/** World/client settings keys. */
export const SETTINGS = Object.freeze({
  ENFORCE_MODE: "enforceMode", // "resolve" | "veto" | "advisory"
  // Kill switch for proficiency-derived penalties: "auto" | "on" | "off".
  // "auto" disables them while the abilities feature is active — it owns a
  // richer model of the same facts, and this feature's flags are absent on
  // characters built with it. See proficiency.mjs enforcementActive().
  PROFICIENCY_ENFORCEMENT: "proficiencyEnforcement",
  ROLL_AUTOMATION: "rollAutomation", // the per-weapon rows on the system's attack throw
  AMMO_TRACKING: "ammoTracking", // consume ammunition / mark thrown weapons on a missile attack
  DEFAULT_HAND_BUDGET: "defaultHandBudget",
  // Optional-rule overlays (RAW, off unless core-default).
  // There is no masterwork overlay: it needs data on the item, not
  // automation (see config.mjs MASTERWORK; docs/equipment/DECISIONS.md,
  // "Masterwork stamps core fields rather than a roll-time overlay
  // (2026-09-22)").
  OVERLAY_SHIELD_VARIANTS: "overlayShieldVariants",
  OVERLAY_MANEUVERS: "overlayManeuvers",
  OVERLAY_ITEM_LOSS: "overlayItemLoss",
  OVERLAY_MOUNTED: "overlayMounted",
  OVERLAY_NAMED: "overlayNamed",
  OVERLAY_SCAVENGED: "overlayScavenged",
  OVERLAY_ENCLOSING_HELM: "overlayEnclosingHelm",
});

/** Enforcement behaviours. */
export const ENFORCE = Object.freeze({ RESOLVE: "resolve", VETO: "veto", ADVISORY: "advisory" });

/**
 * camelCase namespace for shared registries (globalThis, custom hooks,
 * Handlebars helpers) — the module id camelCased, per acks-module-template
 * docs/TOOLCHAIN.md §5b. A string literal, so validate.mjs can read every
 * hook name built from it and check it against the id.
 */
export const NAMESPACE = "acksExtras";

/**
 * Custom hooks this feature fires (consumable by sibling features and other
 * modules). Named `acksExtras.*` per the namespacing rule; validate.mjs reads
 * each name back through NAMESPACE wherever it is fired.
 */
export const HOOKS = Object.freeze({
  LOADOUT_CHANGED: `${NAMESPACE}.loadoutChanged`, // (actor, loadout)
  EQUIP_BLOCKED: `${NAMESPACE}.equipBlocked`, // (actor, item, {reason, resolution})
  // Never fired — there is no purchase flow in this module. Declared so the one
  // that eventually buys gear has a name to announce itself with, rather than
  // inventing a second convention.
  PURCHASED: `${NAMESPACE}.purchased`, // (actor, item, cost)
  PRE_ROLL_ATTACK: `${NAMESPACE}.preRollAttack`, // (actor, item, mods, ctx) — also the name proposed for a core hook
  LOCK_PICKED: `${NAMESPACE}.lockPicked`, // (actor, container)
  CONTAINER_BASHED: `${NAMESPACE}.containerBashed`, // (actor, container, {fragile})
});

/** The label of the module-managed loadout Active Effect on actors. */
export const LOADOUT_EFFECT_NAME = "Equipment Loadout";
/** The flag key (`flags.acks-extras.loadout = true`) that marks the managed loadout effect. */
export const LOADOUT_EFFECT_FLAG = "loadout";
/**
 * The flag key (`flags.acks-extras.loadoutParts`) of the ledger naming what
 * wrote each change of the loadout effect, index for index (effects.mjs
 * `buildLoadoutParts`).
 */
export const LOADOUT_PARTS_FLAG = "loadoutParts";

/**
 * The `_id` every actor's loadout effect is created under. One id per actor
 * makes the effect one DOCUMENT however many clients write it: the server
 * refuses a second create of an id the actor already holds, so two clients
 * that both pass `primaryResponder` (two owners with no GM online) cannot each
 * add their own. An effect created under another id is found by its flag.
 */
export const LOADOUT_EFFECT_ID = "acksExtLoadout00";

