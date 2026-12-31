// @ts-check
/**
 * The words a weapon grant is written in: read, classed and matched against a weapon.
 */
import { slug } from "../lib/vocab.mjs";
import { keyForName, hasWeaponRows } from "../lib/weapons.mjs";

/** Known weapon-category tokens (JJ p. 290 narrow/broad groupings). */
export const CATEGORY_TOKENS = new Set(["axe", "bowcrossbow", "flailhammermace", "sworddagger", "spearpolearm", "other"]);

/** Weapon sizes (RR p. 127) — the axis broad choices i and ii select on. */
const SIZE_TOKENS = new Set(["tiny", "small", "medium", "large"]);

/**
 * Canonicalise a grant token: trimmed and lowercased, with a bare SIZE read as
 * `melee:<size>` (both size-based broad choices are melee). Applied wherever a
 * grant is read: the macro, an actor flag and a class-training effect.
 * @param {*} token
 */
export function normalizeGrantToken(token) {
  const t = String(token ?? "").trim().toLowerCase();
  return SIZE_TOKENS.has(t) ? `melee:${t}` : t;
}

/**
 * The canonical weapon-table key a token names (aliases resolved), or "".
 * @param {*} token
 */
function weaponTokenKey(token) {
  return keyForName(token) ?? "";
}

/**
 * What KIND of grant a token is — the grammar, made inspectable so a
 * configuration UI can offer the vocabulary instead of asking for it blind, and
 * can say when a token will never match anything.
 * @param {*} token
 * @returns {"all"|"missile"|"meleeSize"|"category"|"weapon"|"unknown"|""}
 */
export function classifyGrantToken(token) {
  const t = normalizeGrantToken(token);
  if (!t) return "";
  if (t === "all") return "all";
  if (t === "missile:all") return "missile";
  if (t.startsWith("melee:")) return SIZE_TOKENS.has(t.slice(6)) ? "meleeSize" : "unknown";
  if (t.startsWith("weapon:")) return weaponTokenKey(t.slice(7)) ? "weapon" : "unknown";
  if (CATEGORY_TOKENS.has(slug(t))) return "category";
  return weaponTokenKey(t) ? "weapon" : "unknown";
}

/**
 * What one grant token says of one weapon profile: `true` it covers it,
 * `false` it does not, `null` it cannot say. A token cannot say where the
 * figure it asks of the profile is not imported: a size grant against a weapon
 * of no stated size, a category grant against one of no stated class, and a
 * weapon name or key when the weapon table holds no rows to resolve it by. A
 * token outside the grammar is `false` while the table holds rows.
 * @param {*} token
 * @param {*} profile
 */
export function grantVerdict(token, profile) {
  const t = normalizeGrantToken(token);
  if (!t) return false;
  if (t === "all") return true;
  if (t === "missile:all") return Boolean(profile.missile);
  if (t.startsWith("melee:")) {
    if (!profile.melee) return false;
    return profile.size == null ? null : String(profile.size).toLowerCase() === t.slice(6);
  }
  // `weapon:<key>` names ONE weapon even where the bare key is also a category
  // (the category reading wins on a bare token).
  const named = (/** @type {*} */ name) => {
    const key = weaponTokenKey(name);
    if (!key) return hasWeaponRows() ? false : null;
    return profile.key === key;
  };
  if (t.startsWith("weapon:")) return named(t.slice(7));
  if (CATEGORY_TOKENS.has(slug(t))) return profile.cat == null ? null : String(profile.cat).toLowerCase() === slug(t);
  return named(t);
}

/**
 * Does one grant token cover one weapon profile? Only a token that says so
 * does: a token that cannot say (`grantVerdict` null) covers nothing here, and
 * `isWeaponProficient` is what treats it as undecided rather than as a refusal.
 *
 * Grant-token grammar for class training (JJ p. 290). A proficiency grant is a
 * CSV of tokens; the class's selection chunks are expressed with these:
 *   all                 unrestricted
 *   missile:all         every missile weapon (broad choice v)
 *   melee:<size>        melee weapons of that size (broad choices i and ii); a
 *                       bare `tiny` / `small` / `medium` / `large` means this
 *   <category>          axe | bowCrossbow | flailHammerMace | swordDagger |
 *                       spearPolearm | other
 *   <weaponKey>         a single named weapon (the restricted list), by any name
 *                       the weapon table knows ("Great Sword" reaches twohandedsword)
 *   weapon:<key>        the same, written so it cannot be read as a category
 *                       where the key is also one
 *
 * A token outside the grammar (`classifyGrantToken` returns "unknown") matches
 * nothing, and a profile with ONLY unknown tokens still counts as a declared
 * restriction, so the actor reads as non-proficient with everything. The
 * Configure Proficiencies macro warns about it.
 * @param {*} token
 * @param {*} profile
 */
export function grantMatches(token, profile) {
  return grantVerdict(token, profile) === true;
}
