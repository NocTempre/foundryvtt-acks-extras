// @ts-check
/**
 * The figures of the research passages that stand by themselves: what a level
 * of a researched spell costs, the caster level each kind of project asks for,
 * what a proficiency or a power adds (RR pp. 390-397), and the pages and days
 * of a study (RR pp. 146, 181-182). A figure not read is null.
 */
import { optTable } from "../lib/tables.mjs";
import { daysPerWeek } from "../lib/world-time.mjs";
import { RESEARCH_DOC_ID } from "./research-tables.mjs";

/** The document of the research tables that are read whole, as printed. */
const GRIDS_DOC_ID = "researchTables";

/** @typedef {Record<string, number | null | undefined>} Passage */

/** @type {(tableId: string) => Passage} */
const passage = (tableId) => /** @type {Passage | null} */ (/** @type {unknown} */ (optTable(RESEARCH_DOC_ID, tableId))) ?? {};

/** The Ritual Spell Repertoire table (RR 397) as the caster level each row starts at and the places it prints. */
function ritualRows() {
  /** @type {unknown} */
  const table = optTable(GRIDS_DOC_ID, "ritualRepertoire");
  const rows = Object.values(/** @type {Record<string, {label?: unknown, repertoire?: unknown}> | null} */ (table) ?? {});
  return rows.map(({ label, repertoire }) => ({ label: Number.parseInt(String(label), 10), places: Number.parseInt(String(repertoire), 10) })).filter(({ label, places }) => Number.isFinite(label) && Number.isFinite(places));
}

/** The figures in the shape the project's model reads beside `readResearchTables`. */
export function readResearchFigures() {
  const { materialPerLevel = null, researchPerLevel = null } = passage("libraryProse");
  const { spell = null } = passage("spellLevelProse");
  const { learn = null, ritual = null } = passage("ritualLevelProse");
  const { smallItemLevel: smallItem = null, itemLevel: item = null } = passage("enchanterProse");
  const { perDay: pagesPerDay = null, perRank: pagesPerRank = null, practice = null } = passage("copyProse");
  const { days: treatiseDays = null, ahead: treatiseAhead = null } = passage("treatiseProse");
  const { perLevel: pagesPerLevel = null } = passage("formulaPages");
  return {
    study: { pagesPerLevel, pagesPerDay, pagesPerRank, practiceDays: practice === null ? null : practice * daysPerWeek(), treatiseDays, treatiseAhead },
    ritualPlaces: ritualRows(),
    spellCosts: { material: materialPerLevel, research: researchPerLevel },
    needs: { spell, learn, ritual, smallItem, item },
    aids: { ...passage("aidProse"), ...passage("alchemyAidProse") },
  };
}
