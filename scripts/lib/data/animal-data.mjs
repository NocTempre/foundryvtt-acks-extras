// @ts-check
/* global foundry */
/**
 * `acks-extras.animal` — the bridge between an animal and a monster. See
 * docs/lib/API.md, "`acks-extras.animal` — the animal/monster bridge".
 *
 * This sub-type's combat block uses the SAME FIELD PATHS as the system's own
 * monster (`hp`, `ac`, `attack`, `movement`, `saves`, `details.morale`, …),
 * declared here rather than imported since a released system ships one
 * bundled `acks.mjs`, not its individual data-model files. Initials are
 * copied from the system's templates — see actor-compat.mjs. The attack
 * throw asks the data model for its modifiers, so the two answers a monster
 * gives (`getAttackThrowModifiers`, `getDamageModifiers`) are given here too.
 *
 * What it adds beyond a monster is the shop-and-stable half: what the animal
 * can CARRY, whether it can be RIDDEN, and how well it is trained.
 */
import { creatureAttackModifiers, savingThrowFields } from "../actor-compat.mjs";
import { attackThrowModifiersFor, damageModifiersFor } from "../patches/attack-throw.mjs";
import { boundOptions, loyaltyBounds, moraleBounds } from "../score-bounds.mjs";
import { ACTOR_TYPE } from "../vocab.mjs";

/** How an animal was trained (RR Animal Training). Display strings are i18n keys. */
export const ANIMAL_TRAINING = Object.freeze({
  untrained: "ACKS-LIB.animal.training.untrained",
  riding: "ACKS-LIB.animal.training.riding",
  draft: "ACKS-LIB.animal.training.draft",
  war: "ACKS-LIB.animal.training.war",
  hunting: "ACKS-LIB.animal.training.hunting",
  herding: "ACKS-LIB.animal.training.herding",
});

/**
 * The data model for the animal actor sub-type.
 * @augments {foundry.abstract.TypeDataModel<ReturnType<typeof AnimalData.defineSchema>, Actor.Implementation>}
 */
export default class AnimalData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    const { BooleanField, NumberField, SchemaField, StringField } = foundry.data.fields;
    /**
     * @param {number} initial
     * @param {{min?: number, max?: number}} [opts]
     */
    const int = (initial, opts = {}) => new NumberField({ required: true, integer: true, initial, ...opts });

    return {
      // Schema version marker, matching the system's own convention so a future
      // migration can tell an unmigrated animal from a current one.
      _schemaVersion: new NumberField({ required: true, initial: 0, integer: true, min: 0 }),

      // --- The monster-shaped combat block. Same paths, same initials. ---
      isNew: new BooleanField({ initial: false }),
      hp: new SchemaField({
        hd: new StringField({ required: true, initial: "1d8", blank: false }),
        value: new NumberField({ required: true, initial: 4 }),
        max: new NumberField({ required: true, initial: 4 }),
        bhr: new StringField({ required: true, initial: "1d3", blank: false }),
      }),
      ac: new SchemaField({
        value: new NumberField({ initial: 0 }),
        mod: new NumberField({ initial: 0 }),
      }),
      damage: new SchemaField({
        mod: new SchemaField({
          missile: new NumberField({ initial: 0 }),
          melee: new NumberField({ initial: 0 }),
        }),
      }),
      attack: new SchemaField({
        throw: new NumberField({ required: true, initial: 10 }),
        mod: new SchemaField({
          missile: new NumberField({ initial: 0 }),
          melee: new NumberField({ initial: 0 }),
        }),
      }),
      movement: new SchemaField({
        base: new NumberField({ initial: 120 }),
        mod: new NumberField({ initial: 0 }),
        // The monster sheet reads `movement.value` (a String); the system's
        // computeAdditionnalData writes `movement.encounter` on every actor
        // after this model's derived pass, so it is only the system's target —
        // the same reason the compat stubs carry `encounter`.
        value: new StringField({ blank: true, initial: "" }),
        encounter: new NumberField({ initial: 0 }),
      }),
      initiative: new SchemaField({
        value: int(0),
        mod: int(0),
      }),
      // Exact monster paths — the sheet binds inputs to `surpriseothers` and
      // `avoidsurprise`, so a subset would silently drop those on save.
      surprise: new SchemaField({
        surpriseothers: new NumberField({ initial: 0 }),
        avoidsurprise: new NumberField({ initial: 0 }),
      }),
      // A war dog IS a hired creature, and the monster sheet renders the
      // retainer block regardless, so the animal carries it. `category` is a
      // plain StringField, not a choice: the sheet populates the dropdown from
      // the system's config at render, and the library cannot import the system's
      // ACKS.hireling_categories at schema-definition time. Storing the chosen
      // string needs no validator here.
      retainer: new SchemaField({
        enabled: new BooleanField({ initial: false }),
        loyalty: new NumberField({ integer: true, initial: 0, ...boundOptions(loyaltyBounds(ACTOR_TYPE.monster)) }),
        wage: new StringField({ blank: true, initial: "" }),
        managerid: new StringField({ blank: true, initial: "" }),
        category: new StringField({ blank: true, initial: "henchman" }),
        quantity: new NumberField({ initial: 1 }),
      }),
      ...savingThrowFields(),

      details: new SchemaField({
        biography: new StringField({ blank: true, initial: "" }),
        alignment: new StringField({ blank: true, initial: "Neutral" }),
        xp: new NumberField({ initial: 0 }),
        // Read off the system's monster model, so a morale check written for
        // monsters works unchanged.
        morale: new NumberField({ integer: true, initial: 0, ...boundOptions(moraleBounds(ACTOR_TYPE.monster)) }),
        // A war dog is worth taking loot from, and the system's monster sheet
        // reads these unguarded — see the note below.
        treasure: new SchemaField({
          table: new StringField({ blank: true, initial: "" }),
          type: new StringField({ blank: true, initial: "" }),
        }),
        // The sheet's "number appearing" inputs (dungeon / wilderness). A herd
        // animal has these as much as a monster does.
        appearing: new SchemaField({
          d: new StringField({ blank: true, initial: "" }),
          w: new StringField({ blank: true, initial: "" }),
        }),
      }),

      // --- What the SYSTEM'S MONSTER SHEET reads ---
      // This module ships no sheet of its own (see module.mjs); these four
      // fields exist because the system's monster sheet touches them unguarded.
      pattern: new StringField({ required: true, initial: "white" }),
      counter: new SchemaField({
        value: new NumberField({ initial: 0, min: 0 }),
        max: new NumberField({ initial: 0, min: 0 }),
      }),
      spells: new SchemaField({
        // Off by default — most animals cast nothing. The field exists so the
        // sheet can ask; a magical beast is welcome to turn it on.
        enabled: new BooleanField({ initial: false }),
      }),

      // --- The half a monster does not have: bought, loaded, ridden. ---
      animal: new SchemaField({
        // Free text on purpose: the meaningful set is whatever the reader's
        // book prices, and this library ships no book values.
        species: new StringField({ blank: true, initial: "" }),
        training: new StringField({ choices: ANIMAL_TRAINING, required: false, blank: true, initial: "untrained" }),
        // Load in 1/6 stone, matching the system's `weight6` unit exactly — a
        // second weight unit in the family is a conversion bug waiting to
        // happen. Null means "not stated": the animal carries what the Judge
        // says, and 0 would claim it can carry nothing.
        capacity6: new NumberField({ required: false, nullable: true, initial: null, min: 0 }),
        // Above this load the animal is encumbered (RR's two-band scheme).
        // Null = unstated, same reasoning.
        unencumbered6: new NumberField({ required: false, nullable: true, initial: null, min: 0 }),
        // Can something ride it at all? Distinct from `training: "riding"` —
        // an ox is mountable in principle and untrained in practice.
        mountable: new BooleanField({ initial: false }),
        // What the animal cost, if the seat's book supplied a price. Never
        // shipped: a value here came from the reader's own book.
        cost: new NumberField({ required: false, nullable: true, initial: null, min: 0 }),
      }),
    };
  }

  /**
   * The attack throw's modifiers from this animal: its Tweaks adjustment for the attack's kind, then the attack seam's.
   * @param {string} attackType
   */
  getAttackThrowModifiers(attackType) {
    // @ts-expect-error -- SideMods (actor-compat.mjs) does not admit the null a NumberField without `nullable: false` holds
    return attackThrowModifiersFor(this, attackType, creatureAttackModifiers(this, attackType).attack);
  }

  /**
   * The damage roll's modifiers from this animal: its Tweaks adjustment for the attack's kind, then the attack seam's.
   * @param {string} attackType
   */
  getDamageModifiers(attackType) {
    // @ts-expect-error -- SideMods (actor-compat.mjs) does not admit the null a NumberField without `nullable: false` holds
    return damageModifiersFor(this, attackType, creatureAttackModifiers(this, attackType).damage);
  }
}
