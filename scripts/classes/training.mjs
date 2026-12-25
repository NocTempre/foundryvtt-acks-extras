/* global game, fromUuid */
/**
 * The class's combat training as something a Judge can edit slot by slot, and
 * where each piece of a character's training came from.
 *
 * `apply.mjs` writes the training effect, replacing it wholesale from the class
 * document; this reads and rewrites the grants inside the copy already on the
 * character. See docs/classes/DECISIONS.md, "the class's training is edited as
 * slots, in a section of its own".
 *
 * A weapon edit is made at the granularity of one weapon or of any wider clause
 * the grammar has, and the grant is always written back in canonical form
 * (`equipment/training-view.mjs`): the shortest clause list covering exactly the
 * units now granted, in a fixed order. A token nothing recognises is kept as
 * written through every edit.
 *
 * Armour is a ladder: a rung sets the ceiling, the ceiling clears it. Styles
 * toggle. The shield is the Weapon & Shield style, not an armour rung.
 *
 * A character whose class states no training has no effect to edit; the first
 * hand edit creates one, stamped `fromClass: "manual"`, which applying a class
 * later replaces like any training it wrote. A character bound to a class that
 * states training and holding none of it, or only a hand-made one, reads that
 * class as what it prints (`trainingClassItem`), so the panel marks what
 * differs and its reset writes the class's training.
 */
import { MODULE_ID, FLAG_CLASSES, FLAG_FROM_CLASS, LANG_PREFIX } from "./constants.mjs";
import { SLOT_VOCAB, weaponTokenClasses, abilityContributions } from "../lib/proficiency-strip.mjs";
import { appliedEffects } from "../lib/effect-scan.mjs";
import { docOf, unset } from "../lib/util.mjs";
import { coveredUnits, grantTokens, shortcutUnits, toggledGrant, toggledUnits } from "../equipment/training-view.mjs";
import { bridgeContributions } from "../equipment/abilities-bridge.mjs";
import { pathTrainingChanges, actorPaths } from "./paths.mjs";
import { syncClassTraining } from "./apply.mjs";
import { rowsSettled } from "../equipment/weapon-rows.mjs";
import { TRAINING_KEYS as KEY, trainingOf, withTraining, classTrainingData, classTrainingEffect, trainingIsBlank } from "./training-logic.mjs";

/** The stamp a hand-made training effect carries instead of a class uuid. */
export const MANUAL_TRAINING = "manual";

const norm = (s) => String(s ?? "").toLowerCase().replaceAll(/[^a-z]/g, "");

/** Every module-managed training effect on an actor: the class's, and a path option's. */
export function trainingEffects(actor) {
  return (actor?.effects ?? []).filter((e) => e.getFlag?.(MODULE_ID, FLAG_FROM_CLASS));
}

/** The first module-managed training effect on an actor, or null. */
export const trainingEffect = (actor) => trainingEffects(actor)[0] ?? null;

/** The raw value of one slot group's change, or "" when the effect grants none. */
function rawValue(effect, group) {
  return String((effect?.changes ?? []).find((c) => c.key === KEY[group])?.value ?? "");
}

/** The effect an edit of `group` targets: the one already carrying the change, else the first. */
function targetEffect(actor, group) {
  const mine = trainingEffects(actor);
  return mine.find((e) => (e.changes ?? []).some((c) => c.key === KEY[group])) ?? mine[0] ?? null;
}

/**
 * Which slot keys of a group this effect grants, at class granularity (what the
 * system sheet's injected section draws as chips).
 *
 * Weapons are read through `weaponTokenClasses`. Armour is a ladder: the stored
 * value is the heaviest rung allowed, so every rung at or below it reads as
 * granted.
 * @returns {Set<string>} normalised slot keys (`SLOT_VOCAB[group][].key`)
 */
export function grantedKeys(effect, group) {
  const value = rawValue(effect, group);
  const slots = SLOT_VOCAB[group] ?? [];
  if (group === "armour") {
    const rank = slots.findIndex((s) => s.key === norm(value));
    return new Set(rank === -1 ? [] : slots.slice(0, rank + 1).map((s) => s.key));
  }
  if (group === "weapons") return new Set(grantTokens(value).flatMap((t) => weaponTokenClasses(t)));
  const tokens = value.split(",").map(norm).filter(Boolean);
  return new Set(tokens.filter((t) => slots.some((s) => s.key === t)));
}

/** Write one slot group's change, dropping the change entirely when empty. */
function withGroup(effect, group, value) {
  const changes = (effect.changes ?? []).map((c) => ({ ...c }));
  const at = changes.findIndex((c) => c.key === KEY[group]);
  if (!value) {
    if (at !== -1) changes.splice(at, 1);
    return changes;
  }
  if (at !== -1) changes[at].value = value;
  // v14 names a change by its string `type`; the numeric `mode` is a shim
  // whose setter would turn a string into NaN.
  else changes.push({ key: KEY[group], type: "add", value, priority: 20 });
  return changes;
}

/**
 * The training effect a hand edit writes into, created when the actor has
 * none. A class applied later deletes it with everything else it stamped.
 */
export async function ensureTrainingEffect(actor) {
  const have = trainingEffect(actor);
  if (have) return have;
  const [made] = await actor.createEmbeddedDocuments("ActiveEffect", [
    {
      name: game.i18n.localize(`${LANG_PREFIX}.training.manual`),
      img: "icons/svg/upgrade.svg",
      changes: [],
      transfer: false,
      disabled: false,
      flags: { [MODULE_ID]: { [FLAG_FROM_CLASS]: MANUAL_TRAINING } },
    },
  ]);
  return made ?? null;
}

/**
 * Toggle one slot of the class training on or off.
 *
 * Weapons take any grant token (a weapon key, a category, `melee:<size>`,
 * `missile:all`, `all`): on adds every unit the token covers, off removes them,
 * and the grant is rewritten canonically. Armour is a ladder: a rung sets the
 * ceiling, and the rung already the ceiling clears the grant. `shield` is the
 * Weapon & Shield style.
 *
 * @param {Actor} actor
 * @param {"styles"|"weapons"|"armour"} group
 * @param {string} key a slot key or, for weapons, any grant token
 * @param {{create?: boolean, on?: boolean|null}} [options] `create` the effect
 *   when the actor has none; `on` forces the direction of a weapon toggle
 * @returns {Promise<boolean>} whether anything was written
 */
export async function toggleTraining(actor, group, key, { create = false, on = null } = {}) {
  if (group === "armour" && key === "shield") return toggleTraining(actor, "styles", "weaponshield", { create });
  if (!SLOT_VOCAB[group]) return false;
  await rowsSettled();
  let effect = targetEffect(actor, group);
  if (!effect && create) effect = await ensureTrainingEffect(actor);
  if (!effect) return false;
  const slots = SLOT_VOCAB[group];

  let value;
  if (group === "weapons") {
    value = toggledGrant(rawValue(effect, "weapons"), key, on);
    if (value == null) return false;
  } else {
    const slot = slots.find((s) => s.key === key);
    if (!slot) return false;
    if (group === "armour") {
      const current = norm(rawValue(effect, "armour"));
      value = current === key ? "" : slot.token;
    } else {
      const granted = grantedKeys(effect, group);
      if (granted.has(key)) granted.delete(key);
      else granted.add(key);
      // Emit in vocabulary order, so a hand-read of the effect is stable.
      value = slots.filter((s) => granted.has(s.key)).map((s) => s.token ?? s.key).join(",");
    }
  }
  await effect.update({ changes: withGroup(effect, group, value) });
  return true;
}

/**
 * Press one of the printed-group shortcuts: on adds every unit it resolves to,
 * off removes them, and the weapons grant is rewritten canonically
 * (`toggleTraining`). Left to decide, a shortcut whose units are all covered
 * goes off and any other goes on.
 *
 * @param {Actor} actor
 * @param {string} id a shortcut id (`training-view.mjs` `shortcuts`)
 * @param {{create?: boolean, on?: boolean|null}} [options] as `toggleTraining`
 * @returns {Promise<boolean>} whether anything was written
 */
export async function toggleTrainingShortcut(actor, id, { create = false, on = null } = {}) {
  await rowsSettled();
  const units = shortcutUnits(id);
  if (!units.length) return false;
  let effect = targetEffect(actor, "weapons");
  if (!effect && create) effect = await ensureTrainingEffect(actor);
  if (!effect) return false;
  const value = toggledUnits(rawValue(effect, "weapons"), units, on);
  if (value == null) return false;
  await effect.update({ changes: withGroup(effect, "weapons", value) });
  return true;
}

/**
 * The weapons grant the editor rewrites, as tokens: the CSV of the effect a
 * press writes into (`toggleTraining`, `toggleTrainingShortcut`), empty where
 * the actor has none.
 */
export const editedWeaponTokens = (actor) => grantTokens(rawValue(targetEffect(actor, "weapons"), "weapons"));

/** Does the actor have a class training effect to edit at all? */
export const hasTraining = (actor) => trainingEffect(actor) !== null;

/** The uuid of the class a training effect was copied from, or null (a hand-made one). */
function trainingClassUuid(actor) {
  const uuid = trainingEffect(actor)?.getFlag?.(MODULE_ID, FLAG_FROM_CLASS);
  return !uuid || uuid === MANUAL_TRAINING ? null : uuid;
}

/**
 * The class the character is bound to, standing in where it holds no training
 * a class stamped (none at all, or only a hand-made one): bound while its class
 * stated none, or before its book's import wrote any. Only a class that states
 * training now stands in, so a class stating none still leaves the character
 * unrestricted and its hand training unmarked.
 */
const boundClassUuid = (actor) => (trainingClassUuid(actor) ? null : actor?.getFlag?.(MODULE_ID, FLAG_CLASSES)?.uuid || null);

/** Does `classItem` state any training for `actor`: its own effect, or a chosen path option's? */
const statesTraining = (classItem, actor) =>
  Array.from(classItem.effects ?? []).some((e) => (e.changes ?? []).length) || pathTrainingChanges(classItem.system, actorPaths(actor)).length > 0;

/** A class document of this module; a pack's index row (no `effects`, no `system`) is none. */
const classDocument = (item) => (item?.type === `${MODULE_ID}.class` && typeof item.documentName === "string" ? item : null);

/** `item` where it is a class document, and, standing in for an unstamped character (`bound`), states training. */
const trainingSource = (item, actor, bound) => {
  const classItem = classDocument(item);
  return classItem && (!bound || statesTraining(classItem, actor)) ? classItem : null;
};

/**
 * The class document a training effect was copied from, else the bound class
 * that stands in (`boundClassUuid`), or null (a hand-made training with no
 * class standing in, a class since deleted, or a class its pack has let go:
 * `fromUuidSync` answers an index row then, which carries no effects). A write
 * reads `trainingClassItemAsync`. A bound class stands in only where it
 * states training, unless `stated` is false.
 */
export function trainingClassItem(actor, { stated = true } = {}) {
  const bound = boundClassUuid(actor);
  const uuid = trainingClassUuid(actor) ?? bound;
  return uuid ? trainingSource(docOf(uuid), actor, Boolean(bound) && stated) : null;
}

/**
 * Whether the character is bound to a class that can be read and holds no class-stamped training.
 * @param {object} actor
 * @returns {boolean}
 */
export const hasBoundClass = (actor) => Boolean(boundClassUuid(actor)) && trainingClassItem(actor, { stated: false }) !== null;

/** `trainingClassItem` for a caller that can wait: the class is loaded back into its pack first. */
export async function trainingClassItemAsync(actor) {
  const bound = boundClassUuid(actor);
  const uuid = trainingClassUuid(actor) ?? bound;
  if (!uuid) return null;
  try {
    return trainingSource(await fromUuid(uuid), actor, Boolean(bound));
  } catch {
    return null;
  }
}

/**
 * Put the class's printed training back by re-applying the training alone,
 * which replaces every effect this module stamped. False when there is no class
 * document to read it from, and nothing is written then.
 */
export async function resetTraining(actor) {
  await rowsSettled();
  const classItem = await trainingClassItemAsync(actor);
  if (!classItem) return false;
  await syncClassTraining(actor, classItem);
  return true;
}

/** The class this training was copied from, for a section's subtitle. */
export function trainingSourceName(actor) {
  const uuid = trainingEffect(actor)?.getFlag?.(MODULE_ID, FLAG_FROM_CLASS);
  if (!uuid) return "";
  if (uuid === MANUAL_TRAINING) return game.i18n.localize(`${LANG_PREFIX}.training.manual`);
  return actor?.system?.details?.class || game.i18n.localize("ACKS.details.class");
}

/* -------------------------------------------- */
/*  Provenance                                   */
/* -------------------------------------------- */

/** Change keys read for provenance, by slot group; `armorTraining` is a count of rungs, not a rung. */
const DOMAIN_KEYS = Object.freeze({
  weapons: [`flags.${MODULE_ID}.weaponProf`, `flags.${MODULE_ID}.martialWeapons`],
  armour: [`flags.${MODULE_ID}.armourProficiency`, `flags.${MODULE_ID}.armorTraining`],
  styles: [`flags.${MODULE_ID}.styleProficient`],
});
const BRIDGE_DOMAINS = Object.freeze({ weapons: ["weaponProf", "martialWeapons"], armour: ["armourProficiency", "armorTraining"], styles: ["styleProficient"] });
const ACTOR_FLAG = Object.freeze({ weapons: "weaponProficiency", armour: "armorMax", styles: "styles" });

const csvTokens = (v) => (Array.isArray(v) ? v.map(String) : String(v ?? "").split(",")).map((s) => s.trim()).filter(Boolean);

/**
 * Where each piece of the character's training comes from — one contribution
 * per source per group, tokens as written:
 *   class    the class's own training effect (or a path option's)
 *   effect   any other effect carrying a training change (an item's, a hand's)
 *   ability  an ability item read through the abilities model
 *   flag     the actor's own profile flag (the Configure Proficiencies macro)
 * Explains only; the lit state is the profile's own answer.
 * @returns {{weapons: object[], armour: object[], styles: object[]}}
 */
export function trainingProvenance(actor) {
  const out = { weapons: [], armour: [], styles: [] };
  if (!actor) return out;
  for (const effect of appliedEffects(actor)) {
    if (effect.disabled) continue;
    const fromClass = Boolean(effect.getFlag?.(MODULE_ID, FLAG_FROM_CLASS));
    for (const [group, keys] of Object.entries(DOMAIN_KEYS)) {
      const tokens = (effect.changes ?? []).filter((c) => keys.includes(c.key)).flatMap((c) => csvTokens(c.value));
      if (tokens.length) out[group].push({ source: fromClass ? "class" : "effect", name: effect.name ?? "", tokens });
    }
  }
  for (const c of abilityContributions(actor)) {
    const group = c.category === "fightingStyle" ? "styles" : c.category === "weaponProficiency" ? "weapons" : c.category === "armorProficiency" ? "armour" : null;
    if (group && c.tokens.length) out[group].push({ source: "ability", name: c.name, tokens: c.tokens });
  }
  let bridged = null;
  try {
    bridged = bridgeContributions(actor);
  } catch {
    bridged = null;
  }
  for (const [group, domains] of Object.entries(BRIDGE_DOMAINS)) {
    for (const domain of domains) {
      for (const [name, tokens] of bridged?.origins?.get(domain) ?? []) {
        if (tokens.size) out[group].push({ source: "ability", name, tokens: [...tokens] });
      }
    }
  }
  for (const [group, flag] of Object.entries(ACTOR_FLAG)) {
    const v = actor.getFlag?.(MODULE_ID, flag);
    const tokens = csvTokens(v);
    if (tokens.length) out[group].push({ source: "flag", name: "", tokens });
  }
  return out;
}

/**
 * What the class prints: the training its document states plus the chosen
 * path options', as token lists per group; null when the class document cannot
 * be found (a hand-made training, a deleted class).
 * @returns {{weapons: string[], armour: string, styles: string[]}|null}
 */
export function printedTraining(actor) {
  const classItem = trainingClassItem(actor);
  if (!classItem) return null;
  // A document's `effects` is an EmbeddedCollection — iterable, with `map`
  // and `filter`, but no `flatMap`; spread it to an array before reading.
  return trainingOf([
    ...Array.from(classItem.effects ?? []).flatMap((e) => e.changes ?? []),
    ...pathTrainingChanges(classItem.system, actorPaths(actor)),
  ]);
}

/** The class effects' own grant per group, the same shape as `printedTraining`. */
export function classTraining(actor) {
  return trainingOf(trainingEffects(actor).flatMap((e) => e.changes ?? []));
}

/**
 * Write `training` onto the class document as its training effect: the effect
 * already carrying a training change is rewritten in place (its other changes
 * kept), a class with none gets one, and a training blank in every group
 * deletes it. Characters are untouched until the class is applied
 * (`syncClassTraining`).
 * @param {Item|null} classItem
 * @param {{weapons?: string[] | string, armour?: string, styles?: string[] | string}} training
 * @returns {Promise<"created"|"updated"|"deleted"|null>} what was written; null when nothing changed
 */
export async function setClassTraining(classItem, training) {
  if (!classItem) return null;
  const have = classTrainingEffect(classItem);
  if (trainingIsBlank(training)) {
    if (!have) return null;
    await have.delete();
    return "deleted";
  }
  if (have) {
    // A Judge's edit is theirs: the importer's `minted` stamp comes off, so an
    // Update Classes or a repair rebuilds every minted effect and leaves this one.
    await have.update({ changes: withTraining(have.changes ?? [], training), [`flags.${MODULE_ID}.minted`]: unset() });
    return "updated";
  }
  await classItem.createEmbeddedDocuments("ActiveEffect", [
    classTrainingData(game.i18n.format(`${LANG_PREFIX}.training.classEffect`, { class: classItem.name }), training),
  ]);
  return "created";
}

/**
 * Which slots differ between what the class effect holds and what the class
 * prints — the badge. Empty sets when nothing is printed to compare against.
 * @returns {{weapons: Set<string>, armour: Set<string>, styles: Set<string>, known: boolean}}
 */
export function editedSlots(actor) {
  const printed = printedTraining(actor);
  const empty = { weapons: new Set(), armour: new Set(), styles: new Set(), known: false };
  if (!printed) return empty;
  const now = classTraining(actor);
  const diff = (a, b) => new Set([...a].filter((x) => !b.has(x)).concat([...b].filter((x) => !a.has(x))));
  const weapons = diff(coveredUnits(now.weapons).units, coveredUnits(printed.weapons).units);
  const rung = (v) => SLOT_VOCAB.armour.findIndex((s) => s.key === norm(v));
  const [lo, hi] = [rung(now.armour), rung(printed.armour)].sort((x, y) => x - y);
  const armour = new Set(SLOT_VOCAB.armour.slice(lo + 1, hi + 1).map((s) => s.key));
  const styles = diff(new Set(now.styles.map(norm)), new Set(printed.styles.map(norm)));
  return { weapons, armour, styles, known: true };
}
