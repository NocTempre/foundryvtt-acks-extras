/**
 * Stage 2 transform: the level, ladder, spell-slot, save and attack tables of a
 * class whose tables are text, to the facts the class binder takes
 * (`bindClass`'s `recipe`). It reads the executed class node's table rows only:
 * it opens no book, parses no prose and matches no word. Rows are keyed by
 * neutral column keys (`kind.class`'s tables), so a column is what its key says.
 *
 * - a progression row is a level where its label reads as a number, unless the
 *   level lies past the class's maximum and the page prints no experience for it
 *   (`isPastMaximum`): that level is open only to a state outside the class and
 *   is no rung;
 * - a level's experience, title and hit dice are the row's own; every other
 *   column that is not a save, an attack throw or a spell slot is a ladder under
 *   its column key, with a rung at every level where the cell is printed;
 * - the slot columns (`a1`.., `d1`.., `s1`..) are slot rows, kept as the cells
 *   alone for the binder to total by tradition;
 * - the saves and the attack throws are the rows of the save and attack tables,
 *   banded by level;
 * - a grid keyed on a name rather than a level (`rebuking`) is a list of grid ladders of its own
 *   (`gridLadders`), kept apart from the column ladders because a grid ladder keeps its printed label.
 */
import { intFrom } from "../importing/state.mjs";

/**
 * Every dash a page may print in an empty cell. A dash says the character
 * cannot act at that rung at all; every other non-numeric cell says the rung is
 * reached without a throw.
 */
const DASHES = new Set(["-", "‐", "‑", "‒", "–", "—", "―", "−"]);

/**
 * A grid keyed on a NAME rather than on a level, as one LADDER per row: each
 * row's cells sorted by the header's level scale into `{atLevel, value}` or
 * `{atLevel, outcome, text}` rungs. A numeric cell is a target, a dash is a
 * rung the character cannot act on, anything else non-empty is a rung reached
 * without a throw.
 *
 * The one derivation of these keys, so an ability naming a ladder and the
 * class publishing it cannot disagree about what it is called. See
 * docs/importer/DECISIONS.md, "A grid may be keyed on a name, and its cells need not be numbers (2026-08-30)".
 */
export function gridLadders(grid, prefix) {
  const scale = new Map();
  for (const [col, cell] of Object.entries(grid?.header ?? {})) {
    const at = intFrom(String(cell ?? ""));
    if (at != null) scale.set(col, at);
  }
  if (!scale.size) return [];
  const out = [];
  for (const row of grid?.rows ?? []) {
    // A footnote marker on the label is not part of the row's name.
    const name = String(row.label ?? "").replace(/[*†‡\s]+$/, "").trim();
    if (!name) continue;
    const values = [];
    for (const [col, cell] of Object.entries(row.cells ?? {})) {
      const atLevel = scale.get(col);
      if (atLevel == null) continue;
      const text = String(cell ?? "").trim();
      if (!text) continue;
      const value = intFrom(text);
      values.push(
        value != null
          ? { atLevel, value, text: "" }
          : { atLevel, value: null, outcome: DASHES.has(text) ? "none" : "auto", text },
      );
    }
    if (!values.length) continue;
    values.sort((a, b) => a.atLevel - b.atLevel);
    out.push({ key: `${prefix}${name.replaceAll(/[^A-Z0-9]/gi, "")}`, label: name, values });
  }
  return out;
}

/** The columns of a progression row that are not ladders: the level's own, the save bands and the attack throw. */
const FIXED_COLUMNS = new Set([
  "xp", "title", "hd", "band", "attackBand", "paralysis", "death", "blast", "implements", "spells", "attackThrow",
  "s1", "s2", "s3", "s4", "s5", "s6",
]);

/** Whether a column key is a spell-slot column: a tradition's letter (`s`, `a`, `d`) and a spell level (`a1`, `d5`). */
export const isSlotColumn = (key) => key.length === 2 && "sad".includes(key[0]) && key[1] >= "1" && key[1] <= "6";

/**
 * Whether a level lies past the class's printed maximum level. A level past it that the page prints no
 * experience for is no rung of the class.
 * @param {number} level
 * @param {*} maximum the node's `maximumLevel`, an integer where the page states one
 * @returns {boolean}
 */
export const isPastMaximum = (level, maximum) => Number.isInteger(maximum) && level > maximum;

/**
 * The tables of one class from its executed node.
 * @param {object} c
 * @param {object} c.node the executed class entry (`progression`, `slots`, `skillTable`, the save and attack tables)
 * @param {{intFrom: Function, capFirst: Function}} c.helpers the binder's own
 * @returns {{levels: object[], ladders: Array<{key: string, values: object[]}>, slotRows: Array<{label: *, cells: object}>,
 *   saves: object[], attack: object[], gridLadders: Array<{key: string, label: string, values: object[]}>}} `slotRows` are
 *   the slot cells of the rows at the levels the class has; `gridLadders` are the rebuke grid's ladders, labels as printed,
 *   which the binder appends after the column ladders
 */
export function classTables({ node, helpers }) {
  const { intFrom, capFirst } = helpers;
  const fields = node?.fields ?? {};
  const maximum = fields.maximumLevel;
  const levels = [];
  const ladderMap = new Map();
  const slotRows = [];
  const rung = (key, level, cell) => {
    const rungs = ladderMap.get(key) ?? [];
    rungs.push({ atLevel: level, value: intFrom(cell), text: String(cell).trim() });
    ladderMap.set(key, rungs);
  };
  for (const row of fields.progression?.rows ?? []) {
    const level = intFrom(row.label);
    if (level == null) continue;
    if (isPastMaximum(level, maximum) && intFrom(row.cells.xp) == null) continue;
    levels.push({
      level,
      xp: intFrom(row.cells.xp),
      title: capFirst(row.cells.title),
      hd: String(row.cells.hd ?? "").replaceAll("*", "").trim(),
    });
    const slots = {};
    for (const [key, cell] of Object.entries(row.cells)) {
      if (isSlotColumn(key)) slots[key] = cell;
      else if (!FIXED_COLUMNS.has(key)) rung(key, level, cell);
    }
    slotRows.push({ label: row.label, cells: slots });
  }
  // A class whose spell slots are printed in a table of their own reads them from its rows, at the levels the class has.
  for (const row of fields.slots?.rows ?? []) {
    const level = intFrom(row.label);
    if (level != null && levels.some((l) => l.level === level)) slotRows.push({ label: row.label, cells: row.cells });
  }
  // A standalone skill-progression table contributes its columns as ladders keyed by column.
  for (const row of fields.skillTable?.rows ?? []) {
    const level = intFrom(row.label);
    if (level == null) continue;
    for (const [key, cell] of Object.entries(row.cells)) if (key !== "band" && !FIXED_COLUMNS.has(key)) rung(key, level, cell);
  }
  levels.sort((a, b) => a.level - b.level);

  // One combined attack-and-saves table, or a split pair; the attack sub-table may print its own level column
  // (`attackBand`), and where it is dashed out the save band still stands on its own.
  const saves = [];
  const attack = [];
  for (const tableKey of ["attackSaves", "savesTable", "attackTable"]) {
    for (const row of fields[tableKey]?.rows ?? []) {
      const band = row.cells.band ?? { min: intFrom(row.label), max: intFrom(row.label) };
      if (band?.min == null) continue;
      const minLevel = band.min;
      const maxLevel = band.max ?? band.min;
      if (row.cells.paralysis != null || row.cells.death != null) {
        saves.push({
          minLevel, maxLevel,
          paralysis: row.cells.paralysis ?? null,
          death: row.cells.death ?? null,
          blast: row.cells.blast ?? null,
          implements: row.cells.implements ?? null,
          spells: row.cells.spells ?? null,
        });
      }
      const attackBand = "attackBand" in row.cells ? row.cells.attackBand : band;
      if (row.cells.attackThrow != null && attackBand?.min != null) {
        attack.push({ minLevel: attackBand.min, maxLevel: attackBand.max ?? attackBand.min, throw: row.cells.attackThrow });
      }
    }
  }
  return {
    levels,
    ladders: [...ladderMap.entries()].map(([key, values]) => ({ key, values })),
    slotRows,
    saves,
    attack,
    gridLadders: gridLadders(fields.rebuking, "rebuke"),
  };
}
