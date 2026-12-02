/**
 * The five save targets a monster's "Saves as" class and level stand for, read
 * from what the Judge's own books supplied: the fighter's line from the
 * `monsters` registry document's `fighterSaves` table (the one line the book
 * runs from level 0 up, RR ch. 6, Saving Throw Tables), any other class from
 * the progression its class item publishes (`classes/registry.mjs`
 * `publishedBands`). Nothing in source states a target: where nothing is
 * imported for the class and level the answer is null, never a stand-in row.
 * Foundry-free.
 */
import { bracketRow, getDoc, hasDoc } from "../lib/tables.mjs";
import { publishedBands } from "../classes/registry.mjs";
import { SAVE_CLASSES } from "./config.mjs";

/** The registry document the fighter line is read from. */
const MONSTERS_DOC = "monsters";

/** The class key whose line the monster table holds; a creature stating no class saves on it by its Hit Dice. */
const FIGHTER = "fighter";

/** The abbreviation a creature that saves as a normal human prints; its class is the fighter's at level 0. */
const NORMAL_HUMAN = "NH";

/** The rows of the imported fighter line, or `[]` where none is imported. A row's band is `{min, max}`. */
function fighterBands() {
  if (!hasDoc(MONSTERS_DOC)) return [];
  const table = getDoc(MONSTERS_DOC)?.tables?.fighterSaves;
  const rows = Array.isArray(table) ? table : table?.rows;
  return Array.isArray(rows) ? rows : [];
}

/**
 * The class key a printed save abbreviation names (any letter case), from the
 * abbreviations `SAVE_CLASSES` carries; `NH` is the fighter. Null for a blank
 * or an abbreviation no class owns, so a caller can tell the two apart from a
 * class that simply has nothing imported.
 * @param {string} abbr
 * @returns {string|null}
 */
export function saveClassOfAbbr(abbr) {
  const want = String(abbr ?? "").trim().toUpperCase();
  if (!want) return null;
  if (want === NORMAL_HUMAN) return FIGHTER;
  return Object.entries(SAVE_CLASSES).find(([, c]) => c.abbr?.toUpperCase() === want)?.[0] ?? null;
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
  const rows = key === FIGHTER ? fighterBands() : publishedBands(key, "saves");
  const row = bracketRow(rows, at);
  if (!row) return null;
  const out = {
    paralysis: row.paralysis, death: row.death, blast: row.blast, implements: row.implements, spell: row.spells,
  };
  return Object.values(out).every(Number.isFinite) ? out : null;
}
