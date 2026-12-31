/* global game */
/**
 * Proficiency resolution: weapon and armour proficiency, and the armour gates.
 *
 * Proficiency comes from a character's class, which the core system does not
 * store, so the actor carries a per-actor profile via flags (permissive until a
 * GM narrows it), extended by effect flags from proficiency items (Martial
 * Training, Armour Training):
 *   flags.acks-extras.weaponProficiency  "all" | CSV of categories/weapon keys
 *   flags.acks-extras.armorMax           unarmored|veryLight|light|medium|heavy
 *   flags.acks-extras.martialWeapons     (effect) CSV of added weapon categories
 *   flags.acks-extras.armorTraining      (effect) integer categories added
 * The training a character's imported proficiency items state (read through
 * lib/proficiency-strip.mjs, as the Training pills read it) widens a declared
 * weapon list or armour limit and adds fighting styles; it never declares a
 * list on its own.
 */
import { MODULE_ID, ACTOR_FLAGS, EFFECT_DOMAINS, SETTINGS } from "./constants.mjs";
import { ARMOR_LADDER } from "./config.mjs";
import { SELECTION_VOCAB, matchSelectionKey } from "../lib/vocab.mjs";
import { abilityContributions, abilityGrants, weaponTokenClasses } from "../lib/proficiency-strip.mjs";
import { collectStringFlags, sumEffectModifiers } from "./effects.mjs";
import { armorRank } from "./armour-rank.mjs";
import { CATEGORY_TOKENS, classifyGrantToken, grantVerdict, normalizeGrantToken } from "./grant-tokens.mjs";

export { armourCeiling } from "./armour-rank.mjs";

/**
 * Is proficiency ENFORCEMENT live?
 *
 * Proficiency is inferred from the actor's `flags.acks-extras.*` flags and
 * effect markers (the class's training from the character sheet's Stats tab →
 * Training block, and what imported proficiency abilities carry): weapon and
 * armour lists, and fighting styles. The weapon and armour resolvers stay
 * PERMISSIVE when the actor carries no such flags (no list means proficient).
 * A trained fighting STYLE is required to use any weapon at all (RR p. 15), so
 * a weapon-wielding character with no trained style reads as non-proficient
 * once enforcement is on. The abilities feature's POSITIVE grants (Weapon
 * Finesse, a specialization's style, Martial/Armour Training, Weapon Focus)
 * apply through the bridge regardless of this setting.
 *
 * The `proficiencyEnforcement` world setting selects the policy:
 *   "on"   (default) — always enforce; a declared training limit is real.
 *   "auto"           — enforce only while `acksExtras.abilities` is absent.
 *                      The abilities feature assigns it unconditionally at
 *                      init, so in a running world this reads as "off".
 *   "off"            — never enforce; all proficiency gating goes permissive.
 *
 * Scope: this toggles the PENALTIES (the non-proficient use package, RR p. 15),
 * not the module. Equip limits, containers, wear buckets, the loadout effect
 * and bridged abilities bonuses are unaffected.
 */
export function enforcementActive() {
  let mode = "on";
  try {
    mode = game.settings?.get?.(MODULE_ID, SETTINGS.PROFICIENCY_ENFORCEMENT) ?? "on";
  } catch {
    // Settings not registered yet, or a bare harness — assume the default.
  }
  if (mode === "on") return true;
  if (mode === "off") return false;
  return !globalThis.acksExtras?.abilities; // "auto" — off while the abilities feature is present
}

/** Raise an armour category up the ladder by `steps`, clamped. */
function raiseCategory(category, steps) {
  const i = armorRank(category);
  if (i < 0) return category;
  return ARMOR_LADDER[Math.min(ARMOR_LADDER.length - 1, i + Math.max(0, steps))];
}

/**
 * The weapon grant tokens the character's imported proficiency items state,
 * in this file's grant grammar. A pick the sheet's vocabulary names is its
 * key, and a pick the grammar already reads (one named weapon) is itself;
 * anything else is placed at class granularity by `weaponTokenClasses`, the
 * reading that lights the Training pill.
 */
function abilityWeaponTokens(actor) {
  const out = [];
  for (const { category, tokens } of abilityContributions(actor)) {
    if (category !== "weaponProficiency") continue;
    for (const pick of tokens) {
      const read = [matchSelectionKey(SELECTION_VOCAB.weaponProficiency, pick), pick].find((t) => t && !["", "unknown"].includes(classifyGrantToken(t)));
      if (read) out.push(normalizeGrantToken(read));
      else for (const k of weaponTokenClasses(pick)) if (CATEGORY_TOKENS.has(k)) out.push(k);
    }
  }
  return out;
}

/**
 * The actor's resolved weapon proficiency: the per-actor profile flag, the
 * class-training chunks and Martial Training grants carried as effect
 * markers, and the training the character's imported proficiency items
 * state.
 * @returns {{all:boolean, tokens:Set<string>}}
 */
export function weaponProficiency(actor) {
  const tokens = new Set();
  const add = (t) => {
    const token = normalizeGrantToken(t);
    if (token) tokens.add(token);
  };
  for (const t of collectStringFlags(actor, EFFECT_DOMAINS.WEAPON_PROF)) add(t);
  for (const t of collectStringFlags(actor, EFFECT_DOMAINS.MARTIAL_WEAPONS)) add(t);
  const flag = actor.getFlag?.(MODULE_ID, ACTOR_FLAGS.WEAPON_PROF);
  if (flag != null) String(flag).split(",").forEach(add);
  // No profile and no training chunks stays permissive. A profile that parses
  // to NO tokens (blank, or only separators) is likewise no profile.
  if (!tokens.size) return { all: true, tokens };
  // An imported proficiency's training widens a declared list and never
  // declares one.
  for (const t of abilityWeaponTokens(actor)) tokens.add(t);
  return { all: tokens.has("all"), tokens };
}

/**
 * Is a weapon (resolved profile) one the actor is proficient with?
 *
 * A natural attack (`profile.natural`) always is: proficiency is by weapon
 * type (RR ch. 4). Something every character may throw (`profile.anyoneThrows`, RR ch. 1) is
 * proficient whatever the grants say, except swung in melee: only the throw is
 * everyone's. With no `attack`, carrying it equipped is not the non-proficient
 * use package.
 *
 * A weapon the grants cannot decide is proficient: where a figure a grant asks
 * of the weapon is not imported (`grantVerdict` null) and no grant covers it,
 * nothing refuses it. `weaponProficiencyDecided` names that state for a caller
 * that needs to tell an undecided weapon from a trained one.
 *
 * @param {unknown} actor
 * @param {{natural?: boolean, anyoneThrows?: boolean, melee?: boolean} | null | undefined} profile `classifyWeapon`'s answer
 * @param {{all: boolean, tokens: Set<string>}} [prof]
 * @param {{attack?: "melee"|"missile"|"thrown"|null, grantsOnly?: boolean}} [options]
 *   `grantsOnly` answers what the grants cover and nothing else — the Training
 *   pills, which edit grants and must not light for a rule that is not one,
 *   nor for a weapon they cannot decide.
 * @returns {boolean}
 */
export function isWeaponProficient(actor, profile, prof = weaponProficiency(actor), { attack = null, grantsOnly = false } = {}) {
  if (!enforcementActive()) return true; // kill switch: never penalise
  if (!grantsOnly && profile?.natural) return true;
  if (!grantsOnly && profile?.anyoneThrows && !(attack === "melee" && profile.melee)) return true;
  const coverage = grantCoverage(prof, profile);
  return coverage === "covered" || (coverage === "undecided" && !grantsOnly);
}

/** Do the grants cover the weapon, refuse it, or fail to say? */
function grantCoverage(prof, profile) {
  if (prof.all) return "covered";
  let undecided = false;
  for (const token of prof.tokens) {
    const verdict = grantVerdict(token, profile);
    if (verdict === true) return "covered";
    if (verdict === null) undecided = true;
  }
  return undecided ? "undecided" : "refused";
}

/**
 * Can the actor's grants decide this weapon? False when a grant asks of it a
 * figure that is not imported and none covers it: the weapon reads as
 * proficient (`isWeaponProficient`), and a surface says why instead of
 * showing a verdict. True for an actor with no declared list, which decides
 * nothing and refuses nothing.
 */
export function weaponProficiencyDecided(actor, profile, prof = weaponProficiency(actor)) {
  return grantCoverage(prof, profile) !== "undecided";
}

/**
 * Highest armour category the actor may wear without penalty: the best of the
 * per-actor profile flag, any class-training chunk and the armour training an
 * imported proficiency item states, then raised by Armour Training. With
 * neither flag nor chunk it is permissive ("heavy").
 */
export function armorMax(actor) {
  const granted = [...collectStringFlags(actor, EFFECT_DOMAINS.ARMOR_PROF)];
  const flag = actor.getFlag?.(MODULE_ID, ACTOR_FLAGS.ARMOR_MAX);
  const candidates = [...granted];
  if (flag) candidates.push(String(flag).toLowerCase());
  // An imported proficiency raises a declared limit and never declares one.
  // The strips' armour ladder is this one, rung for rung.
  const abilityRung = candidates.length ? ARMOR_LADDER[abilityGrants(actor).armourRank] : undefined;
  if (abilityRung) candidates.push(abilityRung);
  // Compare case-insensitively against the ladder (which is camelCase).
  const rankOf = (c) => ARMOR_LADDER.findIndex((l) => l.toLowerCase() === String(c).toLowerCase());
  let base = "heavy";
  if (candidates.length) {
    base = candidates.reduce((best, c) => (rankOf(c) > rankOf(best) ? c : best), candidates[0]);
    const i = rankOf(base);
    base = i >= 0 ? ARMOR_LADDER[i] : "heavy";
  }
  const training = sumEffectModifiers(actor, EFFECT_DOMAINS.ARMOR_TRAINING);
  return raiseCategory(base, training);
}

/** Is a worn armour item within the actor's proficiency? Shields are style-gated. */
export function isArmorProficient(actor, armorItem, max = armorMax(actor)) {
  if (!enforcementActive()) return true; // kill switch: never penalise
  const cat = armorItem?.system?.type;
  if (!cat || cat === "shield") return true;
  const r = armorRank(cat);
  return r < 0 ? true : r <= armorRank(max);
}
