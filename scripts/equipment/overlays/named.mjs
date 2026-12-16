/* global game */
/**
 * Overlay: named arms & armour (JJ p. 399; equipment RULES.md §13).
 * Gated by the `overlayNamed` world setting.
 *
 * Speaking an item's name unlocks its powers:
 *
 *  - Speaking the TRUE name unlocks all powers at once.
 *  - An unsure character may GUESS ONCE, and not again until reaching a higher
 *    level of experience, so guesses are tracked per character, per level.
 *  - Re-naming instead unlocks ONE point of bonus in one category, then one more
 *    per level of experience earned while wielding/wearing it.
 *  - The JUDGE sets the unlock order; it is never auto-picked.
 *  - Progress lives on the ITEM and survives its wielder: a new wielder inherits
 *    the points unlocked so far and advances them on their own level-ups.
 *
 * The item keeps no renown or XP track of its own.
 * Unlocked points are one more layer over the item's pristine baseline
 * (`properties.mjs`), applied to fields core already owns (bonus.attack,
 * bonus.damage, ac.value, weight6), as masterwork is.
 */
import { overlayGate } from "../settings.mjs";
import { MODULE_ID, SETTINGS, ITEM_FLAGS } from "../constants.mjs";

/**
 * Bonus categories a named item can unlock (JJ p. 399): each with the lang key
 * of its label and the item field its points are applied to, null where the
 * points are applied to none.
 */
export const NAMED_CATEGORIES = Object.freeze({
  hit: { label: "ACKS-EQUIPMENT.itemSheet.named.cat.hit", field: "bonus" },
  damage: { label: "ACKS-EQUIPMENT.itemSheet.named.cat.damage", field: "damage" },
  ac: { label: "ACKS-EQUIPMENT.itemSheet.named.cat.ac", field: "ac" },
  encumbrance: { label: "ACKS-EQUIPMENT.itemSheet.named.cat.encumbrance", field: "weight6" },
  power: { label: "ACKS-EQUIPMENT.itemSheet.named.cat.power", field: null },
});

/** Whether the `overlayNamed` world setting is on. */
export const overlayEnabled = overlayGate(SETTINGS.OVERLAY_NAMED);

/**
 * Should this viewer see the named-item badge/tracker? A named item shows its
 * tracker, except to a non-GM while the item wears an apparent identity; a GM
 * also gets the badge on unnamed gear (to name it) while the overlay is on.
 * Pure on its inputs.
 */
export function trackerVisible({ isNamed: namedItem, disguised, isGM, overlayOn }) {
  if (namedItem) return isGM || !disguised;
  return Boolean(overlayOn && isGM);
}

/** The named-item record on an item, or null. */
export function namedOf(item) {
  return item?.getFlag?.(MODULE_ID, ITEM_FLAGS.NAMED) ?? null;
}

/** Whether the item carries a named-item record. */
export function isNamed(item) {
  return Boolean(namedOf(item));
}

/**
 * The ladder the Judge set: an ordered list of category keys, one entry per
 * point of bonus, e.g. ["damage","hit","damage","hit"].
 */
export function ladderOf(item) {
  const rec = namedOf(item);
  return Array.isArray(rec?.ladder) ? rec.ladder : [];
}

/** The item's total rung count: the ladder's length, 0 until the Judge sets the unlock order. */
export function maxOf(item) {
  return ladderOf(item).length;
}

/** How many rungs are currently unlocked, bounded by the ladder; every rung once the true name is known. */
export function unlockedCount(item) {
  const rec = namedOf(item);
  if (rec?.revealed) return ladderOf(item).length;
  return Math.max(0, Math.min(Number(rec?.unlocked ?? 0), ladderOf(item).length));
}

/** Totals per category for the unlocked rungs. */
export function unlockedBonuses(item) {
  const ladder = ladderOf(item);
  const n = unlockedCount(item);
  const out = { hit: 0, damage: 0, ac: 0, encumbrance: 0, power: 0 };
  for (let i = 0; i < n; i++) {
    const key = ladder[i];
    if (key in out) out[key] += 1;
  }
  return out;
}

/** Does a spoken name match the item's true name? Case/space-insensitive. */
export function nameMatches(item, spoken) {
  const rec = namedOf(item);
  if (!rec?.trueName) return false;
  const norm = (s) => String(s ?? "").trim().toLowerCase().replaceAll(/\s+/g, " ");
  return norm(rec.trueName) === norm(spoken);
}

/**
 * May this character guess the name right now? One guess, then none until the
 * next level of experience (JJ p. 399): allowed only if the character has never
 * guessed, or has gained a level since their last guess.
 */
export function canGuess(item, actor) {
  const rec = namedOf(item);
  if (!rec) return false;
  if (rec.revealed) return false;
  const last = rec.guesses?.[actor.id];
  if (last == null) return true;
  return Number(actor.system?.details?.level ?? 1) > Number(last);
}

/**
 * Resolve a guess. A correct guess reveals the true name and unlocks everything;
 * a wrong one records the guesser's level and locks them out until they level.
 * @returns {{allowed:boolean, correct:boolean, updates:object}}
 */
export function resolveGuess(item, actor, spoken) {
  if (!canGuess(item, actor)) return { allowed: false, correct: false, updates: {} };
  const rec = namedOf(item);
  const correct = nameMatches(item, spoken);
  const guesses = { ...rec.guesses };
  const updates = {};
  if (correct) {
    updates[`flags.${MODULE_ID}.${ITEM_FLAGS.NAMED}.revealed`] = true;
    updates[`flags.${MODULE_ID}.${ITEM_FLAGS.NAMED}.givenName`] = rec.trueName;
    updates.name = rec.trueName; // the item is thereafter called by its true name
  } else {
    guesses[actor.id] = Number(actor.system?.details?.level ?? 1);
    updates[`flags.${MODULE_ID}.${ITEM_FLAGS.NAMED}.guesses`] = guesses;
  }
  return { allowed: true, correct, updates };
}

/**
 * Re-name a found item: naming it grants one point immediately and renames the
 * item document. The item's fields follow through `recomputeItemFields`.
 */
export function renameUpdates(item, givenName, wielderLevel) {
  const rec = namedOf(item) ?? {};
  const updates = {
    name: givenName,
    [`flags.${MODULE_ID}.${ITEM_FLAGS.NAMED}.givenName`]: givenName,
    [`flags.${MODULE_ID}.${ITEM_FLAGS.NAMED}.unlocked`]: Math.max(1, Number(rec.unlocked ?? 0)),
    [`flags.${MODULE_ID}.${ITEM_FLAGS.NAMED}.namedAtLevel`]: Number(wielderLevel ?? 1),
    [`flags.${MODULE_ID}.${ITEM_FLAGS.NAMED}.revealed`]: false,
  };
  return updates;
}

/**
 * How many levels an actor update gained: the new level less the level it left,
 * never below 0. Nothing is gained where either level is unknown, so a change
 * that did not record where it began advances no item.
 * @param {number|null|undefined} from the level before the update
 * @param {number|null|undefined} to the level the update sets
 */
export function levelsGained(from, to) {
  const a = Number(from);
  const b = Number(to);
  if (from == null || to == null || !Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.floor(b - a));
}

/**
 * The ladder advance of every named item the actor currently wields, one rung
 * per level gained. Driven by the levels just gained, never the wielder's
 * absolute level. The caller writes each `updates`, then recomputes the item's
 * fields (`recomputeItemFields`).
 * @param {Actor} actor
 * @param {number} [levels] levels gained by the change; a rung is unlocked for each, up to the ladder's end
 * @returns {{item, updates:object}[]}
 */
export function advanceWieldedOnLevelUp(actor, levels = 1) {
  const out = [];
  for (const item of actor.items ?? []) {
    if (!isNamed(item) || !item.system?.equipped) continue;
    const updates = advanceOnLevelUp(item, levels);
    if (updates) out.push({ item, updates });
  }
  return out;
}

/**
 * Advance the ladder when the current wielder gains levels: driven by the
 * level-up event, never by the wielder's absolute level. One rung per level
 * gained, bounded by the ladder.
 * @param {Item} item
 * @param {number} [levels] levels gained; fewer than one advances nothing
 * @returns {object|null} item updates, or null when nothing advances
 */
export function advanceOnLevelUp(item, levels = 1) {
  const rec = namedOf(item);
  if (!rec || rec.revealed) return null;
  const rungs = Math.floor(Number(levels));
  if (!(rungs >= 1)) return null;
  const ladder = ladderOf(item);
  const now = unlockedCount(item);
  if (now >= ladder.length) return null;
  return { [`flags.${MODULE_ID}.${ITEM_FLAGS.NAMED}.unlocked`]: Math.min(ladder.length, now + rungs) };
}
