// @ts-check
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
import { isRecord } from "./sheet-rows.mjs";
const F = () => foundry.data.fields;

/**
 * A required integer field.
 * @param {number} initial
 */
const int = (initial) => new (F().NumberField)({ required: true, integer: true, initial });

/**
 * The fields the system touches on every actor.
 *
 * Spread into a sub-type's `defineSchema()`. A sub-type that has a REAL value
 * for one of these (an animal genuinely has movement and an Armor Class) should
 * spread this first and then declare its own — later keys win, so the stub is
 * only ever a floor.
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
  if (!doc.type.startsWith(`${MODULE_ID}.`)) return;
  /** @type {unknown} */
  const source = doc._source;
  const system = isRecord(source) ? source["system"] : null;
  if (!isRecord(system) || system["isNew"] !== true) return;
  doc.updateSource({ system: { isNew: false } });
}

/**
 * A `preUpdateActor` listener: a token of a module sub-type that bears its actor's
 * picture or name takes the new one with it. Core does this for its own default picture alone.
 *
 * @param {Actor} doc
 * @param {object} changes changed in place
 */
export function carryLook(doc, changes) {
  if (!doc.type.startsWith(`${MODULE_ID}.`)) return;
  const { getProperty, setProperty } = foundry.utils;
  for (const [key, at] of /** @type {const} */ ([["img", "prototypeToken.texture.src"], ["name", "prototypeToken.name"]])) {
    const next = getProperty(changes, key);
    if (typeof next === "string" && getProperty(changes, at) === undefined && getProperty(doc, at) === doc[key]) setProperty(changes, at, next);
  }
}

/**
 * The system's five saving throws, for a sub-type that actually saves.
 *
 * Separate from the stubs above because most module actors (a domain, a party,
 * a location) never save and should not pretend to — but a creature does, and
 * it needs the same field paths the system's own monsters use so anything
 * reading a monster's saves reads an animal's identically. The fields are the
 * system monster's own, built fresh by its `defineSchema`, so their defaults are
 * the system's; with no monster model registered there are none.
 *
 * @returns {Record<string, foundry.data.fields.DataField.Any>}
 */
export function savingThrowFields() {
  const schema = monsterModel()?.defineSchema?.();
  if (!schema) return {};
  const { saves, save } = schema;
  return saves && save ? { saves, save } : {};
}

/**
 * The system's monster data model, or undefined before the system registers it.
 *
 * @returns {{ defineSchema?: () => Record<string, foundry.data.fields.DataField.Any | undefined> } | undefined}
 */
function monsterModel() {
  const models = /** @type {Record<string, unknown> | undefined} */ (CONFIG.Actor.dataModels);
  return /** @type {{ defineSchema?: () => Record<string, foundry.data.fields.DataField.Any | undefined> } | undefined} */ (models?.["monster"]);
}

/**
 * The attack-throw and damage modifiers a creature data model answers the
 * system's attack throw with: its Tweaks adjustment for the attack's kind, as
 * `CharacterData` and `MonsterData` answer it. Missile and thrown attacks take
 * the missile adjustment.
 *
 * @param {{attack?: {mod?: SideMods}, damage?: {mod?: SideMods}} | null | undefined} system  a data model carrying `attack.mod` and `damage.mod`
 * @param {string} attackType  `melee`, `missile` or `thrown`
 * @returns {{attack: Array<{label: string, value: number}>, damage: Array<{label: string, value: number}>}}
 */
export function creatureAttackModifiers(system, attackType) {
  const missile = attackType === "missile" || attackType === "thrown";
  const side = missile ? "missile" : "melee";
  /** @param {string} key */
  const L = (key) => gameI18n()?.localize(key) ?? key;
  return {
    attack: [{ label: L(missile ? "ACKS.MissileBonus" : "ACKS.MeleeBonus"), value: system?.attack?.mod?.[side] ?? 0 }],
    damage: [{ label: L(missile ? "ACKS.MissileDamageBonus" : "ACKS.MeleeDamageBonus"), value: system?.damage?.mod?.[side] ?? 0 }],
  };
}

/** @typedef {{melee?: number | null, missile?: number | null}} SideMods  A Tweaks adjustment for each kind of attack, null where the field holds none. */

/**
 * The game's localizer, null while the game or its i18n is not loaded.
 * @returns {typeof game.i18n | null}
 */
function gameI18n() {
  return typeof game === "undefined" ? null : game.i18n;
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
export const LEGACY_SAVE_KEYS = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({ breath: "blast", wand: "implements" }));

/**
 * The saving throw a save key rolls, as the conditions name it (`conditions.mjs`
 * `SAVE_KINDS`): a current key answers itself, and an earlier schema's `breath`
 * or `wand` reaches the Blast or Implements rows, so a stored effect or a world
 * not yet migrated still lands on the right throw.
 * @param {string} systemKey
 * @returns {string}
 */
export const saveKindOf = (systemKey) => LEGACY_SAVE_KEYS[systemKey] ?? systemKey;

/**
 * Update paths for one set of book-vocabulary save values. Null/undefined
 * values are skipped (a band that does not print a cell must not zero the
 * actor), so the result is always safe to spread into a larger update.
 *
 * @param {Record<string, unknown>} [book] - `{paralysis, death, blast, implements, spells}`
 * @returns {Record<string, number>} `{"system.saves.<systemKey>.value": number, …}`
 */
export function savesUpdateData(book = {}) {
  /** @type {Record<string, number>} */
  const update = {};
  for (const [bookKey, systemKey] of Object.entries(BOOK_TO_RELEASED_SAVES)) {
    const value = book[bookKey];
    if (typeof value === "number" && Number.isFinite(value)) {
      update[`system.saves.${systemKey}.value`] = value;
    }
  }
  return update;
}
