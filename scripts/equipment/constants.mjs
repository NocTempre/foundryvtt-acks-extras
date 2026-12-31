/**
 * Shared identifiers for the equipment feature.
 *
 * Design note: mechanics live as Active Effect changes
 * keyed `flags.acks-extras.<domain>` on `ability`/`weapon`/`armor` items, not
 * as hardcoded name lists. The effect collector in effects.mjs reads them.
 */

import { MODULE_ID, FLAG_LUCK } from "../lib/constants.mjs";
import { ITEM_FLAGS } from "../lib/item-flags.mjs";

export { ITEM_FLAGS } from "../lib/item-flags.mjs";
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
  // Numeric, always-on.
  HAND_BUDGET: "handBudget", // raises the base 2-hand budget (Four Arms, monster anatomy)
  // Numeric, read at roll time on a natural attack (a weapon whose
  // `naturalWeapon` flag names one) or on a thrown attack only (`attack-mods.mjs`
  // `scopedRows`) and never folded into the loadout effect: core folds a thrown
  // attack into its missile modifiers, has no natural split, and the loadout
  // reaches characters only.
  ATTACK_NATURAL: "attackNatural",
  DAMAGE_NATURAL: "damageNatural",
  ATTACK_THROWN: "attackThrown",
  DAMAGE_THROWN: "damageThrown",
  // The same two for the one weapon that holds the effect, and no other the wearer attacks with.
  ATTACK_WEAPON: "attackWeapon",
  DAMAGE_WEAPON: "damageWeapon",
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

/** The flags the item sheet owns on the item (the rest belong to their features). */
export const SHEET_FLAGS = Object.freeze({
  PINS: "pins", // roll ids pinned to the art, oldest first
  VALUE_MODE: "valueMode", // "priced" | "unknown" | "na"
  LUCK: FLAG_LUCK, // the item is a luck token: spent for one throw again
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
  MOUNT_ATTACK: "mountedAttack", // {combatId, round} of the last attack made on or by a mount
  MOUNT_MOVE: "mountedMove", // {combatId, round} a mount or its rider last moved in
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
  // automation (see config.mjs MASTERWORK).
  OVERLAY_SHIELD_VARIANTS: "overlayShieldVariants",
  OVERLAY_MANEUVERS: "overlayManeuvers",
  OVERLAY_ITEM_LOSS: "overlayItemLoss",
  OVERLAY_MOUNTED: "overlayMounted",
  OVERLAY_NAMED: "overlayNamed",
  OVERLAY_SCAVENGED: "overlayScavenged",
  OVERLAY_ENCLOSING_HELM: "overlayEnclosingHelm",
  LARGE_ATTACKERS: "largeAttackers",
  UNIT_CLEAVES: "unitCleaves",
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
export const HOOKS = Object.freeze(/** @type {const} */ ({
  LOADOUT_CHANGED: `${NAMESPACE}.loadoutChanged`, // (actor, loadout)
  EQUIP_BLOCKED: `${NAMESPACE}.equipBlocked`, // (actor, item, {reason, resolution})
  // Never fired — there is no purchase flow in this module. Declared so the one
  // that eventually buys gear has a name to announce itself with, rather than
  // inventing a second convention.
  PURCHASED: `${NAMESPACE}.purchased`, // (actor, item, cost)
  PRE_ROLL_ATTACK: `${NAMESPACE}.preRollAttack`, // (actor, item, mods, ctx) — also the name proposed for a core hook
  LOCK_PICKED: `${NAMESPACE}.lockPicked`, // (actor, container)
  CONTAINER_BASHED: `${NAMESPACE}.containerBashed`, // (actor, container, {fragile})
}));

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
