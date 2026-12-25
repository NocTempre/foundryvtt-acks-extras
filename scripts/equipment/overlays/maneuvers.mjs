/* global game */
/**
 * Overlay: special maneuvers (RR pp. 305–306; equipment RULES.md §10).
 * Gated by the `overlayManeuvers` world setting.
 *
 * Core models no maneuvers. This is a pure calculator plus a macro: it
 * computes the attack penalty and the target's saving-throw modifier, then
 * hands the attack to the system's own attack throw, the manoeuvre declared
 * through `options.acksLib.maneuver` and its penalty riding the throw as a
 * labelled row. Core's roll is not replaced.
 *
 * The procedure ships: which manoeuvres exist, which save each allows, whether
 * it deals damage, whether size adjusts it, and what stacks on the penalty.
 * Every size is the Judge's import (the `equipment` document's
 * `maneuverClamber`, `maneuverDisarm`, `maneuverPenalties`, `combatTrickery`, `maneuverQualities`
 * and `hookedWeapon` tables); a part not read leaves the figure it sizes null.
 *
 * What stacks:
 *   - the manoeuvre's own penalty (sunder's depends on what is sundered);
 *   - Combat Trickery (the chosen maneuver): the penalty is reduced and the
 *     target's save worsens; a maneuver that affords no save has the other,
 *     larger reduction instead (RR p. 109);
 *   - weapon qualities (Entangling: knock down and wrestle; Flexible: disarm
 *     and knock down; Incapacitating: incapacitate), each a bonus (RR p. 127);
 *   - MM hooked weapons: as Combat Trickery, for disarm;
 *   - disarm: the target's save improves against a two-handed grip.
 */
import { overlayGate } from "../settings.mjs";
import { MODULE_ID, SETTINGS, EFFECT_DOMAINS } from "../constants.mjs";
import { collectStringFlags } from "../effects.mjs";
import { optTable } from "../../lib/tables.mjs";
import { numOrNull } from "../../lib/util.mjs";
import { worded } from "../../lib/words.mjs";
import { RULEDATA_DOC } from "./scavenged.mjs";

/**
 * The `equipment` tables this overlay reads. The ids are written as literals in
 * `module.mjs` `expectTables`, because the producers gate reads that call from
 * source. Disarm's folio is its own table; the rest of the manoeuvres share one.
 */
export const MANEUVER_TABLES = Object.freeze({
  clamber: "maneuverClamber",
  disarm: "maneuverDisarm",
  penalties: "maneuverPenalties",
  trickery: "combatTrickery",
  qualities: "maneuverQualities",
  hooked: "hookedWeapon",
});

/**
 * Maneuver table. `save` null = no saving throw (Combat Trickery then takes
 * the no-save reduction). `damage` = deals normal damage first. `shaftVariant`
 * marks the one manoeuvre whose penalty depends on the target's weapon (sunder);
 * `sizeReversed` the one whose larger target saves the worse (clamber),
 * `mountSize` the one that reads a rider at the size of the mount (RR p. 308).
 * No entry states a penalty: those are `maneuverFigures()`.
 */
export const MANEUVERS = Object.freeze(worded("ACKS-EQUIPMENT.enum.maneuver.", {
  clamber: { save: "paralysis", damage: false, sizeAdjusted: true, sizeReversed: true },
  disarm: { save: "paralysis", damage: true, sizeAdjusted: false },
  forceBack: { save: "paralysis", damage: true, sizeAdjusted: true, mountSize: true },
  incapacitate: { save: null, damage: true, nonlethal: true },
  knockDown: { save: "paralysis", damage: true, sizeAdjusted: true },
  overrun: { save: "paralysis", damage: false, sizeAdjusted: false },
  sunder: { save: "paralysis", damage: true, sizeAdjusted: false, shaftVariant: true },
  wrestling: { save: "paralysis", damage: false, sizeAdjusted: true, ignoresArmourAC: true },
}));

/** The weapon qualities that grant a bonus to specific maneuvers (RR p. 127). */
const QUALITY_BONUS = Object.freeze({
  entangling: ["knockDown", "wrestling"],
  flexible: ["disarm", "knockDown"],
  incapacitating: ["incapacitate"],
});

/** The maneuvers an entangling weapon can be thrown to make (RR pp. 138, 306). */
export const THROWN_MANEUVERS = QUALITY_BONUS.entangling;

/** Whether the `overlayManeuvers` world setting is on. */
export const overlayEnabled = overlayGate(SETTINGS.OVERLAY_MANEUVERS);

/** One figure of an `equipment` table as a finite number, or null when the table, the field or its number is not there. */
function figureOf(table, field) {
  const row = optTable(RULEDATA_DOC, table);
  return numOrNull(row && typeof row === "object" ? row[field] : null);
}

/** Maneuvers the actor has Combat Trickery for (lowercased tokens). */
function trickeryFor(actor) {
  return collectStringFlags(actor, EFFECT_DOMAINS.MANEUVER_TRICKERY);
}

/** The names a Combat Trickery pick may hold a maneuver under, where they are not its key. */
const TRICKERY_NAMES = new Map([["wrestling", "wrestle"]]);

/**
 * Whether the actor's Combat Trickery names this maneuver.
 * @param {Actor} actor
 * @param {string} key
 * @returns {boolean}
 */
function tricksWith(actor, key) {
  /** @type {Set<string>} */
  const picks = trickeryFor(actor);
  return picks.has(key.toLowerCase()) || picks.has(TRICKERY_NAMES.get(key) ?? "");
}

/** The table of a manoeuvre's own penalty, for the two that do not share one. */
const OWN_TABLES = new Map([["clamber", MANEUVER_TABLES.clamber], ["disarm", MANEUVER_TABLES.disarm]]);

/** The sum of two parts, null while either is not read. */
const plus = (total, part) => (total == null || part == null ? null : total + part);

/** A modifier with its sign, for the notes. Not lib's `signed`: zero stays unsigned (`0`) and a negative keeps the ASCII hyphen of the stored note text. */
const sign = (n) => (n > 0 ? `+${n}` : String(n));

/**
 * Compute the modifiers for attempting a maneuver from the Judge's imported
 * figures. A part that applies and is not imported leaves `attackPenalty` (or
 * `targetSaveMod`) null, never the sum of the parts that did read, and its
 * table field is named in `missing`.
 * @param {Actor} actor
 * @param {object} profile resolved weapon profile (profiles.classifyWeapon)
 * @param {string} key MANEUVERS key
 * @param {object} [opts]
 * @param {boolean} [opts.targetTwoHanded] disarm: target grips its weapon in both hands
 * @param {boolean} [opts.targetShaft] sunder: target weapon is a staff/spear/polearm
 * @param {boolean} [opts.hooked] MM hooked weapon (disarm)
 * @returns {{trickery:boolean, attackPenalty:number|null, targetSaveMod:number|null, save:string|null,
 *   notes:string[], missing:string[], parts:{part:string, value:number, table:string}[],
 *   saveParts:{part:string, value:number, table:string}[]}|null}
 *   `trickery` is whether the actor's Combat Trickery names it;
 *   `parts` are the attack penalty's read parts (`base`, `trickery`, `hooked`, or
 *   a weapon quality's key) with the `equipment` table each came from;
 *   `saveParts` are the target's save modifier's read parts (`trickery`, `hooked`,
 *   `twoHanded`), a positive value helping the saver; `missing`
 *   is `<table>.<field>` for every part needed and not read. Null for an unknown key.
 */
export function maneuverMods(actor, profile, key, opts = {}) {
  const m = MANEUVERS[key];
  if (!m) return null;
  const notes = [];
  const missing = [];
  const parts = [];
  const saveParts = [];
  const read = (table, field) => {
    const v = figureOf(table, field);
    if (v == null) missing.push(`${table}.${field}`);
    return v;
  };

  // The manoeuvre's own penalty (sunder depends on what is being sundered).
  const sundersShaft = m.shaftVariant && opts.targetShaft;
  const baseTable = OWN_TABLES.get(key) ?? MANEUVER_TABLES.penalties;
  const baseField = sundersShaft ? `${key}Shaft` : key;
  const base = read(baseTable, baseField);
  if (base != null) {
    parts.push({ part: "base", value: base, table: baseTable });
    notes.push(`${m.label} base ${sign(base)}`);
  }
  let attackPenalty = base;
  let targetSaveMod = 0;

  // Combat Trickery reduces the penalty and worsens the target's save; a
  // maneuver that affords no save takes the other reduction.
  const hasTrickery = tricksWith(actor, key);
  if (hasTrickery) {
    const reduction = read(MANEUVER_TABLES.trickery, m.save ? "reduction" : "noSaveReduction");
    attackPenalty = plus(attackPenalty, reduction);
    if (reduction != null) {
      parts.push({ part: "trickery", value: reduction, table: MANEUVER_TABLES.trickery });
      notes.push(`Combat Trickery (${m.label}) ${sign(reduction)}`);
    }
    if (m.save) {
      const saveMod = read(MANEUVER_TABLES.trickery, "saveMod");
      targetSaveMod = plus(targetSaveMod, saveMod);
      if (saveMod != null) saveParts.push({ part: "trickery", value: saveMod, table: MANEUVER_TABLES.trickery });
    }
  }

  // MM hooked weapons behave as Combat Trickery for disarm.
  if (key === "disarm" && opts.hooked && !hasTrickery) {
    const reduction = read(MANEUVER_TABLES.hooked, "reduction");
    attackPenalty = plus(attackPenalty, reduction);
    if (reduction != null) {
      parts.push({ part: "hooked", value: reduction, table: MANEUVER_TABLES.hooked });
      notes.push(`hooked weapon ${sign(reduction)}`);
    }
    const saveMod = read(MANEUVER_TABLES.hooked, "saveMod");
    targetSaveMod = plus(targetSaveMod, saveMod);
    if (saveMod != null) saveParts.push({ part: "hooked", value: saveMod, table: MANEUVER_TABLES.hooked });
  }

  // Weapon qualities.
  for (const [quality, keys] of Object.entries(QUALITY_BONUS)) {
    if (!keys.includes(key) || !(profile?.special ?? []).includes(quality)) continue;
    const bonus = read(MANEUVER_TABLES.qualities, quality);
    attackPenalty = plus(attackPenalty, bonus);
    if (bonus != null) {
      parts.push({ part: quality, value: bonus, table: MANEUVER_TABLES.qualities });
      notes.push(`${quality} weapon ${sign(bonus)}`);
    }
  }

  // Disarm: a two-handed grip is harder to break.
  if (key === "disarm" && opts.targetTwoHanded) {
    const bonus = read(MANEUVER_TABLES.disarm, "twoHandedSave");
    targetSaveMod = plus(targetSaveMod, bonus);
    if (bonus != null) {
      saveParts.push({ part: "twoHanded", value: bonus, table: MANEUVER_TABLES.disarm });
      notes.push(`target wields two-handed: saves ${sign(bonus)}`);
    }
  }

  return { trickery: hasTrickery, attackPenalty, targetSaveMod, save: m.save, notes, missing, parts, saveParts };
}
