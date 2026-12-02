/* global foundry, game */
/**
 * System compatibility stubs for module-provided actor sub-types, and the
 * family's one owner of the BOOK↔SYSTEM saving-throw key mapping (the
 * builders at the bottom of this file).
 *
 * The acks system's `AcksActor` document class runs for EVERY actor, and a few
 * of its methods touch fields unguarded (the rest bail on `type !== "character"`):
 *
 *  - `computeAdditionnalData`   — `initiative.value`, `movement.encounter`
 *                                 (derived from `movement.base`)
 *  - `AcksActor.create`         — seeds `system.isNew`
 *  - the attack throw           — `attack.throw`, `ac.value` on the target, and
 *                                 `getAttackThrowModifiers` / `getDamageModifiers`
 *                                 on the attacker's data model
 *  - the migration runner       — stamps `_schemaVersion` on every actor it
 *                                 visits; a model that does not declare the
 *                                 field drops the stamp and is visited again at
 *                                 every launch.
 *
 * Any actor sub-type a module registers must carry these fields whether or not
 * they mean anything for it.
 *
 * See docs/lib/API.md, "`acksCompatStubs()` / `savingThrowFields()`".
 */

import { MODULE_ID } from "./constants.mjs";
const F = () => foundry.data.fields;
const int = (initial) => new (F().NumberField)({ required: true, integer: true, initial });

/**
 * The fields the system touches on every actor.
 *
 * Spread into a sub-type's `defineSchema()`. A sub-type that has a REAL value
 * for one of these (an animal genuinely has movement and an Armor Class) should
 * spread this first and then declare its own — later keys win, so the stub is
 * only ever a floor.
 *
 * @returns {object} schema fields
 */
export function acksCompatStubs() {
  const { BooleanField, NumberField, SchemaField } = F();
  return {
    _schemaVersion: new NumberField({ required: true, initial: 0, integer: true, min: 0 }),
    isNew: new BooleanField({ initial: false }),
    attack: new SchemaField({
      throw: int(10),
      mod: new SchemaField({
        missile: int(0),
        melee: int(0),
      }),
    }),
    ac: new SchemaField({
      value: int(0),
      mod: int(0),
    }),
    initiative: new SchemaField({
      value: int(0),
      mod: int(0),
    }),
    movement: new SchemaField({
      base: int(0),
      encounter: int(0),
    }),
  };
}

/**
 * A `preCreateActor` listener: the system's `AcksActor.create` writes
 * `system.isNew: true` beneath the caller's own system data, for every type it
 * creates. This module's sub-types have no new-actor page, so the stub field
 * is set back to false; the system's own types and another module's keep it.
 *
 * @param {Actor} doc  the actor about to be created
 */
export function clearNewOnModuleType(doc) {
  if (!String(doc?.type ?? "").startsWith(`${MODULE_ID}.`)) return;
  if (doc._source?.system?.isNew !== true) return;
  doc.updateSource({ "system.isNew": false });
}

/**
 * The system's five saving throws, for a sub-type that actually saves.
 *
 * Separate from the stubs above because most module actors (a domain, a party,
 * a location) never save and should not pretend to — but a creature does, and
 * it needs the same field paths the system's own monsters use so anything
 * reading a monster's saves reads an animal's identically.
 *
 * @returns {object} schema fields
 */
export function savingThrowFields() {
  const { NumberField, SchemaField } = F();
  const save = (initial) => new SchemaField({ value: new NumberField({ required: true, initial }) });
  return {
    saves: new SchemaField({
      paralysis: save(13),
      death: save(14),
      blast: save(15),
      implements: save(16),
      spell: save(17),
    }),
    save: new SchemaField({ mod: new NumberField({ initial: 0 }) }),
  };
}

/**
 * The attack-throw and damage modifiers a creature data model answers the
 * system's attack throw with: its Tweaks adjustment for the attack's kind, as
 * `CharacterData` and `MonsterData` answer it. Missile and thrown attacks take
 * the missile adjustment.
 *
 * @param {object} system  a data model carrying `attack.mod` and `damage.mod`
 * @param {string} attackType  `melee`, `missile` or `thrown`
 * @returns {{attack: Array<{label: string, value: number}>, damage: Array<{label: string, value: number}>}}
 */
export function creatureAttackModifiers(system, attackType) {
  const missile = attackType === "missile" || attackType === "thrown";
  const side = missile ? "missile" : "melee";
  const L = (key) => (game?.i18n?.localize ? game.i18n.localize(key) : key);
  return {
    attack: [{ label: L(missile ? "ACKS.MissileBonus" : "ACKS.MeleeBonus"), value: Number(system?.attack?.mod?.[side] ?? 0) }],
    damage: [{ label: L(missile ? "ACKS.MissileDamageBonus" : "ACKS.MeleeDamageBonus"), value: Number(system?.damage?.mod?.[side] ?? 0) }],
  };
}

/* ------------------------------------------------------------------ */
/*  Book ↔ system save keys: the write layer                           */
/* ------------------------------------------------------------------ */

/**
 * The BOOK's five save names → the system's actor keys. ACKS II prints
 * Spells where the schema says `spell`; the other four share their name.
 */
export const BOOK_TO_RELEASED_SAVES = Object.freeze({
  paralysis: "paralysis",
  death: "death",
  blast: "blast",
  implements: "implements",
  spells: "spell",
});

/** Every save key the system's actor schema carries. */
export const RELEASED_SAVE_KEYS = Object.freeze(["paralysis", "death", "blast", "implements", "spell"]);

/**
 * The keys an earlier system schema spelled otherwise, and the key each is
 * now. Blast was stored as `breath`; wands folded into Implements.
 */
export const LEGACY_SAVE_KEYS = Object.freeze({ breath: "blast", wand: "implements" });

/**
 * The saving throw a save key rolls, as the conditions name it (`conditions.mjs`
 * `SAVE_KINDS`): a current key answers itself, and an earlier schema's `breath`
 * or `wand` reaches the Blast or Implements rows, so a stored effect or a world
 * not yet migrated still lands on the right throw.
 */
export const saveKindOf = (systemKey) => LEGACY_SAVE_KEYS[systemKey] ?? systemKey;

/**
 * Update paths for one set of book-vocabulary save values. Null/undefined
 * values are skipped (a band that does not print a cell must not zero the
 * actor), so the result is always safe to spread into a larger update.
 *
 * @param {object} book - `{paralysis, death, blast, implements, spells}`
 * @returns {object} `{"system.saves.<systemKey>.value": number, …}`
 */
export function savesUpdateData(book = {}) {
  const update = {};
  for (const [bookKey, systemKey] of Object.entries(BOOK_TO_RELEASED_SAVES)) {
    const value = book[bookKey];
    if (typeof value === "number" && Number.isFinite(value)) {
      update[`system.saves.${systemKey}.value`] = value;
    }
  }
  return update;
}
