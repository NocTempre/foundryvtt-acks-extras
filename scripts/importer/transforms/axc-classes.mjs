/**
 * Stage 2 transform: the three ACKS I beastman classes of the AXIOMS Compendium
 * (CC pp. 49 to 57), to the facts the class binder takes (`bindClass`'s `recipe`)
 * and the three the binder does not take from a recipe. It reads the executed
 * class node, the entry's `reads` and `listProfs` and the ability surface index
 * only: it opens no book, parses no prose and matches no word.
 *
 * The class is printed one to one, so nothing is derived: the levels, the damage
 * column, the five saves and the attack throw are the binder's own reads of the
 * entry's tables, and the chassis stays blank. The recipe adds what a sentence
 * states by position (`textClassRecipe`: key attributes and requirements) and:
 * - the class proficiency list, read by the spans of `listProfs` over the
 *   executed list's folded text (`text-spans.mjs`), each name answered through the
 *   ability index or its `ref`; a list whose spans do not hold the cell's shape
 *   (`profCellProblems`) is left blank, a name the index no longer holds is left
 *   out, each warned and never matched by word;
 * - the rungs the page prints in brackets, which the page holds back from the
 *   class's first level: their `value` is blank (a blank rung reads as 0) and
 *   their text stays as printed;
 * - the race powers (`RACE_POWERS`): one first-level award for each power the page
 *   lists for the race, by the ids the cookbook rows hold, the mystic paths aside.
 * The class states no proficiency gains and no cleave rule, so none is written.
 *
 * Page references: CC pp. 48 to 51 (orc), 51 to 54 (bugbear), 55 to 57 (kobold), as PDF pages.
 */
import { MODULE_ID } from "../constants.mjs";
import { profCellText, profCellProblems, readProfCell } from "../text-spans.mjs";
import { textClassRecipe } from "./text-classes.mjs";
import { slug } from "../../lib/vocab.mjs";

/** The book whose classes this transform serves: its column keys and its spans are that book's. */
export const BOOK = "axc"; // silo-ok: the transform is one book's recipe; the book id guards it

/** The cookbook ids this transform serves; the Wizard of the same book is read by `textClassRecipe` alone. */
export const CLASSES = Object.freeze(["def.class.orcWarrior", "def.class.bugbearWarrior", "def.class.koboldWarrior"]);

/**
 * The race powers each class is awarded at its first level, by class id: the
 * named run-ins of the page's race lists (CC pp. 48 and 49 orc, 51 and 52
 * bugbear, 55 and 56 kobold). Each id is a `kind.power` row of
 * `register/axc/p48-p56-powers.json`, read for its own text; the kobold's
 * Easily Encumbered is the library's existing entry. The mystic paths are not
 * awarded: each is a power document with its text, and a path opens at a level
 * of its own, which a first-level award cannot state.
 */
/**
 * The mystic paths each race's page lists, by class id: power documents read for
 * their own text and never awarded (`RACE_POWERS` says why). Listed so the
 * cookbook rows this transform serves are named in one place.
 */
export const RACE_PATHS = Object.freeze({
  "def.class.orcWarrior": Object.freeze(["def.power.axcOrcPathOfTheShaman", "def.power.axcOrcPathOfTheWitchDoctor"]),
  "def.class.bugbearWarrior": Object.freeze(["def.power.axcBugbearPathOfTheShaman", "def.power.axcBugbearPathOfTheWitchDoctor"]),
  "def.class.koboldWarrior": Object.freeze(["def.power.axcKoboldPathOfTheShaman", "def.power.axcKoboldPathOfTheWitchDoctor"]),
});

export const RACE_POWERS = Object.freeze({
  "def.class.orcWarrior": Object.freeze([
    "def.power.axcOrcBestialTongues",
    "def.power.axcOrcFearsomeSize",
    "def.power.axcOrcSturdy",
    "def.power.axcOrcSubterranean",
    "def.power.axcOrcUnempathic",
  ]),
  "def.class.bugbearWarrior": Object.freeze([
    "def.power.axcBugbearBattleborn",
    "def.power.axcBugbearBestialTongues",
    "def.power.axcBugbearFearsomeSize",
    "def.power.axcBugbearNaturallyStealthy",
    "def.power.axcBugbearShaggyHide",
    "def.power.axcBugbearSturdy",
    "def.power.axcBugbearSubterranean",
    "def.power.axcBugbearUnempathic",
  ]),
  "def.class.koboldWarrior": Object.freeze([
    "def.drawback.easilyEncumbered",
    "def.power.axcKoboldBestialTongues",
    "def.power.axcKoboldSmallButFierce",
    "def.power.axcKoboldSubterranean",
    "def.power.axcKoboldUnempathic",
  ]),
});

/** The note on a race power's award: the class sheet files an award so noted under its racial traits. */
const RACIAL_NOTE = "Racial trait";

/** Whether a progression cell is the bracketed form the page uses for a rung it holds back. */
const isHeld = (cell) => String(cell ?? "").trim().startsWith("(");

/**
 * The facts of one beastman class.
 * @param {object} c
 * @param {object} c.entry the class's cookbook entry (`reads`, `listProfs`)
 * @param {object} c.node the executed class entry
 * @param {{byKey: Map<string, {ref: string, name: string}>, menu: Array<{ref: string, name: string, alias: boolean, hash?: string}>}} c.surfaces `abilitySurfaceIndex`
 * @param {string} [c.id] the class's cookbook id, for a warning
 * @returns {object|null} a `bindClass` recipe with `classProfs` (refs), `unresolvedProfs` (the printed names the
 *   index no longer holds), `heldRungs` (`{key, atLevel}`) and `awards` (the race powers, at the first level);
 *   null where this is not one of the classes
 */
export function axcClassRecipe({ entry, node, surfaces, id = "" }) {
  if (entry?.book !== BOOK || !CLASSES.includes(id)) return null;
  const base = textClassRecipe({ entry, node, id });
  if (!base) return null;
  const cell = node?.fields?.profList;
  const map = entry.listProfs;
  let classProfs = [];
  const unresolvedProfs = [];
  const text = profCellText(cell);
  if (!map?.entries || profCellProblems(map.entries, text).length) {
    console.warn(`${MODULE_ID} | ${id}: the proficiency list did not read at the stated positions, left blank`);
  } else {
    const resolve = (name) => surfaces.byKey.get(slug(name)) ?? null;
    const nameOf = (ref) => surfaces.menu.find((m) => m.ref === ref && !m.alias && !m.hash)?.name;
    const { abilities } = readProfCell(map.entries, text, { resolve, nameOf });
    classProfs = abilities.map((a) => a.ref);
    const held = new Set(abilities.map((a) => a.ref));
    for (const e of map.entries ?? []) {
      const printed = text.slice(e.name?.[0], e.name?.[1]);
      const hit = e.ref !== undefined ? { ref: e.ref } : resolve(printed);
      if (!hit || !held.has(hit.ref)) unresolvedProfs.push(printed);
    }
    if (unresolvedProfs.length) console.warn(`${MODULE_ID} | ${id}: ${unresolvedProfs.length} proficienc(ies) of the list name no library entry now and stay unresolved`);
  }
  const heldRungs = [];
  for (const row of node?.fields?.progression?.rows ?? []) {
    const atLevel = Number.parseInt(row?.label, 10);
    if (!Number.isInteger(atLevel)) continue;
    for (const [key, value] of Object.entries(row.cells ?? {})) if (isHeld(value)) heldRungs.push({ key, atLevel });
  }
  const awards = (RACE_POWERS[id] ?? []).map((ref) => ({ atLevel: 1, kind: "fixed", ref, name: "", note: RACIAL_NOTE }));
  return { ...base, classProfs, unresolvedProfs, heldRungs, awards };
}

/**
 * The node with its proficiency list blanked, for the binder to take instead of
 * the node it was given, so its word reader runs on nothing. A shallow copy: the
 * cached node is never changed.
 * @param {object} node the executed class entry
 * @returns {object}
 */
export function withoutProfList(node) {
  if (!node?.fields) return node;
  return { ...node, fields: { ...node.fields, profList: "", profListMore: "" } };
}

/**
 * Writes the recipe's list and held rungs onto the built class.
 * @param {{system: {inventory: object, unresolvedProfs: string[], ladders: object[]}}} built `bindClass`'s result
 * @param {{classProfs: string[], unresolvedProfs: string[], heldRungs: Array<{key: string, atLevel: number}>}} recipe from `axcClassRecipe`
 */
export function setAxcFacts(built, recipe) {
  built.system.inventory.classProfs = [...recipe.classProfs];
  built.system.unresolvedProfs = [...recipe.unresolvedProfs];
  for (const { key, atLevel } of recipe.heldRungs) {
    const rung = built.system.ladders.find((l) => l.key === key)?.values.find((v) => v.atLevel === atLevel);
    if (rung) rung.value = null;
  }
}
