/* global foundry */
/**
 * AbilityExtras — the extended effect model the core ACKS `ability` item does
 * not carry. Stored at `item.flags["acks-extras"].extras` (NOT a document
 * sub-type): the core ability item keeps owning name, description,
 * proficiencytype, roll/rollType/rollTarget, requirements and save; this adds
 * the structured, level-aware EFFECTS plus the classification meta the books
 * express (general flag, repeatable, custom-power cost, prerequisites, choice
 * branches, deprecation).
 *
 * Built from the lib subsystem's field-builders, so the effect vocabulary is
 * one definition across every feature.
 */
import { MODULE_ID, FLAG_EXTRAS } from "./constants.mjs";
import { num, str, bool, choice, refList, effectsField, defensesField, rollsField } from "../lib/fields.mjs";
import { ABILITY_CATEGORIES, CONVERSION_STATUS, namedPicks } from "../lib/vocab.mjs";

/**
 * Typed capabilities as tokens: a token stands, and a plain name becomes its keyword.
 * @param {string} typed names or tokens, separated by commas
 * @returns {string[]}
 */
const capabilityTokens = (typed) => typed.split(",").map((s) => s.trim()).filter(Boolean).map((s) => (/^[a-z]+[:.]/u.test(s) ? s : `kw:${s.toLowerCase().replaceAll(/[^a-z0-9]/gu, "")}`));

/** The data model for the extras stored on an ability item's `acks-extras` flag. */
export default class AbilityExtras extends foundry.abstract.DataModel {
  static defineSchema() {
    const { SchemaField, ArrayField } = foundry.data.fields;
    return {
      // --- Classification (intrinsic; NEVER which class/monster owns it) ---
      // Blank until something that read the item says what it is: an ability
      // nobody classified is unknown, never a proficiency by default.
      category: choice(ABILITY_CATEGORIES),
      general: bool(), // the "(G)" general-proficiency marker
      repeatable: bool(), // "may be selected multiple times"
      // How many times this character has taken it, as recorded on this item.
      // A count, not a rank: rankOf() reads rank by counting same-named copies
      // (the convention chargen writes), and nothing reads this field as one.
      qty: num({ integer: true, initial: 1, min: 1 }),
      // What each take selected, for abilities where a take is a choice (a
      // weapon group, a fighting style, a craft): one string per take,
      // order-aligned with the count; rank-scaled abilities leave it empty.
      // Free text — consumers fold case and punctuation and match against their
      // own vocabularies, reading through selectionsOf(), never item names.
      // Stored only on a character's copy, never on the definition.
      selections: new ArrayField(str()),
      powerValue: num(), // custom-power cost; powers only
      deprecated: bool(), // "removed from ACKS II" — still ingested, just flagged
      replacedBy: str(), // what supersedes it (a def id), so references can redirect
      // Set when the ability is carried over from the game's previous edition: `deleted`
      // (removed on purpose) reads as a caution, `absent` (merely omitted) as
      // info, `renamed` as a note. All three are surfaced.
      conversionStatus: choice(CONVERSION_STATUS),
      conversionFrom: str(), // the name before conversion — what the previous edition called it
      // The def id of the entry whose text this alias shares. An alias is a real
      // ability item (pickable, grantable, shown), not a redirect, and does not
      // stack with its target.
      aliasOf: str(),
      // Capability tokens (`kw:<slug>`) this ability provides. A prerequisite
      // written against a capability is met by any ability providing it; two
      // abilities providing one capability do not stack.
      provides: refList(),
      requires: str(), // prerequisite marker (detail lives in the lazy description)
      // Set while the mechanics below are a machine draft — classified by a
      // generic scan, not yet read against the page. The sheet flags them and
      // the printed text governs until the cookbook entry is audited.
      unaudited: bool(),
      // Which reader produced `effects`: "recipe" (a register extraction, read
      // against the page) or "scan" (the vocabulary scan), stamped by the
      // importer; blank on an item the importer did not write. Applied
      // modifiers from a scan are marked unverified on every surface that
      // shows them.
      effectsFrom: str(),
      // --- A pick-one branch (Combat Trickery maneuver, Elementalism element…) ---
      choice: new SchemaField({
        prompt: str(),
        options: new ArrayField(new SchemaField({ label: str(), ref: str() })),
      }),
      // --- The rolls this ability offers ---
      // Every throw the ability offers; core's single roll/rollTarget holds one.
      // Read through rollsOf(), written through writeRolls().
      rolls: rollsField(),
      // The KEY of the throw a bare roll reaches (the row's icon, the chat
      // card's Roll button, `item.use()`, a hotbar macro). Blank, or naming a
      // deleted throw, reads as the first. Per item, not per definition.
      defaultRoll: str(),
      // --- The structured, level-aware effects (the lib effect vocabulary) ---
      effects: effectsField(),
      // --- Immunities / resistances / susceptibilities (mostly monster abilities) ---
      defenses: defensesField(),
    };
  }

  /* -------------------------------------------- */

  /** Build from an item's stored flag (lenient: never throws on stale data). */
  static fromItem(item) {
    const raw = item?.getFlag(MODULE_ID, FLAG_EXTRAS) ?? {};
    try {
      return AbilityExtras.fromSource(foundry.utils.deepClone(raw), { strict: false });
    } catch (error) {
      console.warn(`${MODULE_ID} | could not parse ability extras; using defaults`, error);
      return new AbilityExtras({});
    }
  }

  /**
   * Normalize raw form/flag input into a complete, cleaned extras object: the
   * schema's array fields cast index-keyed objects, and the whole thing runs
   * through it (defaults + coercion, null-safe).
   */
  static normalize(raw) {
    /** @type {Record<string, unknown>} */
    const data = foundry.utils.deepClone(raw ?? {});
    // The sheet edits selections as one comma-separated line.
    if (typeof data.selections === "string") {
      data.selections = data.selections.split(",").map((s) => s.trim()).filter(Boolean);
    }
    // A capability typed as a name is stored as its token.
    if (typeof data.provides === "string") {
      data.provides = capabilityTokens(data.provides);
    }
    return AbilityExtras.fromSource(data, { strict: false }).toObject();
  }
}

/**
 * The stored flag object on an item, read straight off its source, or `null`
 * when the item carries no readable `flags` (a caller then builds the model).
 * @param {Item} item
 * @returns {object|null|undefined} undefined when the flag is absent
 */
function rawExtras(item) {
  const flags = item?.flags;
  if (!flags || typeof flags !== "object") return null;
  const raw = flags[MODULE_ID]?.[FLAG_EXTRAS];
  return raw === undefined || (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw : null;
}

/**
 * The category an ability item records, as `AbilityExtras.fromItem(item).category`
 * answers it. A stored key of the category vocabulary, or none at all, is read
 * straight off the flag (the model's cleaning leaves both as they are, and a
 * missing one is the blank default); anything else builds the model and takes
 * what it makes of it. A collector asks this once per ability per pass, so the
 * common case never clones the flag and builds the whole model.
 * @param {Item} item
 * @returns {string} "" when none
 */
export function categoryOf(item) {
  const raw = rawExtras(item);
  if (raw !== null) {
    const stored = raw?.category;
    if (stored === undefined || stored === "" || (typeof stored === "string" && Object.hasOwn(ABILITY_CATEGORIES, stored))) {
      return stored ?? "";
    }
  }
  return AbilityExtras.fromItem(item).category;
}

/**
 * The picks STORED on an ability copy: its `selections` array, trimmed, with
 * blanks dropped. What a sheet shows and saves, since a name is never a store.
 * An absent array, or one of strings, is read off the flag (the model's
 * cleaning leaves strings as they are); any other shape builds the model.
 * @param {Item} item
 * @returns {string[]} [] when none are stored
 */
export function storedSelections(item) {
  const raw = rawExtras(item);
  if (raw !== null) {
    const stored = raw?.selections;
    if (stored === undefined) return [];
    if (Array.isArray(stored) && stored.every((s) => typeof s === "string")) return stored.map((s) => s.trim()).filter(Boolean);
  }
  return (AbilityExtras.fromItem(item).selections ?? []).map((s) => String(s).trim()).filter(Boolean);
}

/**
 * The picks recorded on a character's copy of an ability — the only supported
 * way to READ them. Prefers the stored `selections` array; absent that, reads
 * the "(X)" suffix on the item name where X names an entry of the ability's own
 * vocabulary (`namedPicks`), so no consumer parses item names itself. Read at
 * use only: nothing here writes the result back.
 * @param {Item} item
 * @returns {string[]} trimmed, non-empty picks; [] when none are recorded
 */
export function selectionsOf(item) {
  const stored = storedSelections(item);
  if (stored.length) return stored;
  return namedPicks(item, categoryOf(item));
}
