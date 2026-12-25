// @ts-check
/**
 * The Notes tab's data: the character's notes as prose, and who thinks what of
 * them (`influence/regard.mjs`): organisations, people, animals and companies.
 */
import { seesSecrets } from "../../lib/secrets.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { subjectsOfActor } from "../../factions/standing.mjs";
import { animalRows, companiesOf, companyRow, factionRows, peopleRows, powersOf } from "../../influence/regard.mjs";

const LANG_PREFIX = "ACKS-INFLUENCE.regard";
const loc = makeLoc(LANG_PREFIX);

/** @typedef {{uuid: string, items: Iterable<{name: string}>, system: {details?: {notes?: string}}}} Character */

/**
 * Who thinks what of a character, with the rows the window holds open.
 * @param {Character} actor
 * @param {Set<string>} open
 */
function regardOf(actor, open) {
  /**
   * @template {{key: string}} Row
   * @param {Row[]} rows
   */
  const folded = (rows) => rows.map((row) => ({ ...row, open: open.has(row.key) }));
  const animals = animalRows(actor);
  const animalPowers = powersOf(actor, "animals");
  return {
    factions: folded(factionRows(actor, subjectsOfActor(actor))),
    known: [
      { title: loc("people"), note: loc("peopleNote"), shown: true, powers: powersOf(actor, "people"), rows: folded(peopleRows(actor)) },
      { title: loc("animals"), note: loc("animalsNote"), shown: animals.length > 0, powers: animalPowers, rows: folded(animals) },
    ],
    companies: folded(companiesOf(actor).map((company) => companyRow(company))),
    troopPowers: powersOf(actor, "troops"),
  };
}

/**
 * Build the tab's data (async: the notes are enriched).
 * @param {Character} actor
 * @param {{open?: Set<string>}} [options] the rows the window holds open
 */
export async function buildNotesTab(actor, { open = new Set() } = {}) {
  const source = actor.system.details?.notes ?? "";
  const html = await foundry.applications.ux.TextEditor.implementation.enrichHTML(source, { relativeTo: /** @type {never} */ (actor), secrets: seesSecrets() });
  return { notesHTML: html, notesSource: source, regard: regardOf(actor, open) };
}
