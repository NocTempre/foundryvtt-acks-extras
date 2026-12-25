// @ts-check
/**
 * What a rolled scroll or treasure map holds: its spells and its language, or
 * where it leads and its clues, thrown on the imported lists. Pure: the tables,
 * the roller and the spells are passed in. A list that is not imported leaves
 * its part out, and a level no spell answers leaves the spell for the Judge.
 */
import { parseDice } from "../treasure/hoard-logic.mjs";
import { walkChain } from "./chain-logic.mjs";

/** @typedef {import("../importer/transforms/item-contents.mjs").Holds} Holds */
/** @typedef {(expr: string) => {total: number, sides: number} | Promise<{total: number, sides: number}>} Roller */
/** @typedef {{die: string, total: number}} Thrown */
/** @typedef {{fields: Record<string, unknown>, thrown: Thrown}} Drawn a row of an imported list, with the throw that found it */
/** @typedef {{name: string, uuid: string, ritual: boolean, levels: Record<string, number | null>}} Spell `levels` by tradition */
/** @typedef {{level: number | null, leveled: Thrown | null, name: string, uuid: string, picked: Thrown | null}} ScrollSpell */
/** @typedef {{kind: "scroll", tradition: string, traditionThrown: Thrown, language: Drawn | null, spells: ScrollSpell[]}} ScrollPart */
/** @typedef {{detail: Drawn, content: Drawn, obscurity: Drawn, hidden: Drawn | null}} Clue */
/** @typedef {{kind: "map", place: Drawn | null, clues: Clue[]}} MapPart */
/** @typedef {{holds: Holds, counted: Thrown | null, parts: (ScrollPart | MapPart)[]}} Contents */
/** @typedef {{tables: Record<string, Record<string, unknown>> & {captions?: Record<string, string>}, roll: Roller, spells?: Spell[]}} World */

/** The two kinds of spell scroll, one as likely as the other. */
export const TRADITIONS = Object.freeze(["arcane", "divine"]);

/** How often a language no arcane scroll is written in is thrown again. */
const MAX_THROWS = 50;

/**
 * One row of an imported list, or null where the list cannot be rolled.
 * @param {string} from
 * @param {World} world
 * @returns {Promise<Drawn | null>}
 */
async function draw(from, { tables, roll }) {
  const { steps, error } = await walkChain({ tables, from, roll });
  const step = /** @type {{fields: Record<string, unknown>, die: string, total: number} | undefined} */ (steps.at(-1));
  return error || !step ? null : { fields: step.fields, thrown: { die: step.die, total: step.total } };
}

/**
 * @param {number} faces
 * @param {Roller} roll
 * @returns {Promise<Thrown>}
 */
async function throwDie(faces, roll) {
  const die = `1d${faces}`;
  const { total } = await roll(die);
  return { die, total };
}

/**
 * The spell-level list for the levels a scroll has left: the highest figure
 * that heads a column and is not more than what is left.
 * @param {World["tables"]} tables
 * @param {number} left
 * @returns {string | null}
 */
function levelList(tables, left) {
  const heads = Object.keys(tables["scrollSpellLevels"] ?? {}).map((key) => {
    const id = `scrollSpellLevels.${key}`;
    return { id, from: Number.parseInt(tables.captions?.[id] ?? "", 10) };
  });
  const open = heads.filter(({ from }) => from <= left).sort((a, b) => b.from - a.from);
  return open[0]?.id ?? null;
}

/**
 * One spell of a level, any of them as likely as another; no name where none is held.
 * @param {number | null} level
 * @param {Thrown | null} leveled
 * @param {{tradition: string, ritual: boolean}} of
 * @param {World} world
 * @returns {Promise<ScrollSpell>}
 */
async function pickSpell(level, leveled, { tradition, ritual }, { roll, spells = [] }) {
  const fit = level === null ? [] : spells.filter((spell) => spell.ritual === ritual && spell.levels[tradition] === level);
  const picked = fit.length > 1 ? await throwDie(fit.length, roll) : null;
  const spell = fit[(picked?.total ?? 1) - 1];
  return { level, leveled, name: spell?.name ?? "", uuid: spell?.uuid ?? "", picked };
}

/**
 * @param {Holds} holds
 * @param {World} world
 * @returns {Promise<ScrollPart>}
 */
async function rollScroll(holds, world) {
  const traditionThrown = await throwDie(TRADITIONS.length, world.roll);
  const tradition = TRADITIONS[traditionThrown.total - 1] ?? "arcane";
  let language = await draw("scrollLanguages.bands", world);
  if (tradition === "arcane") {
    for (let n = 1; language?.fields["notArcane"] === true && n < MAX_THROWS; n++) language = await draw("scrollLanguages.bands", world);
  }
  /** @type {ScrollSpell[]} */
  const spells = [];
  const ritual = holds.ritual !== undefined;
  if (ritual) spells.push(await pickSpell(holds.ritual ?? null, null, { tradition, ritual }, world));
  let left = holds.levels ?? 0;
  while (left > 0) {
    const list = levelList(world.tables, left);
    const drawn = list ? await draw(list, world) : null;
    const level = Number(drawn?.fields["level"]) || 0;
    if (!drawn || level <= 0) break;
    spells.push(await pickSpell(level, drawn.thrown, { tradition, ritual }, world));
    left -= level;
  }
  return { kind: "scroll", tradition, traditionThrown, language, spells };
}

/**
 * One clue: three throws on one list, for how full it is, what it is about and
 * how plain, and a fourth on the list a hidden clue's row names.
 * @param {World} world
 * @returns {Promise<Clue | null>}
 */
async function rollClue(world) {
  const from = "treasureMaps.clueSpecifics";
  const detail = await draw(from, world);
  const content = await draw(from, world);
  const obscurity = await draw(from, world);
  if (!detail || !content || !obscurity) return null;
  const mask = obscurity.fields["mask"];
  return { detail, content, obscurity, hidden: typeof mask === "string" ? await draw(`treasureMaps.${mask}`, world) : null };
}

/**
 * @param {World} world
 * @returns {Promise<MapPart>}
 */
async function rollMap(world) {
  const place = await draw("treasureMaps.contents", world);
  const counted = await draw("treasureMaps.contents", world);
  /** @type {Clue[]} */
  const clues = [];
  for (let n = Number(counted?.fields["clues"]) || 0; n > 0; n--) {
    const clue = await rollClue(world);
    if (clue) clues.push(clue);
  }
  return { kind: "map", place, clues };
}

/**
 * What a rolled row holds: one part for each scroll or map it gives.
 * @param {Holds} holds the row's `holds`
 * @param {World} world
 * @returns {Promise<Contents>}
 */
export async function rollContents(holds, world) {
  const dice = holds.count && parseDice(holds.count) ? holds.count : null;
  const counted = dice ? { die: dice, total: (await world.roll(dice)).total } : null;
  /** @type {(ScrollPart | MapPart)[]} */
  const parts = [];
  for (let n = counted?.total ?? 1; n > 0; n--) parts.push(holds.kind === "map" ? await rollMap(world) : await rollScroll(holds, world));
  return { holds, counted, parts };
}
