/**
 * Stage 2 transform: a class whose progression tables are pictures, to the facts
 * the class binder takes (`bindClass`'s `recipe`). It reads the executed class
 * node and the executed table nodes only: it opens no book, parses no prose and
 * matches no word. A table node holds one row per level, keyed by neutral column
 * keys (`kind.classTable`), and the class entry's `reads` point at the characters
 * of its own texts (`text-spans.mjs`).
 *
 * The recipe says where each fact comes from:
 * - experience, for levels 1 to the class's maximum, is priced from the class's
 *   build (`helpers.buildXp`) against the world's builder tables and the race
 *   cost the entry's span reads; with no tables or no cost it stays blank. A row
 *   past the maximum is a rung of its own and keeps the figure the picture prints;
 *   one that prints none is no rung;
 * - titles and hit dice are the picture's;
 * - every column that is not experience, title, hit dice, a save or the attack
 *   throw is a ladder under its column key; the slot columns (`a1`.., `d1`..) of
 *   the slots table are slot rows and its other columns ladders;
 * - saves and attack are not stored: the class lends them from its chassis;
 * - key attributes, requirements, the cleave rule and the proficiency gains are
 *   the spans' words and figures looked up in the shared tables;
 * - the class proficiency list is the spans' names answered through the ability index (`proficiencyList`).
 * A recipe is never built from part of a table read: a table that is missing,
 * empty or not the picture the entry was compiled against (its header proof)
 * gives null, and the caller passes the class over. A fact of `reads` whose
 * spans do not read is blank, and the class is built without it.
 *
 * Page references: CAT pp. 13, 14, 17, 20 (the tables), CAT p. 9 onward (the sentences).
 */
import { noteBlank } from "../blank-reads.mjs";
import { spanReader, classTexts, classFacts } from "../text-spans.mjs";
import { isPastMaximum } from "./class-tables.mjs";
import { proficiencyList } from "./class-facts.mjs";

/** The book whose classes this transform serves: its column keys and its spans are that book's. */
export const BOOK = "cat"; // The transform is one book's recipe; the book id guards it

/** The columns of a levels table that are not ladders: they are the build's, the chassis's or the row's own. */
const FIXED_COLUMNS = new Set(["xp", "title", "hd", "paralysis", "death", "blast", "implements", "spells", "attackThrow"]);

/** The skill a ladder column stands for, by column key to the skill's cookbook id. */
const SKILL_REFS = Object.freeze({
  backstab: "def.skill.backstabbing",
  hiding: "def.skill.hiding",
  sneaking: "def.skill.sneaking",
  listening: "def.skill.listening",
});

/** Whether a column key is a spell-slot column: a tradition's letter and a spell level (`a1`, `d5`). */
const isSlotColumn = (key) => key.length === 2 && "sad".includes(key[0]) && key[1] >= "1" && key[1] <= "6";

/**
 * A title with the space after its raised ordinal, a figure and two letters: the picture's reader runs those into the next word.
 *
 * @param {unknown} title
 * @returns {string}
 */
const spacedOrdinal = (title) => (typeof title === "string" ? title.replace(/(?<=\d\p{L}{2})(?=\p{L})/u, " ") : "");

/**
 * The facts of one class from its executed tables and its spans.
 * @param {object} c
 * @param {object} c.entry the class's cookbook entry (`classTables`, `reads`, `build`, `meta.chassis`)
 * @param {object} c.node the executed class entry
 * @param {{levels: object, slots?: object}} c.tables the executed table nodes by role
 * @param {{buildXp: Function, intFrom: Function, capFirst: Function}} c.helpers the binder's own
 * @param {object|null} [c.builderTables] the world's assembled class-builder tables, or null
 * @param {{byKey: Map, byPrintKey: Map, menu: Array}} c.surfaces `abilitySurfaceIndex`
 * @param {string} [c.id] the class's cookbook id, for its blank notes
 * @returns {{levels: object[], ladders: object[], slotRows: object[], requirements: object[], keyAttributes: string[],
 *   cleaves: object, gains: Array<{atLevel: number, kind: "class"|"general"}>|null, skills: object[], awards: object[], priced: object|null,
 *   classProfs: string[], unresolvedProfs: string[]}|null}
 *   `slotRows` are `{label, cells}` rows at the levels the class has; null where this
 *   is not the book's class or a table the entry names is not read
 */
export function catClassRecipe({ entry, node, tables, helpers, surfaces, builderTables = null, id = "" }) {
  if (entry?.book !== BOOK) return null;
  const roles = Object.keys(entry.classTables ?? {});
  const read = (role) => tables?.[role]?.fields?.name?.ok === true && Array.isArray(tables[role].fields.rows?.rows) && tables[role].fields.rows.rows.length > 0;
  if (!roles.includes("levels") || !roles.every(read)) return null;
  const rows = tables.levels.fields.rows.rows;
  const { buildXp, intFrom, capFirst } = helpers;
  const fields = node?.fields ?? {};
  const reads = entry.reads ?? {};
  const texts = classTexts(fields);
  const { keyAttributes, requirements, cleaves, gains, blank } = classFacts(reads, texts);

  // Experience for 1 to the maximum is the build's price; the rows past it are printed rungs.
  const max = fields.maximumLevel;
  const cost = entry.build?.race ? spanReader(texts).figure(reads.raceCost) : 0;
  const missed = cost === null ? [...blank, "raceCost"] : blank;
  if (missed.length) noteBlank(id, `${missed.join(", ")} did not read at the stated positions, left blank`);
  const priced = entry.build && builderTables && Number.isInteger(max)
    ? buildXp(entry.build, cost, builderTables, max, entry.meta?.chassis?.saves ?? "")
    : null;
  const levels = [];
  for (const row of rows) {
    const level = intFrom(row.label);
    if (level == null) continue;
    const printed = intFrom(row.cells?.xp);
    const past = isPastMaximum(level, max);
    if (past && printed == null) continue;
    levels.push({
      level,
      xp: past ? printed : (priced?.xp[level - 1] ?? null),
      title: capFirst(spacedOrdinal(row.cells?.title)),
      hd: String(row.cells?.hd ?? "").replaceAll("*", "").trim(),
    });
  }
  levels.sort((a, b) => a.level - b.level);
  const held = new Set(levels.map((l) => l.level));

  // One ladder per remaining column, a rung at every held level the cell is printed.
  const ladders = [];
  const ladderFrom = (source, skip) => {
    const keys = [...new Set(source.flatMap((row) => Object.keys(row.cells ?? {})))].filter((key) => !skip(key));
    for (const key of keys) {
      const values = [];
      for (const row of source) {
        const level = intFrom(row.label);
        const cell = row.cells?.[key];
        if (cell == null || !held.has(level)) continue;
        values.push({ atLevel: level, value: intFrom(cell), text: String(cell).trim() });
      }
      if (values.length) ladders.push({ key, values: values.sort((a, b) => a.atLevel - b.atLevel) });
    }
  };
  ladderFrom(rows, (key) => FIXED_COLUMNS.has(key));
  const slotSource = tables.slots?.fields?.rows?.rows ?? [];
  ladderFrom(slotSource, isSlotColumn);
  const slotRows = slotSource
    .filter((row) => held.has(intFrom(row.label)))
    .map((row) => ({ label: row.label, cells: Object.fromEntries(Object.entries(row.cells ?? {}).filter(([key]) => isSlotColumn(key))) }));

  const skills = ladders.filter((l) => SKILL_REFS[l.key]).map((l) => ({ ref: SKILL_REFS[l.key], ladderKey: l.key }));
  // A skill is the class's from the level its column first prints.
  const awards = ladders.filter((l) => SKILL_REFS[l.key]).map((l) => ({ atLevel: l.values[0].atLevel, kind: "fixed", ref: SKILL_REFS[l.key], name: "", note: "" }));
  return { levels, ladders, slotRows, requirements, keyAttributes, cleaves, gains, skills, awards, priced, ...proficiencyList({ entry, node, surfaces, id }) };
}
