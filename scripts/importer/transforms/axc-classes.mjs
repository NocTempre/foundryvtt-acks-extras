/**
 * Stage 2 transform: what the page states of the three ACKS I beastman classes of
 * the AXIOMS Compendium (CC pp. 49 to 57) beyond the facts every class of its book
 * states (`class-facts.mjs` composes them). It reads the executed class node
 * only: it opens no book, parses no prose and matches no word.
 *
 * The class is printed one to one, so nothing is derived: the levels, the damage
 * column, the five saves and the attack throw are the class tables' own reads
 * (`class-tables.mjs`), and the chassis stays blank. This file adds:
 * - the rungs the page prints in brackets, which the page holds back from the
 *   class's first level: their `value` is blank (a blank rung reads as 0) and
 *   their text stays as printed;
 * - the race powers (`RACE_POWERS`): one first-level award for each power the page
 *   lists for the race, by the ids the cookbook rows hold, the mystic paths aside.
 * The class states no proficiency gains and no cleave rule, so none is written.
 *
 * Page references: CC pp. 48 to 51 (orc), 51 to 54 (bugbear), 55 to 57 (kobold), as PDF pages.
 */

/** The cookbook ids this transform serves; the Wizard of the same book states neither a held rung nor a race power. */
export const CLASSES = Object.freeze(["def.class.orcWarrior", "def.class.bugbearWarrior", "def.class.koboldWarrior"]);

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

/**
 * The race powers each class is awarded at its first level, by class id: the
 * named run-ins of the page's race lists (CC pp. 48 and 49 orc, 51 and 52
 * bugbear, 55 and 56 kobold). Each id is a `kind.power` row of
 * `register/axc/p48-p56-powers.json`, read for its own text; the kobold's
 * Easily Encumbered is the library's existing entry. The mystic paths are not
 * awarded: each is a power document with its text, and a path opens at a level
 * of its own, which a first-level award cannot state.
 */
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
 * What the page states of one beastman class beyond the facts every listed class
 * states (`class-facts.mjs`): the race powers and the rungs the page holds back.
 * @param {object} c
 * @param {string} c.id the class's cookbook id
 * @param {object} c.node the executed class entry
 * @returns {{heldRungs: Array<{key: string, atLevel: number}>, awards: object[]}} `heldRungs` are the progression
 *   cells the page prints in brackets, a rung of the ladder under `key`; `awards` the race powers, at the first level;
 *   both empty for a class that is not one of the three
 */
export function raceFacts({ id, node }) {
  if (!CLASSES.includes(id)) return { heldRungs: [], awards: [] };
  const heldRungs = [];
  for (const row of node?.fields?.progression?.rows ?? []) {
    const atLevel = Number.parseInt(row?.label, 10);
    if (!Number.isInteger(atLevel)) continue;
    for (const [key, value] of Object.entries(row.cells ?? {})) if (isHeld(value)) heldRungs.push({ key, atLevel });
  }
  const awards = (RACE_POWERS[id] ?? []).map((ref) => ({ atLevel: 1, kind: "fixed", ref, name: "", note: RACIAL_NOTE }));
  return { heldRungs, awards };
}
