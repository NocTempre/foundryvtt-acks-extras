/**
 * Shared identifiers for the classes subsystem. The Item sub-type key, the
 * actor flag that binds a character to a class document, and the ruledata
 * document ids the registry publishes are each named once, here.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { PROGRESSION_CLASSES } from "../lib/vocab.mjs";
import { worded } from "../lib/words.mjs";
export { MODULE_ID };
/** The root of this feature's lang keys. */
export const LANG_PREFIX = "ACKS-CLASSES";

/** The class Item sub-type (declared in module.json `documentTypes.Item`). */
export const CLASS_TYPE = `${MODULE_ID}.class`;

/**
 * The class record version a new class document starts at.
 */
export const CLASS_SCHEMA_VERSION = 1;

/**
 * The race Item sub-type — the racial-value ladder the builder spends and
 *  simple-mode classes bind by ref (declared in module.json alongside class).
 */
export const RACE_TYPE = `${MODULE_ID}.race`;

/** The magic type Item sub-type: a kind of magic the class builder may spend a value on. */
export const MAGIC_TYPE = `${MODULE_ID}.magicType`;

/** The spell progressions a magic type may run on (JJ p. 369). */
export const PROGRESSIONS = worded("ACKS-CLASSES.enum.progression.", { standard: {}, alternative: {}, improved: {} });

/** What a hand may say of a kind of research, over what a magic type's factors say of it. */
export const RESEARCH_CHOICES = worded("ACKS-CLASSES.enum.research.", { open: {}, closed: {} });

/**
 * Actor flag key under `flags["acks-extras"]`: `{ uuid, key, appliedLevel,
 * applied }` — which class document the character is bound to and the exact
 * field values the last apply wrote (the ledger the diff/confirm compares
 * against, so hand edits are recognized instead of silently clobbered).
 */
export const FLAG_CLASSES = "classes";

/**
 * Item flag key under `flags["acks-extras"]` naming what a document is a PART
 * of. A bundle or table carries `{classUuid, classKey, kind: "bundle"|"table",
 * band?}`; a shared part carries `{kind: "gear"|"ability"|"spell",
 * key}` and no class, a kit description the `base` and `cost` too. Written by template-packages.mjs, and read anywhere a
 * lookup must tell a minted part from the thing it was made from.
 */
export { FLAG_TEMPLATE_PART } from "../lib/constants.mjs";

/**
 * Bundle flag key under `flags["acks-extras"]`: `[{uuid, role}]`, the bold-cell
 * `role` each granted ability's printed entry carried. Core's bundle row has no
 * such field and drops unknown keys, so the roles ride the bundle's flags for
 * Detach to put back. Written by template-packages.mjs at build time only.
 */
export const FLAG_TEMPLATE_ROLES = "templateRoles";

/** World setting key: which version of an ACKS I class a name read from a sheet or an adventure is bound to. */
export const ACKS1_SETTING = "acks1Classes";

/**
 * The key suffix each version of an ACKS I class carries (`wizard-arb`,
 * `wizard-acks1`), by the value of `ACKS1_SETTING` that prefers it. A class with
 * no suffix is the plain book class, which a name reads ahead of both.
 */
export const ACKS1_EDITIONS = Object.freeze({ community: "arb", official: "acks1" });

/**
 * The chassis whose printed attack/save progressions other classes borrow:
 * the keys of `PROGRESSION_CLASSES` in lib/vocab.mjs, so the roll editor's `as`
 * picker and this registry speak the same tokens.
 */
export const CHASSIS_KEYS = Object.freeze(Object.keys(PROGRESSION_CLASSES));

/**
 * How a casting tradition's capacity is modeled; `vancian` is the RR slot
 * grid. See docs/classes/DECISIONS.md, "2026-08-05 — Casting is a typed
 * framework from the start".
 */
export const CASTING_KINDS = worded("ACKS-CLASSES.enum.castingKind.", {
  vancian: {},
  points: {},
  ritual: {},
  ceremonial: {},
  gnosis: {},
});

/**
 * Where a caster's repertoire comes from (RR prose, three shapes): an order's
 * fixed repertoire (crusader-style divine), a studious spell book (mage-style,
 * also the witch/craftpriest divine variant), slots + Intellect bonus (arcane
 * casters), or one born with the caster: slots + Charisma bonus (JJ p. 378).
 */
export const REPERTOIRE_KINDS = worded("ACKS-CLASSES.enum.repertoireKind.", {
  order: {},
  studious: {},
  arcaneInt: {},
  inherited: {},
});

/**
 * Flag under `flags["acks-extras"]` stamping a combat-training effect with the
 * class it was copied from. It is both how a re-apply finds exactly what a
 * previous apply wrote, and the marker that makes the effect module-managed
 * (lib/managed-effects.mjs) — so it is named once and read from both.
 */
export const FLAG_FROM_CLASS = "fromClass";

/**
 * Flag under `flags["acks-extras"]` marking an owned item as a pick the
 * character still owes rather than something they hold. Carries the offer that
 * minted it, so the chooser knows what may be picked and a second mint knows
 * not to ask twice.
 */
export const FLAG_PENDING_CHOICE = "pendingChoice";

/**
 * Flag under `flags["acks-extras"]` on the actor, listing offer keys already
 * settled. A redeemed placeholder is DELETED, so without this a re-apply would
 * mint it again the moment the item it became stopped looking like one.
 */
export const FLAG_REDEEMED_CHOICES = "redeemedChoices";
