/**
 * The monster sheet's enumerations: type, size, intelligence, save-as class,
 * treasure type, age category, trained role, young type, interval unit,
 * ability score and special-ability category (MM ch. 1 Monster Overview,
 * Monster Creation and Monster Rules).
 *
 * PURE DATA, with no `foundry` references, so the runtime (data model and
 * sheet) and the Node tooling import it alike.
 *
 * Each enumeration is a plain object keyed by the stored value; the value
 * carries a `label`, its word in `lang/en.json`. A row holds no printed figure:
 * sizes, rates and modifiers arrive through the importer from the Judge's own
 * copy. `choicesOf()` derives the `{ key: label }`
 * map that DataModel `choices` and `<select>` builders use.
 */

// Enums shared across the features (damage, natural-weapon, vision, sense and
// movement types, alignment) and the `choicesOf` helper live in lib and are
// re-exported here. `USAGE` is lib's `SPELL_LIKE_FREQ`. Monster-specific enums
// stay below.
export {
  choicesOf,
  DAMAGE_TYPES,
  NATURAL_WEAPONS,
  VISION_TYPES,
  SENSE_TYPES,
  MOVEMENT_TYPES,
  ALIGNMENTS,
  EFFECT_KEYS,
  CONDITION_KEYS,
  SPELL_LIKE_FREQ as USAGE,
} from "../lib/vocab.mjs";
import { worded } from "../lib/words.mjs";

/* -------------------------------------------- */
/*  Type, size, alignment, intelligence         */
/* -------------------------------------------- */

/** Monster types (MM Overview p.9; Creation Monster Type table p.389). */
export const MONSTER_TYPES = worded("ACKS-MONSTERS.enum.monsterType.", {
  animal: {},
  beastman: {},
  construct: {},
  enchanted: {},
  giant: {},
  humanoid: {},
  incarnation: {},
  monstrosity: {},
  ooze: {},
  plant: {},
  undead: {},
  vermin: {},
});

/**
 * Size categories (MM Overview p.11; Creation Mass & Size table p.390), in
 * ascending order. The frontage each occupies on a battle grid is imported
 * (`sizes.mjs`), never held here.
 */
export const SIZES = worded("ACKS-MONSTERS.enum.size.", {
  small: {},
  man: { names: ["man-sized"] },
  large: {},
  huge: {},
  gigantic: {},
  colossal: {},
});

/** Degree of intelligence (Creation p.396). */
export const INTELLIGENCE = worded("ACKS-MONSTERS.enum.intelligence.", {
  mindless: {},
  bestial: {},
  semiSapient: {},
  sapient: {},
});

/* -------------------------------------------- */
/*  Saves, treasure, ages                       */
/* -------------------------------------------- */

/** Save-as class progressions (MM Rules; abbreviations MM Overview p.12). */
export const SAVE_CLASSES = worded("ACKS-MONSTERS.enum.saveClass.", {
  fighter: { abbr: "F" },
  crusader: { abbr: "C" },
  mage: { abbr: "M" },
  thief: { abbr: "T" },
  dwarvenVaultguard: { abbr: "D", also: "DV" },
  dwarvenCraftpriest: { abbr: "DC" },
  elvenSpellsword: { abbr: "E", also: "ES" },
  elvenNightblade: { abbr: "EN" },
  venturer: { abbr: "V" },
  // The class item the register numbers 21; the world's copy carries its printed name.
  class21: { abbr: "Z" },
});

/** The lettered treasure types, A to R (MM p. 15). */
export const TREASURE_LETTERS = Object.fromEntries("ABCDEFGHIJKLMNOPQR".split("").map((letter) => [letter, { label: letter, letter }]));

/** Treasure types A–R plus "none" (MM Overview p.15; Creation p.400). */
export const TREASURE_TYPES = {
  ...worded("ACKS-MONSTERS.enum.treasureType.", {
    none: {},
  }),
  ...TREASURE_LETTERS,
};

/** Age categories that make up a lifespan (MM Overview p.14; Creation p.399). */
export const AGE_CATEGORIES = worded("ACKS-MONSTERS.enum.ageCategory.", {
  baby: {},
  juvenile: {},
  adolescent: {},
  adult: {},
  middleAged: {},
  old: {},
  ancient: {},
  maximum: {},
});

/**
 * What an encounter recipe part is made of (`extras.encounter.recipe`): the
 * unit's own bodies, the unit a body count is made of, a leader, young or
 * dependants of the bodies, guards, captives, a caster, and a mount or a beast
 * (a part of these two names its creature by `source.uuid`, its figures read
 * from that creature's own entry). The importer (`importer/ecology-recipe.mjs`)
 * writes every role here except `young`, `mount` and `beast`, which a Judge
 * adds; the vocabulary is shared by the data model, the reader and the recipe
 * editor.
 */
export const RECIPE_ROLES = worded("ACKS-MONSTERS.recipe.role.", {
  body: {},
  unit: {},
  leader: {},
  young: {},
  dependant: {},
  guard: {},
  captive: {},
  caster: {},
  mount: {},
  beast: {},
});

/**
 * The `count.ratioOf` word that names every body of a unit, whatever kind each
 * took: what a count of "the creature's own kind" is a share or a block count of.
 */
export const RECIPE_BODIES = "bodies";

/** Where a recipe part's figures were read from: the creature's own page, or a printed table. */
export const RECIPE_BASES = { page: {}, table: {} };

/** The state of the unit a recipe part applies to: met wandering, or in its lair. */
export const RECIPE_STATES = { wandering: {}, lair: {} };

/** The place a recipe part applies in: the dungeon or the wilderness line of the stat block. */
export const RECIPE_PLACES = { dungeon: {}, wilderness: {} };

/** How a recipe share rounds, as the page prints it. */
export const RECIPE_ROUNDS = { up: {}, down: {} };

/** Roles a tamed monster can be trained for (MM Overview p.14). */
export const TRAINED_ROLES = worded("ACKS-MONSTERS.enum.trainedRole.", {
  guard: {},
  warMount: {},
  mount: {},
  workbeast: {},
  hunter: {},
  herald: {},
  other: {},
});

/** Reproduction offspring kinds. */
export const YOUNG_TYPES = worded("ACKS-MONSTERS.enum.youngType.", {
  egg: {},
  infant: {},
  juvenile: {},
  live: {},
  litter: {},
  spawn: {},
});

/** Time units for reproduction intervals & the like. */
export const INTERVAL_UNITS = worded("ACKS-MONSTERS.enum.intervalUnit.", {
  day: {},
  week: {},
  month: {},
  season: {},
  year: {},
  century: {},
  lifetime: {},
});

/* -------------------------------------------- */
/*  Ability scores                              */
/* -------------------------------------------- */

/**
 * Monster attribute keys (MM Rules p.349; the default score is
 * `lib/load-rule.mjs` `defaultScore`): lib's `ATTRIBUTES`, labelled by the
 * system's own short names.
 */
export { ATTRIBUTES as ABILITY_SCORES } from "../lib/vocab.mjs";

/* -------------------------------------------- */
/*  Special abilities (Creation table pp.393-4; */
/*  Overview glossary pp.16-21)                 */
/* -------------------------------------------- */

/** Special-ability categories used to tag `ability` items. */
export const SPECIAL_ABILITIES = worded("ACKS-MONSTERS.enum.specialAbility.", {
  acid: {},
  aura: {},
  berserk: {},
  bonusAttack: {},
  breathWeapon: {},
  charge: {},
  classPowers: {},
  damageImmunity: {},
  damageResistance: {},
  disease: {},
  diveAttack: {},
  dreadful: {},
  effectImmunity: {},
  effectResistance: {},
  enervation: {},
  enslave: {},
  flying: {},
  gazeAttack: {},
  grabRestrain: {},
  horrific: {},
  hug: {},
  immunity: {},
  incorporeal: {},
  infectious: {},
  invisibility: {},
  lightningReflexes: {},
  magicResistance: {},
  ongoingDamage: {},
  paralysis: {},
  petrification: {},
  poison: {},
  regeneration: {},
  resistance: {},
  specialSenses: {},
  spellcasting: {},
  spellLike: {},
  stealth: {},
  susceptibility: {},
  swallowAttack: {},
  swift: {},
  terrifying: {},
  toppleAndFling: {},
  tough: {},
  trample: {},
  triggeredAttack: {},
  viciousAttack: {},
  unusual: {},
});
