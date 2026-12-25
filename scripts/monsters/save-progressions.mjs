/**
 * The five save targets a monster's "Saves as" class and level stand for, read
 * from what the Judge's own books supplied: the fighter's line from the
 * `monsters` registry document's `fighterSaves` table (the one line the book
 * runs from level 0 up, RR ch. 6, Saving Throw Tables), any other class from
 * the progression its class item prints (`classes/registry.mjs`
 * `chassisBands`). Nothing in source states a target: where nothing is
 * imported for the class and level the answer is null, never a stand-in row.
 * Foundry-free.
 */
import { bracketRow, citeOf, getDoc, hasDoc } from "../lib/tables.mjs";
import { chassisBands } from "../classes/registry.mjs";
import { SAVE_CLASSES } from "./config.mjs";

/** The registry document the fighter line is read from. */
const MONSTERS_DOC = "monsters";

/** The class key whose line the monster table holds; a creature stating no class saves on it by its Hit Dice. */
const FIGHTER = "fighter";

/** The abbreviations a creature that saves as a normal human prints (`NM` in the first-edition books); its class is the fighter's at level 0. */
export const NORMAL_HUMAN = new Set(["NH", "NM"]);

/** The rows of the imported fighter line, or `[]` where none is imported. A row's band is `{min, max}`. */
function fighterBands() {
  if (!hasDoc(MONSTERS_DOC)) return [];
  const table = getDoc(MONSTERS_DOC)?.tables?.fighterSaves;
  const rows = Array.isArray(table) ? table : table?.rows;
  return Array.isArray(rows) ? rows : [];
}

/**
 * The class key a printed save abbreviation names (any letter case), from the
 * abbreviations `SAVE_CLASSES` carries; `NORMAL_HUMAN` is the fighter. Null for a blank
 * or an abbreviation no class owns, so a caller can tell the two apart from a
 * class that simply has nothing imported.
 * @param {string} abbr
 * @returns {string|null}
 */
export function saveClassOfAbbr(abbr) {
  const want = String(abbr ?? "").trim().toUpperCase();
  if (!want) return null;
  if (NORMAL_HUMAN.has(want)) return FIGHTER;
  return Object.entries(SAVE_CLASSES).find(([, c]) => [c.abbr, c.also].includes(want))?.[0] ?? null;
}

/**
 * The five targets of a class at a level as `{paralysis, death, blast,
 * implements, spell}` (core's save keys), or null: no class, a level that is
 * not a number, a class with no imported progression, or a level the
 * progression's pages do not reach (a class prints its own levels only; the
 * fighter line is open above its last band).
 * @param {{class: string, level: number}} saveAs
 * @returns {{paralysis: number, death: number, blast: number, implements: number, spell: number}|null}
 */
export function monsterSaveRow({ class: cls, level } = {}) {
  const key = String(cls ?? "").trim();
  const at = Number(level);
  if (!key || level == null || level === "" || !Number.isFinite(at)) return null;
  const rows = key === FIGHTER ? fighterBands() : chassisBands(key, "saves").rows;
  const row = bracketRow(rows, at);
  if (!row) return null;
  const out = {
    paralysis: row.paralysis, death: row.death, blast: row.blast, implements: row.implements, spell: row.spells,
  };
  return Object.values(out).every(Number.isFinite) ? out : null;
}

/**
 * The page `monsterSaveRow` read a class's targets from, as the importer
 * recorded it, or null where none is recorded.
 * @param {string} cls the class key
 * @returns {string|null}
 */
export function monsterSaveCite(cls) {
  const key = String(cls ?? "").trim();
  if (!key) return null;
  return (key === FIGHTER ? citeOf(MONSTERS_DOC, "fighterSaves") : chassisBands(key, "saves").cite) ?? null;
}

/** The five save keys, core's own. */
const TARGET_KEYS = Object.freeze(["paralysis", "death", "blast", "implements", "spell"]);

/** A submitted target as a number, or null for a blank or a non-number. */
const typedNumber = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * Whether a creature's five stored targets are core's untouched initial row.
 * Nothing was ever written to them, so a surface reads them as blank.
 * @param {Record<string, number>} held the stored targets
 * @param {Record<string, number>} initials the schema's initial targets
 */
export function untouchedSaves(held = {}, initials = {}) {
  return TARGET_KEYS.every((k) => Number.isFinite(initials[k]) && held[k] === initials[k]);
}

/**
 * What a submit writes into the five save targets while Saves As may resolve
 * to an imported row. Priority is hand-set, then import: a figure the Judge
 * typed (a submitted target that differs from the stored one) is written as
 * typed, and a target that follows the row takes the new row. A target follows
 * the row while the creature's five are core's untouched row, or while it
 * equals the row the stored Saves As gave; any other stored figure is hand-set
 * and stays. Foundry-free.
 * @param {object} input
 * @param {Record<string, number>} input.held the stored targets
 * @param {Record<string, number>} input.initials the schema's initial targets
 * @param {Record<string, number|string|null>} input.typed the submitted targets (blank where an input was empty)
 * @param {object|null} input.before the row the stored Saves As gave, or null
 * @param {object|null} input.after the row the submitted Saves As gives, or null
 * @returns {Record<string, number>} the targets to write, by key
 */
export function saveTargetWrites({ held = {}, initials = {}, typed = {}, before = null, after = null } = {}) {
  const out = {};
  const untouched = untouchedSaves(held, initials);
  for (const key of TARGET_KEYS) {
    const at = held[key];
    const entered = typedNumber(typed[key]);
    if (entered !== null && entered !== at) {
      out[key] = entered;
      continue;
    }
    if (!after) continue;
    const handSet = Number.isFinite(at) && !untouched && !(before && at === before[key]);
    if (!handSet && at !== after[key]) out[key] = after[key];
  }
  return out;
}

/**
 * Each target as the Classification tab draws it: the figure (blank while the
 * five are core's untouched row), whether it stands in for the Saves As row
 * (`overridden`: a figure set by hand that differs from the row), and the row's
 * figure for the reset. Foundry-free.
 * @param {object} input
 * @param {Record<string, number>} input.held the stored targets
 * @param {Record<string, number>} input.initials the schema's initial targets
 * @param {object|null} input.row the row Saves As resolves to, or null
 * @returns {Record<string, {value: number|string, blank: boolean, overridden: boolean, rowValue: number|null}>}
 */
export function saveTargetView({ held = {}, initials = {}, row = null } = {}) {
  const blank = untouchedSaves(held, initials);
  return Object.fromEntries(TARGET_KEYS.map((key) => {
    const rowValue = row ? row[key] : null;
    return [key, {
      value: blank ? "" : held[key],
      blank,
      overridden: Boolean(row) && !blank && Number.isFinite(held[key]) && held[key] !== rowValue,
      rowValue,
    }];
  }));
}
