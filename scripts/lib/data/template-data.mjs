// @ts-check
/* global foundry */
/**
 * `acks-extras.template` — a GENERATOR actor: the book's "characteristics by
 * rank/age/tier" pages held as a document that stamps out concrete creatures.
 * See docs/lib/API.md, "`acks-extras.template` — the generator actor".
 *
 * Generation is pure selection + merge (template-logic.mjs): pinned >
 * derived-from-a-dropped-base > rolled per the book's own dice. All
 * book-derived values live in WORLD data; the module ships only structure.
 */
import { acksCompatStubs, savingThrowFields } from "../actor-compat.mjs";
import { attackThrowModifiersFor, damageModifiersFor } from "../patches/attack-throw.mjs";
import { isRecord } from "../sheet-rows.mjs";

/**
 * How many options a stored axis holds.
 * @param {unknown} axis
 * @returns {number}
 */
function optionCount(axis) {
  const options = isRecord(axis) ? axis["options"] : undefined;
  return Array.isArray(options) ? options.length : 0;
}

/**
 * The data model for the template (generator) actor sub-type.
 * @augments {foundry.abstract.TypeDataModel<foundry.data.fields.DataSchema, Actor.Implementation>}
 */
export default class TemplateData extends foundry.abstract.TypeDataModel {
  /** Array paths, so FormDataExtended round-trips arrays (system convention). */
  static ARRAY_PATHS = ["axes", "cells", "menu.rows"];

  /** @override */
  static defineSchema() {
    const { ArrayField, NumberField, ObjectField, SchemaField, StringField } = foundry.data.fields;
    const str = (opts = {}) => new StringField({ required: false, blank: true, initial: "", ...opts });
    const intN = () => new NumberField({ required: false, nullable: true, initial: null, integer: true });
    const numN = () => new NumberField({ required: false, nullable: true, initial: null });

    /** One selectable option of one axis, with its importer-built patches. */
    const optionField = () =>
      new SchemaField({
        key: str(), // stable slug of the printed row/column label
        label: str(), // the printed label ("Adult (51-75 years)")
        // Short piece for generated names ("Adult"). NULL falls back to the
        // label; the EMPTY STRING means "contributes nothing" — a Standard
        // role must not suffix every generated name with "Standard".
        nameLabel: new StringField({ required: false, nullable: true, blank: true, initial: null }),
        rollMin: intN(), // printed die band, when the page prints one
        rollMax: intN(),
        menuBudget: numN(), // "N abilities" cell feeding the menu roll
        art: str(), // per-option art path (distinct art stays linked)
        tint: str(), // token texture tint ("#b22222") — a dragon's hide color
        merge: new ObjectField(), // system.* patch (engine vocabulary, importer-built)
        items: new ArrayField(new ObjectField()), // embedded-item payloads
        html: str(), // description snippet (lazy tags authored by the importer)
        // Actor-level channels for PRESET options (a family variant is a
        // complete creature): flags (e.g. the Full Monster Sheet extras the
        // importer computed) and prototype-token fragments (size, art).
        flags: new ObjectField(),
        token: new ObjectField(),
        gives: new ArrayField(new ObjectField()), // located figures fitted to the creature when it is made (`applyAbilities`)
        innate: new ArrayField(str()), // labels of menu rows the option has without spending the budget
      });

    return {
      /**
       * What Generate creates and what it is called. `{age}`/`{element}`… are
       * axis keys; `{base}` is the dropped base actor's name.
       */
      output: new SchemaField({
        actorType: str({ initial: "monster" }),
        nameFormat: str(),
      }),

      /**
       * FIXED foundation every generated actor starts from — the stat rows
       * the template page prints as plain values rather than "varies by…"
       * (a dragon is always a Monstrosity with lightless vision), applied
       * BEFORE any axis patch. `flags` carries the matching sheet extras.
       */
      base: new SchemaField({
        merge: new ObjectField(),
        flags: new ObjectField(),
      }),

      axes: new ArrayField(
        new SchemaField({
          key: str(),
          label: str(),
          roll: str(), // the book's die ("1d100"); "" → uniform
          // MULTI-SELECT axis: several options may apply cumulatively
          // (add-ons — special troops, stacked modifiers) instead of every
          // combination becoming its own option. Defaults to none selected;
          // multi axes never roll.
          multi: new foundry.data.fields.BooleanField({ required: true, initial: false }),
          // Read this choice off a dropped base actor: `from` names a base
          // value ("hd"), `max` caps it (a thrall caps at 8 HD).
          derive: new SchemaField({ from: str(), max: numN() }),
          // The option an unpinned generation takes instead of a roll ("" →
          // roll); always available, whatever the other axes chose.
          default: str(),
          // Roll bands read per variant from a registry table at roll time
          // (template-logic.mjs `axisIsBanded`, template-bands.mjs): `doc` the
          // registry document id, `table` the table id, `by` the key of the
          // axis whose choice picks the column. All blank → not banded.
          bandsFrom: new SchemaField({ doc: str(), table: str(), by: str() }),
          options: new ArrayField(optionField()),
        }),
      ),

      /**
       * N-dimensional refinements: `by` names the axes, `key` the chosen
       * option keys joined "|" — the dragon's per-age-per-form damage. An
       * option with no patch of its own on an axis a cell names stands only
       * where a cell matches it (template-logic.mjs `optionAvailable`).
       */
      cells: new ArrayField(
        new SchemaField({
          by: new ArrayField(str()),
          key: str(),
          merge: new ObjectField(),
          items: new ArrayField(new ObjectField()),
          // Actor-level flags merged when the cell applies (a leader's Hit
          // Dice rating and save class on the Full Monster Sheet's extras).
          flags: new ObjectField(),
          // Prototype-token data: the footprint of a creature the cell shrinks.
          token: new ObjectField(),
          // Hit points rolled from the resolved rating at generation: a cell
          // whose page gives a rating and no hit points.
          rollHp: new foundry.data.fields.BooleanField({ required: true, initial: false }),
          // Item types taken out of the generated creature when the cell
          // applies, whatever added them: a noncombatant's weapons.
          dropItemTypes: new ArrayField(str()),
        }),
      ),

      /** The rolled special-ability menu (cacodemon p.74, dragon p.110). */
      menu: new SchemaField({
        die: str(), // "1d100"; "" → uniform pick
        budgetAxis: str(), // axis whose chosen option carries menuBudget
        rows: new ArrayField(
          new SchemaField({
            min: intN(),
            max: intN(),
            label: str(),
            cost: numN(), // slots spent (null → 1; the dragon prints fractions)
            html: str(), // lazy description snippet for the generated actor
            // A GENERATION sub-roll the ability's own prose enumerates (a die
            // rolled to pick among listed outcomes), materialized by the
            // importer: {die, twice?, outcomes: [{min,max,text}]}.
            // Resolved when the row is rolled; nested rolls inside an outcome
            // stay text for the Judge.
            sub: new ObjectField(),
            gives: new ArrayField(new ObjectField()), // as an option's
          }),
        ),
      }),

      details: new SchemaField({
        biography: str(), // the template's own description (lazy tags)
      }),

      // The system touches these on every actor (see actor-compat.mjs);
      // without them one template in the world aborts the system's ready sweep.
      ...acksCompatStubs(),
      ...savingThrowFields(),
    };
  }

  /**
   * A template has no modifiers of its own; the attack seam's answer is the whole answer.
   * @param {string} attackType
   * @returns {{label: string, value: number | string}[]}
   */
  getAttackThrowModifiers(attackType) {
    return attackThrowModifiersFor(this, attackType, []);
  }

  /**
   * A template has no modifiers of its own; the attack seam's answer is the whole answer.
   * @param {string} attackType
   * @returns {{label: string, value: number | string}[]}
   */
  getDamageModifiers(attackType) {
    return damageModifiersFor(this, attackType, []);
  }

  /**
   * A template with no materialized options yet (bookless seat) — the sheet
   * explains instead of offering an empty Generate.
   * @returns {boolean}
   */
  get isStub() {
    /** @type {unknown} */
    const axes = Reflect.get(this, "axes");
    return (Array.isArray(axes) ? axes : []).every((axis) => !(optionCount(axis) > 0));
  }
}
