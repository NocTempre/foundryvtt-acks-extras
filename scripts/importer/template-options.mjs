// @ts-check
/**
 * Where a creature template's printed cells go: the Full Monster Sheet's
 * fields a grid row fills, the speeds a body form's prose states, and the notes
 * left for the Judge where a cell has no field of its own. It reads the
 * Judge's own copy as the executor extracted it and names no creature.
 */

import { cellText } from "./cell-text.mjs";
import { statExtras, statBlockExtras } from "./transforms/stat-block.mjs";
import { blockSaves } from "./transforms/stat-block-saves.mjs";
import { blockFigures } from "./transforms/stat-block-figures.mjs";
import { parseHitDice } from "../monsters/hit-dice.mjs";
import { DAMAGE_TYPES } from "../lib/vocab.mjs";
import { TREASURE_LETTERS } from "../monsters/config.mjs";

/** @typedef {string|number|null|undefined} Cell */
/** @typedef {{[column: string]: Cell}} Cells one grid row's cells by column key */

/** The columns with no field on a creature, shown on the option in this order: which they are, not what they say. */
export const NOTE_COLUMNS = Object.freeze([
  "habitat", "hideColor", "breathWeapon", "chanceSpeech", "bme", "ccf", "caughtAsleep", "rebukedAs", "abilitiesGained",
]);

/** The type key of a creature that carries none. */
const NO_TREASURE = "None";

/**
 * The treasure a cell lists as letters: the first is the creature's type and
 * the rest its further types. A dash is no treasure. Null where the cell holds
 * anything but letters, which is then kept as printed.
 * @param {unknown} cell
 * @returns {{type: string, others: {type: string, hoards: null, per: string, note: string}[]}|null}
 */
export function treasureLetters(cell) {
  const text = cellText(cell).trim().toUpperCase();
  if (/^[-–—]$/u.test(text)) return { type: NO_TREASURE, others: [] };
  const [type = "", ...others] = text.split(/\s*,\s*/u);
  if ([type, ...others].some((letter) => !Object.hasOwn(TREASURE_LETTERS, letter))) return null;
  return { type, others: others.map((letter) => ({ type: letter, hoards: null, per: "", note: "" })) };
}

/**
 * The base's defenses with the damage types an option adds. The whole list is
 * written, since an option's list replaces the base's.
 * @param {Cell} cell
 * @param {{defenses?: {immunities?: {damage?: string[]}}}} base the template base's extras
 */
function immunitiesOf(cell, base) {
  const words = String(cell ?? "").toLowerCase().split(/[^a-z]+/u).filter((word) => Object.hasOwn(DAMAGE_TYPES, word));
  if (!words.length) return {};
  return { defenses: { immunities: { damage: [...new Set([...(base.defenses?.immunities?.damage ?? []), ...words])] } } };
}

/**
 * The sheet fields one grid row fills beside the system's own: size, mass,
 * load, speeds, rating, save class, lair chance, encounter lines, immunities
 * and further treasure.
 * @param {Cells} cells
 * @param {{hitDice?: Cell, base?: object}} [context] the row's rating, and the template base's extras
 * @returns {{[key: string]: unknown}}
 */
export function optionExtras(cells, { hitDice, base = {} } = {}) {
  const stats = { ...cells, hitDice, size: cells["size"] ? { text: String(cells["size"]) } : undefined, type: undefined };
  const figures = /** @type {{hd?: object, encounter?: object}} */ (statExtras(stats));
  const lines = /** @type {{encounter?: object}} */ (statBlockExtras({ fields: { stats } }));
  const { saveAs } = blockSaves(stats);
  const encounter = { ...lines.encounter, ...figures.encounter };
  const others = treasureLetters(cells["treasureType"])?.others ?? [];
  return {
    ...blockFigures(stats).extras,
    ...(figures.hd ? { hd: figures.hd } : {}),
    ...(saveAs ? { saveAs } : {}),
    ...(Object.keys(encounter).length ? { encounter } : {}),
    ...immunitiesOf(cells["immunity"], base),
    ...(others.length ? { treasure: { others } } : {}),
  };
}

/**
 * A template base without the lines that hold no figure ("varies by <axis>"):
 * the options carry it. A treasure type is one letter, and an encounter rolls
 * or counts its creatures.
 * @param {{details?: {treasure?: {type?: string}}}} system
 * @param {{encounter?: {[place: string]: {[state: string]: {noun?: string, number?: string}}}}} extras
 */
export function dropVaries(system, extras) {
  const type = system.details?.treasure?.type;
  if (type && type !== NO_TREASURE && !Object.hasOwn(TREASURE_LETTERS, type)) delete system.details?.treasure;
  for (const place of Object.values(extras.encounter ?? {})) {
    for (const line of Object.values(place)) if (line.noun && !line.number) line.noun = "";
  }
}

/** @typedef {[number, number]} Span */

/**
 * The share of its Hit Dice a creature casts at, from the two figures of the
 * fraction the entry states in its description: all of them where it states
 * none, and null where the entry says nothing or a span holds no figure.
 * @param {{part?: Span, whole?: Span}|undefined} stated
 * @param {string} prose
 * @returns {number|null}
 */
export function casterShareOf(stated, prose) {
  if (!stated) return null;
  if (!stated.part || !stated.whole) return 1;
  const share = Number(prose.slice(...stated.part)) / Number(prose.slice(...stated.whole));
  return share > 0 && share <= 1 ? share : null;
}

/**
 * The level a creature of a rating casts at, by the share of its Hit Dice: at
 * least one, and null where the prose gave no share or the rating is unread.
 * @param {unknown} hitDice
 * @param {number|null} share
 * @returns {number|null}
 */
export function castingLevel(hitDice, share) {
  const count = /** @type {{count: number}|null} */ (parseHitDice(hitDice))?.count;
  return share !== null && count ? Math.max(1, Math.floor(count * share)) : null;
}
