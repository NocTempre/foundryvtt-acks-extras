/**
 * Stage 2 transform: a class of a book whose classes state every fact the binder
 * reads, to the facts the class binder takes (`bindClass`'s `recipe`). It reads
 * the executed class node, the entry's spans and the ability surface index only:
 * it opens no book, parses no prose and matches no word.
 *
 * The recipe holds what the binder would otherwise read from the class's progression,
 * save and attack tables, proficiency list, abilities column and award patterns, and
 * the binder's readers of those stand down for these classes (the templates' abilities
 * and gear are their own transforms'; the training grid, the hit die and the maximum
 * level stay the binder's):
 * - the tables (`class-tables.mjs`): levels, ladders, spell-slot rows, saves and
 *   attack throws, read by their column keys, and the rebuke grid's ladders (`gridLadders`);
 * - key attributes, requirements, cleave rule, proficiency gains (one `{atLevel, kind}`
 *   per award), tongues and the count of open language picks, by the spans of the entry's `reads`
 *   (`textClassRecipe`);
 * - the level and the copies of each of the entry's awards, by the `at` and `copies` spans of the award (`awardFacts`):
 *   a span that does not read leaves the award's level unresolved or its count one, warned;
 * - each template row's name and bracketed annotation, by the spans of `templateNames`
 *   over the folded name cell (`readTemplateName`): a row whose spans do not hold the
 *   cell's shape is left blank, warned;
 * - the path groups: the variant table's options where the entry states `training.options`
 *   (read from the executed rows by their own positions), then the starting templates' group
 *   where the class has template rows;
 * - the class proficiency list, by the spans of `listProfs` over the executed
 *   list's folded text, and over the continuation's where the page turns the list
 *   over (`listProfs.more`, `profListMore`) (`text-spans.mjs`), each name answered through the ability
 *   index or its `ref`; a list whose spans do not hold the cell's shape
 *   (`profCellProblems`) is left blank, a name the index no longer holds is left
 *   out, each warned and never matched by word;
 * - what each level grants, by the spans of `abilitiesCells` over the folded cells
 *   of the abilities column (`readAbilitiesCell`): a column whose spans do not hold
 *   its cells' shape is left blank, warned;
 * - the race powers and held rungs of the three beastman classes
 *   (`axc-classes.mjs`).
 * A fact whose spans do not read is blank, never read from the sentences.
 *
 * Page references: DTC pp. 1 to 5 (the Dwarven Trader); CC pp. 24 to 27 (the
 * Wizard) and 48 to 57 (the beastman classes); AX2 pp. 164 to 175 (the four elven
 * classes); PC pp. 21 to 31 (the Elven Courtier and the Mystic); HFH pp. 21 to 26
 * (the Chosen); BTA pp. 61 to 118 (the ten dwarven classes), as PDF pages.
 */
import { MODULE_ID } from "../constants.mjs";
import { slug } from "../../lib/vocab.mjs";
import { printKey } from "../printed-name.mjs";
import {
  classTexts, awardFacts, profCellText, profCellProblems, readProfCell, abilitiesCellProblems, readAbilitiesCell,
  templateNameProblems, readTemplateName, profNameResolver,
} from "../text-spans.mjs";
import { textClassRecipe } from "./text-classes.mjs";
import { classTables, isPastMaximum } from "./class-tables.mjs";
import { raceFacts } from "./axc-classes.mjs";
import { readTrainingReads, trainingRowText } from "../training-terms.mjs";

/** The books whose classes this transform serves: their entries state `reads`, `listProfs` and `abilitiesCells`. */
export const BOOKS = Object.freeze({ rr: true, dtc: true, axc: true, ax2: true, pc: true, hfh: true, bta: true }); // silo-ok: the transform serves these books' classes; the book ids guard it

/** Whether `entry` is a class of a book listed in `BOOKS`. */
export const serves = (entry) => BOOKS[entry?.book] === true;

/**
 * The proficiency list: the refs the spans read and the printed names the index no longer holds.
 * @returns {{classProfs: string[], unresolvedProfs: string[]}}
 */
export function proficiencyList({ entry, node, surfaces, id }) {
  // The list is one text, or two where the page turns it over (`profListMore`, its spans `listProfs.more`).
  const parts = [[entry.listProfs?.entries, profCellText(node?.fields?.profList)]];
  if (entry.listProfs?.more) parts.push([entry.listProfs.more, profCellText(node?.fields?.profListMore)]);
  if (parts.some(([entries, text]) => !entries || profCellProblems(entries, text).length)) {
    console.warn(`${MODULE_ID} | ${id}: the proficiency list did not read at the stated positions, left blank`);
    return { classProfs: [], unresolvedProfs: [] };
  }
  const resolve = profNameResolver(surfaces);
  const nameOf = (ref) => surfaces.menu.find((m) => m.ref === ref && !m.alias && !m.hash)?.name;
  const classProfs = [];
  const unresolvedProfs = [];
  let drifted = 0;
  for (const [entries, text] of parts) {
    const { abilities } = readProfCell(entries, text, { resolve, nameOf });
    const held = new Set(abilities.map((a) => a.ref));
    classProfs.push(...abilities.map((a) => a.ref));
    for (const e of entries) {
      const printed = text.slice(e.name?.[0], e.name?.[1]);
      const hit = e.ref !== undefined ? { ref: e.ref } : resolve(printed);
      if (hit && held.has(hit.ref)) continue;
      // The piece as printed: the name and, where the page brackets one, its selection.
      unresolvedProfs.push(e.selection ? text.slice(e.name[0], e.selection[1] + 1) : printed);
      // A name the register states the library does not hold is expected to stay unresolved.
      if (e.unresolved !== true) drifted++;
    }
  }
  if (drifted) console.warn(`${MODULE_ID} | ${id}: ${drifted} proficienc(ies) of the list name no library entry now and stay unresolved`);
  return { classProfs, unresolvedProfs };
}

/**
 * The name and annotation of each template row.
 * @returns {Array<{name: string, annotation: string}>} one per executed template row
 */
function templateNames({ entry, node, helpers, id }) {
  const rows = node?.fields?.templates?.rows ?? [];
  return rows.map((row, i) => {
    const band = row?.cells?.band;
    const text = profCellText(row?.cells?.template);
    const list = entry.templateNames?.rows?.[i];
    if (!list || templateNameProblems(list, text).length) {
      console.warn(`${MODULE_ID} | ${id}: the name of template ${band?.min ?? i + 1}-${band?.max ?? band?.min ?? i + 1} did not read at the stated positions, left blank`);
      return { name: "", annotation: "" };
    }
    const read = readTemplateName(list, text);
    return { name: helpers.capFirst(read.name), annotation: read.annotation };
  });
}

/**
 * The path groups of a class of a listed book: the variant table's group where the entry states `training.options`
 * (one option per stated row of the executed training table, its training read from the row's cells by the
 * option's own positions, `readTrainingReads`; the header row is never listed, as no option names it; a group that
 * does not read is warned and left blank), then the starting templates' group where the class has template rows
 * (the group the class model reads its templates through), none otherwise.
 * @returns {Array<{key: string, label: string, source: string, note?: string, options: object[]}>}
 */
export function pathGroups({ entry, node, id = "" }) {
  const groups = [];
  const stated = entry?.training?.options ?? [];
  if (stated.length) {
    const rows = node?.fields?.training?.rows ?? [];
    const label = entry.training.labelHeader ?? "";
    const options = [];
    for (const [i, option] of stated.entries()) {
      const row = rows[option?.row];
      if (!row) {
        console.warn(`${MODULE_ID} | ${id}: variant option ${i} names no row of the training table, left out`);
        continue;
      }
      const { training, missing } = readTrainingReads({ reads: option.reads }, trainingRowText(row));
      if (missing.length) {
        console.warn(`${MODULE_ID} | ${id}: variant option ${i}'s training word(s) did not read at the stated positions, their groups left blank: ${missing.map((m) => `${m.group} word ${m.at}`).join("; ")}`);
      }
      options.push({ key: row.key || slug(row.label), label: row.label, note: "", training });
    }
    groups.push({ key: slug(label) || "variant", label: label || "Variant", source: "", options });
  }
  if ((node?.fields?.templates?.rows ?? []).length) groups.push({ key: "template", label: "Starting Template", source: "templates", note: "", options: [] });
  return groups;
}

/**
 * The awards of the abilities column, in the order of the progression's rows.
 * @returns {Array<{atLevel: number, kind: string, ref: string, name: string, note: string}>}
 */
function abilityAwards({ entry, node, surfaces, helpers, id }) {
  const key = entry.abilitiesLadder;
  if (!key) return [];
  const rows = node?.fields?.progression?.rows ?? [];
  const spans = entry.abilitiesCells?.rows;
  if (!Array.isArray(spans) || spans.length !== rows.length) {
    console.warn(`${MODULE_ID} | ${id}: the abilities column did not read at the stated positions, left blank`);
    return [];
  }
  const resolve = (printed) => surfaces.byKey.get(slug(printed)) ?? surfaces.byPrintKey.get(printKey(printed));
  const maximum = node.fields.maximumLevel;
  const awards = [];
  for (const [i, row] of rows.entries()) {
    const level = helpers.intFrom(row.label);
    if (level == null || (isPastMaximum(level, maximum) && helpers.intFrom(row.cells?.xp) == null)) continue;
    const cell = row.cells?.[key];
    if (cell == null) continue;
    const text = profCellText(cell);
    if (abilitiesCellProblems(spans[i], text).length) {
      console.warn(`${MODULE_ID} | ${id}: the abilities column did not read at the stated positions, left blank`);
      return [];
    }
    awards.push(...readAbilitiesCell(spans[i], text, level, resolve));
  }
  return awards;
}

/**
 * The facts of one class of a listed book.
 * @param {object} c
 * @param {object} c.entry the class's cookbook entry (`reads`, `listProfs`, `abilitiesCells`, `abilitiesLadder`, `templateNames`, `training` (`labelHeader`, `options`), `skills`)
 * @param {object} c.node the executed class entry
 * @param {{byKey: Map, byPrintKey: Map, menu: Array}} c.surfaces `abilitySurfaceIndex`
 * @param {{intFrom: Function, capFirst: Function}} c.helpers the binder's own
 * @param {string} [c.id] the class's cookbook id, for a warning
 * @returns {object|null} a `bindClass` recipe: `facts` true; the tables; the spans' key attributes, requirements, cleave
 *   rule, gains and tongues; `awardAt`, the level and the copies each of the entry's awards states; `classProfs` (refs), `unresolvedProfs` (the printed names the index no longer holds) and
 *   `abilities` (the awards of the abilities column); `awards`, the race powers the binder's caller appends after its
 *   own; `templateNames`, the name and annotation of each template row; `paths`, the class's path groups; null where
 *   the entry is not a class of a listed book or states no `reads`
 */
export function classFactsRecipe({ entry, node, surfaces, helpers, id = "" }) {
  if (!serves(entry) || !node) return null;
  const base = textClassRecipe({ entry, node, id });
  if (!base) return null;
  const { facts: awardAt, blank: awardsBlank } = awardFacts(entry.awards, classTexts(node.fields));
  if (awardsBlank.length) console.warn(`${MODULE_ID} | ${id}: award(s) ${awardsBlank.join(", ")} did not read at the stated positions, their levels and counts left unresolved`);
  const tables = classTables({ node, helpers });
  const race = raceFacts({ id, node });
  for (const { key, atLevel } of race.heldRungs) {
    const rung = tables.ladders.find((l) => l.key === key)?.values.find((v) => v.atLevel === atLevel);
    if (rung) rung.value = null;
  }
  return {
    ...base,
    ...tables,
    facts: true,
    awardAt,
    ...proficiencyList({ entry, node, surfaces, id }),
    abilities: abilityAwards({ entry, node, surfaces, helpers, id }),
    templateNames: templateNames({ entry, node, helpers, id }),
    paths: pathGroups({ entry, node, id }),
    awards: race.awards,
  };
}
