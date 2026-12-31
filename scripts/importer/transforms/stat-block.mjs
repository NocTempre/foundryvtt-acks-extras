/**
 * Stage 2 transform: what a creature's staged stat-block cells stand for that no
 * printed word decides. `statScalars` and `statExtras` give the figures (armour
 * class, Hit Dice and the hit points they average to, the experience figure, the
 * land movement digits, the lair chance, the expedition speed, the Hit Dice
 * record, the lifespan slots); `statBlockScalars` and `statBlockExtras` give the
 * mechanical rest (morale, alignment, treasure as printed, the appearing
 * formulas, types, subtype, the encounter sides, the defenses); the template
 * base composers lay `stat-block-cells.mjs` over those. It reads staged records
 * only: it opens no book, matches no word and names no book. A cell that holds
 * no figure leaves its field out, so no word reaches a numeric field.
 */
import { alignmentOf } from "../alignment-cell.mjs";
import { hdFormula } from "../../lib/actor-read.mjs";
import { parseEncounterLine, appearingFormula } from "../../lib/encounter-line.mjs";
import { parseHitDice } from "../../monsters/hit-dice.mjs";
import { hitDiceMax } from "../stat-ranges.mjs";
import { firstInt, cookbookEntry } from "../importing/state.mjs";
import { expeditionOf } from "./expedition-speeds.mjs";
import { lifespanOf } from "../lifespan-cell.mjs";
import { SPECIAL_ABILITIES } from "../../monsters/config.mjs";
import { letters } from "./stat-block-figures.mjs";
import { statBlockCells } from "./stat-block-cells.mjs";
import { hitDiceCasting } from "./hit-dice-casters.mjs";
import { STOCK_HIT_DICE } from "../../lib/stock-dice.mjs";

/**
 * The system paths a stat block's figures give: `ac`, `hp` (the Hit Dice
 * formula, or the hit points the cell prints beside its rating, and their average, at least one), `details.xp` and
 * `movement.base` (the last figure of the land speed). `moraleNA` is true where
 * the morale cell is not applicable: it is no zero, so a binder leaves morale
 * unset and flags it.
 */
export function statScalars(s) {
  const system = {};

  if (Number.isInteger(s.armorClass)) system.ac = { value: s.armorClass };

  const hd = parseHitDice(s.hitDice);
  if (hd) {
    const bonus = hd.bonus ?? 0;
    const avg = Math.max(1, Math.floor(hd.count * 4.5 + bonus));
    system.hp = { hd: hdFormula({ count: hd.count, dieType: 8, bonus }), value: avg, max: avg };
  }

  const moraleNA = s.morale === "N/A";
  if (s.xp != null && s.xp !== "N/A") system.details = { xp: s.xp };

  const speed = String(s.speedLand ?? "");
  const nums = [...speed.matchAll(/(\d+)/g)].map((m) => parseInt(m[1], 10));
  if (nums.length) system.movement = { base: nums.at(-1) };

  return { system, moraleNA };
}

/**
 * The rating a parsed quick-stat line gives: its Hit Dice, else its class level, else null.
 * @param {unknown} sl
 * @returns {string|number|null}
 */
export function ratingOfLine(sl) {
  const { hd, class: held } = /** @type {{hd?: string|number|null, class?: {level?: number}|null}} */ (sl);
  return hd ?? held?.level ?? null;
}

/**
 * That rating as the sheet's dice, one die where the line prints none.
 * @param {unknown} sl
 * @returns {string}
 */
export function diceOfLine(sl) {
  const { system } = /** @type {{system: {hp?: {hd?: string}}}} */ (statScalars({ hitDice: ratingOfLine(sl) }));
  return system.hp?.hd ?? STOCK_HIT_DICE;
}

/**
 * The extras a stat block's figures give: `hd` (the Hit Dice record), the
 * encounter `lairChance`, and under `secondary` the `expeditionSpeed` and the
 * `lifespan` slots. A key whose cell gives no figure is absent, and the
 * `encounter` and `secondary` records are absent when empty.
 */
export function statExtras(s) {
  const raw = (k) => s[`_raw.${k}`];
  const extras = {};

  const hd = parseHitDice(s.hitDice);
  const max = hd ? hitDiceMax(s.hitDice) : null;
  if (hd) extras.hd = { ...hd, dieType: 8, ...(max ? { countMax: max.count, asterisks: max.asterisks } : {}) };

  // "None" is never in a lair, "Always" is always in one.
  const lairWord = { none: 0, always: 100 }[String(s.lairChance?.text ?? s.lairChance ?? "").trim().toLowerCase()];
  const lairChance = lairWord ?? firstInt(s.lairChance);
  if (lairChance != null) extras.encounter = { lairChance };

  const secondary = {};
  const { overland } = expeditionOf(s);
  if (overland !== null) secondary.expeditionSpeed = overland;
  Object.assign(secondary, lifespanOf(raw("lifespan")));
  if (Object.keys(secondary).length) extras.secondary = secondary;

  return extras;
}

/**
 * One executor defense band as the extras schema stores it: `damage`, `effects`
 * and `conditions` as sets (arrays), the two quality flags, `silverFlaw` and a
 * `note`. A susceptibility also carries its own `factor` and `save`, and only
 * when the scan read them: an unread figure stays absent, which the schema
 * stores as blank.
 */
export function packDefenseBand(b, susceptible = false) {
  if (!b) return undefined;
  const figure = (v) => (Number.isFinite(v) ? v : undefined);
  return {
    damage: [...(b.damage ?? [])],
    effects: [...(b.effects ?? [])],
    conditions: [...(b.conditions ?? [])],
    mundane: Boolean(b.mundane),
    extraordinary: Boolean(b.extraordinary),
    silverFlaw: Boolean(b.silverFlaw),
    ...(b.note ? { note: String(b.note) } : {}),
    ...(susceptible && figure(b.factor) !== undefined ? { factor: b.factor } : {}),
    ...(susceptible && figure(b.save) !== undefined ? { save: b.save } : {}),
  };
}

/**
 * The system paths of the cells no word decides: `details` with the morale
 * figure (an `N/A` cell is no zero and leaves morale unset), the alignment, the
 * treasure type exactly as the cell prints it, and the `appearing` formulas of
 * the two encounter lines. This is the one place a treasure type is passed
 * through for every caller; the cells transform adds only what a stated marker
 * reads. Takes a stats object, so an axis option's grid cells bind through it too.
 * @param {object} s the executed `fields.stats`, or a record of the same keys
 * @returns {{system: object}}
 */
export function statBlockScalars(s) {
  const system = {};
  system.details = {
    ...(typeof s.morale === "number" ? { morale: s.morale } : {}),
    ...(s.alignment ? { alignment: alignmentOf(s.alignment).alignment } : {}),
    ...(s.treasureType ? { treasure: { type: s.treasureType } } : {}),
  };
  if (s.dungeonEnc || s.wildernessEnc) {
    system.details.appearing = {
      d: appearingFormula(parseEncounterLine(s.dungeonEnc)),
      w: appearingFormula(parseEncounterLine(s.wildernessEnc)),
    };
  }
  return { system };
}

/** @type {(text: string|undefined) => string|undefined} The special ability of the sheet's own list a cell's bracketed note names. */
const abilityNamed = (text) => Object.keys(SPECIAL_ABILITIES).find((key) => key.toLowerCase() === letters(text));

/**
 * The bands with the immunity marked `incorporeal` where the size cell's bracketed note says the creature has no body.
 * @param {{immunities?: object}} bands
 * @param {unknown} stats
 * @returns {{immunities?: object}}
 */
function withBodiless(bands, stats) {
  const { size } = /** @type {{size?: {paren?: {text?: string}[]}}} */ (stats);
  const bodiless = (size?.paren ?? []).some((note) => abilityNamed(note.text) === "incorporeal");
  return bodiless && bands.immunities ? { ...bands, immunities: { ...bands.immunities, incorporeal: true } } : bands;
}

/**
 * The extras of the cells no word decides: `types`, `subtype` (the first
 * bracketed note of the type cell), `encounter` with the parsed dungeon and
 * wilderness sides, and `defenses` from the executed node's defense bands.
 * Pure data mapping. Every key whose cell gives nothing is absent.
 * @param {object} node the executed entry (`fields.stats`, `fields.defenses`)
 * @returns {object}
 */
export function statBlockExtras(node) {
  const s = node.fields.stats ?? {};
  const extras = {};

  if (s.type) extras.types = s.type.keys ?? (s.type.key ? [s.type.key] : []);
  const alignmentNote = s.alignment ? alignmentOf(s.alignment).note : "";
  if (alignmentNote) extras.alignmentNote = alignmentNote;
  const sub = s.type?.paren?.[0];
  if (sub) extras.subtype = sub.key ?? sub.text;

  const d = parseEncounterLine(s.dungeonEnc);
  const w = parseEncounterLine(s.wildernessEnc);
  if (d || w) {
    extras.encounter = {
      ...(d ? { dungeon: d } : {}),
      ...(w ? { wilderness: w } : {}),
    };
  }

  if (node.fields.defenses) {
    const def = {};
    for (const side of ["immunities", "resistances", "susceptibilities"]) {
      const p = packDefenseBand(node.fields.defenses[side], side === "susceptibilities");
      if (p) def[side] = p;
    }
    if (Object.keys(def).length) extras.defenses = withBodiless(def, s);
  }

  return extras;
}

/** The cells a node's own entry states by position (`stat-block-cells.mjs`), as `{system, extras}`; empty where it states none. */
const cellsOf = (node) => statBlockCells({ entry: cookbookEntry(node?.id)?.entry, node });

/**
 * The template base's system paths, and the same figures of a monster:
 * `statBlockScalars` over the node's stats with the treasure the entry's stated
 * cells read laid over it.
 * @param {object} node the executed entry
 * @returns {{system: object}}
 */
export function templateBaseScalars(node) {
  const { system } = statBlockScalars(node.fields.stats ?? {});
  const read = cellsOf(node).system;
  return { system: { ...system, ...(read.hp ? { hp: read.hp } : {}), details: { ...system.details, ...read.details } } };
}

/**
 * The template base's extras, and the same of a monster: `statBlockExtras`
 * with what the entry's stated cells read (vision, supply, training,
 * reproduction, values, battle rating, the class a creature casts as) laid over it.
 * @param {object} node the executed entry
 * @returns {object}
 */
export function templateBaseExtras(node) {
  return { ...statBlockExtras(node), ...cellsOf(node).extras, ...hitDiceCasting(node) };
}
