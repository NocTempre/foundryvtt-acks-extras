/* global foundry */
/**
 * MonsterExtras — the extended, structured stat-block data that the core ACKS
 * `monster` schema does not carry. It is a standalone in-memory DataModel
 * persisted at `actor.flags["acks-extras"].extras`, NOT a document sub-type:
 * this lets us reuse the system's own `monster` actor (and its henchman /
 * hp / ac / saves / details fields) while still getting DataModel defaults,
 * `choices` validation, and — crucially — nullable numerics so that a blank
 * field is stored as `null` (unspecified) and is never confused with a real 0.
 *
 * Anything the core monster already stores (hp, ac, saves, details.morale,
 * details.xp, details.alignment, details.appearing, details.treasure,
 * retainer.*) is READ FROM `actor.system` and is deliberately absent here.
 */
import { MODULE_ID, FLAG_EXTRAS } from "./constants.mjs";
import {
  MONSTER_TYPES,
  AGE_CATEGORIES,
  SIZES,
  SAVE_CLASSES,
  TREASURE_LETTERS,
  INTELLIGENCE,
  YOUNG_TYPES,
  INTERVAL_UNITS,
  TRAINED_ROLES,
  DAMAGE_TYPES,
  RECIPE_ROLES,
  RECIPE_BASES,
  RECIPE_STATES,
  RECIPE_PLACES,
  RECIPE_ROUNDS,
} from "./config.mjs";
// Leaf field-builders and the movement / senses / vision shapes come from
// lib (one source across the features). num()/str()/choice() are
// nullable — a blank field means "unspecified", never a real 0. Monster-specific
// shapes (defenses, hd, mass, …) stay defined below with `fields`.
import {
  num,
  str,
  bool,
  html,
  choice,
  choiceSet,
  speedsField,
  sensesField,
  visionField,
  defensesField,
  wordList,
} from "../lib/fields.mjs";

const fields = foundry.data.fields;

/** The data model for a monster's extended stat block, stored in an actor flag. */
export default class MonsterExtras extends foundry.abstract.DataModel {
  static defineSchema() {
    const { SchemaField, ArrayField, DocumentUUIDField } = fields;

    const encSide = () =>
      new SchemaField({
        wandering: new SchemaField({ noun: str(), number: str(), unit: str() }),
        lair: new SchemaField({ noun: str(), number: str(), unit: str() }),
      });

    // One part of an encounter recipe (`importer/ecology-recipe.mjs` names the
    // fields). `source` and `count` are each one of several shapes, so every
    // member is optional and blank until its shape uses it. `origin` is
    // "register" on a part as the import wrote it and blank once a hand has
    // changed it, the mark a repair keeps a changed part by. `fixedHp` is a
    // hit-point figure every body of this part's stack takes in place of a roll,
    // typed by a Judge and never written by the import; null means the bodies roll.
    const recipePart = () =>
      new SchemaField({
        key: str(),
        origin: str(),
        label: str(),
        role: choice(RECIPE_ROLES),
        source: new SchemaField({ uuid: str(), templateCell: str(), stat: str(), name: str() }),
        count: new SchemaField({
          dice: str(),
          literal: num({ integer: true }),
          ratioOf: str(),
          percent: num(),
          round: choice(RECIPE_ROUNDS),
          perUnit: str(),
          forEvery: num({ integer: true, min: 1 }),
        }),
        chance: num(), // percent; null = always
        when: new SchemaField({ state: choice(RECIPE_STATES), place: choice(RECIPE_PLACES), units: wordList() }),
        branch: new SchemaField({ group: str(), band: str() }),
        moraleWhileAlive: num({ integer: true }),
        fixedHp: num({ integer: true, min: 1 }),
        cite: str(),
        basis: choice(RECIPE_BASES),
      });

    const hoardFields = () => ({ hoards: num({ min: 0 }), per: str(), note: str() });

    // One standing figure an organisation piece moved: the value written, the
    // base it came from and the troop's, the trait's and the gear's own part.
    const organisationFigure = () =>
      new SchemaField({ value: num({ integer: true }), base: num({ integer: true }), troop: num({ integer: true }), trait: num({ integer: true }), gear: num({ integer: true }) });
    // One row of an organisation table a creature was generated with: its key,
    // imported label and page, and the figures the row holds (read at generation).
    const organisationRow = () =>
      new SchemaField({ key: str(), label: str(), cite: str(), figures: new fields.AnyField({ required: false, nullable: true, initial: null, serializable: true }) });

    return {
      // --- Identity / classification ---
      types: choiceSet(MONSTER_TYPES),
      alignmentNote: str(), // what the page says beside the one alignment, e.g. the share of each
      subtype: str(), // open qualifier, e.g. "wild", "Demon"
      size: choice(SIZES),
      bodyForm: str(), // a key of the imported body-form table (`body-forms.mjs`); any stored key is kept
      age: choice(AGE_CATEGORIES), // blank for a grown creature
      mass: new SchemaField({ stone: num(), lbs: num() }),

      // --- Hit Dice rating (core hp.hd stays the roll formula). countMax lets
      //     variable-HD monsters store a range, e.g. a hydra's "5 to 12". ---
      hd: new SchemaField({
        count: num({ integer: false }),
        countMax: num({ integer: false }),
        bonus: num({ integer: true }),
        asterisks: num({ integer: true }),
        dieType: new fields.NumberField({ required: false, nullable: true, integer: true, initial: 8 }),
      }),

      // --- Saves-as class/level (live values reuse core system.saves.*).
      //     levelMax covers ranges like "F5 to F12". ---
      saveAs: new SchemaField({
        class: choice(SAVE_CLASSES),
        level: num({ integer: true }),
        levelMax: num({ integer: true }),
      }),

      // --- Defenses: immunities/resistances/susceptibilities, using lib's
      //     shared defensesField (same bands the ability model stores).
      //     `damage` is a set of damage types; text the closed sets cannot
      //     hold lands in each band's `note`. See docs/monsters/DECISIONS.md, "Defence
      //     bands adopt the shared shape; capacity answers once". ---
      defenses: defensesField(),

      // --- Spellcasting (repertoire uses core spell items + system.spells slots). ---
      spellcasting: new SchemaField({
        class: str(),
        level: num({ integer: true }),
        // The die a generated caster's level was rolled on ("1d6", "1d4+1").
        levelDie: str(),
        note: str(),
      }),

      // --- What an import worked a throw and a save row out from, so the
      //     sheet can name the parts (importer/leader-roles.mjs). A part
      //     holds the figure it wrote; the sheet names it only while the
      //     actor still carries that figure. ---
      derived: new SchemaField({
        throw: new SchemaField({
          value: num({ integer: true }),
          base: num({ integer: true }),
          baseHd: str(),
          hd: str(),
          rows: num({ integer: true }),
          cite: str(),
          missing: bool(false),
        }),
        saves: new SchemaField({
          level: num({ integer: true }),
          baseLevel: num({ integer: true }),
          baseHd: str(),
          hd: str(),
        }),
        // Where a leader's own figures came from: "printed" (its page) or
        // "axioms" (the leader procedure, with the parts it added).
        leader: new SchemaField({
          source: str(),
          cite: str(),
          rows: num({ integer: true }),
          baseHd: str(),
          baseAc: num({ integer: true }),
          acAdd: num({ integer: true }),
          baseDamage: num({ integer: true }),
          damageAdd: num({ integer: true }),
          carried: str(),
          hd: str(),
          ac: num({ integer: true }),
          damage: num({ integer: true }),
          // The armour words the leader table prints beside a grade's armour class.
          armour: str(),
          // A table grade's die as written onto its by-weapon attacks (empty where it was only recorded) and the grade row's label.
          die: str(),
          row: str(),
        }),
        // The special troop and tribal trait a template generated the creature
        // in (monsters/organisation.mjs `applyGeneratedOrganisation`): each
        // standing figure with the base it moved from and each source's part,
        // and the labels and pages the parts are named by.
        organisation: new SchemaField({
          troop: new SchemaField({ label: str(), cite: str() }),
          trait: new SchemaField({ label: str(), cite: str() }),
          // The equipment rows whose Armor Class part `ac.gear` holds, named in its hover.
          gear: new ArrayField(new SchemaField({ label: str(), cite: str() })),
          ac: organisationFigure(),
          attack: organisationFigure(),
          initiative: organisationFigure(),
          avoidSurprise: organisationFigure(),
          morale: organisationFigure(),
          damage: organisationFigure(),
        }),
        // An armour class a kit no page prints was worked out from at
        // generation (monsters/kits.mjs `kitArmourClass`): the troop row's or
        // the natural figure, and a leader's armour over its warrior's; `damage`
        // holds a leader's damage modifier worked out likewise (`kitDamage`).
        kit: new SchemaField({
          value: num({ integer: true }),
          base: num({ integer: true }),
          step: num({ integer: true }),
          from: str(),
          leaderAc: num({ integer: true }),
          memberAc: num({ integer: true }),
          troop: str(),
          label: str(),
          cite: str(),
          damage: new SchemaField({
            value: num({ integer: true }),
            base: num({ integer: true }),
            step: num({ integer: true }),
            leaderDamage: num({ integer: true }),
            memberDamage: num({ integer: true }),
            missing: bool(false),
          }),
        }),
        // Figures an import's picture read left unread (importer/unread-figures.mjs):
        // the actor path, the value the actor held there when created, and the
        // page reference. The sheet draws such a figure blank while the actor
        // still holds that value (monsters/unread-figures.mjs).
        unread: new ArrayField(
          new SchemaField({
            path: str(),
            held: new fields.AnyField({ required: false, nullable: true, initial: null, serializable: true }),
            cite: str(),
          }),
        ),
      }),

      // --- The troop kit a template generated the creature in
      //     (importer/kit-presets.mjs): the troop type, its own words, the
      //     figures its row printed and the row's citation. `ref` is the
      //     cookbook id of the kit's bundle on the library's Item shelf;
      //     `compute` marks a kit whose armour class was worked out at
      //     generation. ---
      kit: new SchemaField({
        troop: str(),
        label: str(),
        note: str(),
        role: str(),
        ac: num({ integer: true }),
        naturalAc: num({ integer: true }),
        memberAc: num({ integer: true }),
        memberDamage: num({ integer: true }),
        damage: num({ integer: true }),
        move: num({ integer: true }),
        morale: num({ integer: true }),
        cite: str(),
        ref: str(),
        compute: bool(false),
      }),

      // --- What the organisation axes recorded (importer/organisation-axes.mjs,
      //     monsters/organisation.mjs): the troop, trait and equipment rows
      //     with their figures, for the parts nothing applies yet; the leader
      //     grade; proficiency grants and misses; natural attacks. The cells
      //     mark `grade` and `naturalAttacks`, which generation reads. ---
      organisation: new SchemaField({
        grade: new SchemaField({ variant: str(), role: str(), label: str(), armour: str(), die: str(), cite: str() }),
        troop: organisationRow(),
        trait: organisationRow(),
        gear: new ArrayField(organisationRow()),
        proficiencies: new ArrayField(new SchemaField({ kind: str(), word: str(), ranks: num({ integer: true }), found: bool(false) })),
        natural: new SchemaField({ trait: str(), count: num({ integer: true }) }),
        naturalAttacks: new SchemaField({ variant: str(), trait: str() }),
      }),

      // --- Monster attributes (MM Rules p.349; a blank score stays blank, and
      //     the sheet shows the imported default as its placeholder) ---
      scores: new SchemaField({
        str: num({ integer: true }),
        int: num({ integer: true }),
        wis: num({ integer: true }),
        dex: num({ integer: true }),
        con: num({ integer: true }),
        cha: num({ integer: true }),
      }),

      // --- Multi-row speed table (lib speedsField: type / combat / run / hover) ---
      speeds: speedsField(),

      // --- Senses (lib visionField / sensesField) ---
      vision: visionField(),
      lightlessRange: num({ integer: true }),
      otherSenses: sensesField(),

      // --- Carrying ---
      load: new SchemaField({ normal: num(), capacity: num() }),

      // --- Combatant status (MM Rules p.352) ---
      noncombatant: bool(false),

      // --- Secondary characteristics (economic / military) ---
      secondary: new SchemaField({
        expeditionSpeed: num(),
        supplyCost: num(), // gp/week, may be fractional
        trainingMonths: num(),
        intelligence: choice(INTELLIGENCE),
        untrainable: bool(false),
        trainingModifier: num({ integer: true }),
        // The Max pair holds the high end of a rating printed as a range.
        battleRating: new SchemaField({ individual: num(), individualMax: num(), unit: num(), unitMax: num() }),
        lifespan: new SchemaField({
          baby: num(),
          juvenile: num(),
          adolescent: num(),
          adult: num(),
          middleAged: num(),
          old: num(),
          ancient: num(),
          maximum: num(),
        }),
        oviparous: bool(false),
        reproduction: new SchemaField({
          count: str(), // formula/qty, e.g. "1", "1d4"
          youngType: choice(YOUNG_TYPES),
          interval: num(),
          intervalUnit: choice(INTERVAL_UNITS),
        }),
        untrainedValue: new SchemaField({ adult: num(), juvenile: num(), baby: num() }),
        trainedValue: new ArrayField(
          new SchemaField({ role: choice(TRAINED_ROLES, { initial: "guard" }), value: num(), note: str() }),
        ),
      }),

      // --- Encounter characteristics (richer than core details.appearing) ---
      encounter: new SchemaField({
        lairChance: num({ integer: true }), // % ; 0 = never in lair (meaningful) vs null = unspecified
        dungeon: encSide(),
        wilderness: encSide(),
        recipe: new ArrayField(recipePart()), // what a group is made of; read at import, evaluated by the group generator
      }),

      // --- What the creature's treasure type (core details.treasure.type) is counted
      //     by: the hoards of it (0.5 = half a hoard), the group each is for and the
      //     words that say which creature or when; `others` are the types carried beside the first. ---
      treasure: new SchemaField({
        ...hoardFields(),
        others: new ArrayField(new SchemaField({ type: choice(TREASURE_LETTERS), ...hoardFields() })),
      }),

      // --- Related stat-line variants (juveniles, babies, leaders) ---
      variants: new ArrayField(
        new SchemaField({
          label: str(),
          uuid: new DocumentUUIDField({ type: "Actor", required: false, blank: true, nullable: true, initial: null }),
        }),
      ),

      // --- Entry prose ---
      description: new SchemaField({
        appearance: html(),
        combat: html(),
        ecology: html(),
        encounterText: html(),
        lore: html(),
        notes: html(),
      }),
    };
  }

  /* -------------------------------------------- */

  /** Build from an actor's stored flag (lenient: never throws on stale data). */
  static fromActor(actor) {
    const raw = actor?.getFlag(MODULE_ID, FLAG_EXTRAS) ?? {};
    try {
      return MonsterExtras.fromSource(foundry.utils.deepClone(raw), { strict: false });
    } catch (error) {
      console.warn(`${MODULE_ID} | could not parse monster extras; using defaults`, error);
      return new MonsterExtras({});
    }
  }

  /**
   * Normalize raw form/flag input into a complete, cleaned extras object: the
   * schema's array fields cast index-keyed objects, and the whole thing runs
   * through it (defaults + type coercion, null-safe).
   */
  static normalize(raw) {
    return MonsterExtras.fromSource(foundry.utils.deepClone(raw ?? {}), { strict: false }).toObject();
  }
}
