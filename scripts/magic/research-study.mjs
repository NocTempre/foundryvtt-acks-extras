// @ts-check
/**
 * Work on what is already written: a spell formula copied, a spell practised
 * into a repertoire (RR 181-182) and a treatise read (RR 146). Each is a research project counted in
 * pages or days instead of gold, with no facility, cost, throw or assistant.
 * Pure: every figure is the imported passage's, and one not read is null.
 */

/** The kinds of study; a project's `costs.research` holds what one is due, in its own unit. */
export const STUDY = Object.freeze({ copy: "copy", practice: "practice", read: "read" });

/** The kinds that put a spell in a repertoire, and so may push another out. */
const REPERTOIRE_KINDS = Object.freeze(["practice", "learn"]);

/** @typedef {{pagesPerLevel: number | null, pagesPerDay: number | null, pagesPerRank: number | null, practiceDays: number | null, treatiseDays: number | null, treatiseAhead: number | null}} StudyFigures */

/** @type {(tables: unknown) => Partial<StudyFigures>} */
const figuresOf = (tables) => /** @type {{study?: StudyFigures} | null} */ (tables)?.study ?? {};

/**
 * @param {unknown} kind
 * @returns {boolean}
 */
export const isStudy = (kind) => Object.values(STUDY).some((one) => one === kind);

/**
 * Whether a project's success puts a spell in its researcher's repertoire.
 * @param {string} kind
 */
export const fillsRepertoire = (kind) => REPERTOIRE_KINDS.includes(kind);

/**
 * What a study is due: the pages of a formula, or days.
 * @param {string} kind
 * @param {number | null} level the spell's
 * @param {unknown} tables
 * @returns {number | null}
 */
export function studyDue(kind, level, tables) {
  const { pagesPerLevel = null, practiceDays = null, treatiseDays = null } = figuresOf(tables);
  if (kind === STUDY.practice) return practiceDays;
  if (kind === STUDY.read) return treatiseDays;
  return level === null || pagesPerLevel === null ? null : level * pagesPerLevel;
}

/**
 * Whether a treatise is too far past its reader to be understood; never while the ranks a reader may reach ahead are not read.
 * @param {{subject: string, rank: number, own: number} | null} treatise
 * @param {unknown} tables
 */
export function treatisePast(treatise, tables) {
  const { treatiseAhead = null } = figuresOf(tables);
  return treatise !== null && treatise.subject !== "" && treatiseAhead !== null && treatise.rank > treatise.own + treatiseAhead;
}

/**
 * What one dedicated day adds to a study: pages for a copyist, else the day itself.
 * @param {string} kind
 * @param {number} ranks the copyist's ranks in a scribe's art
 * @param {unknown} tables
 * @returns {number | null}
 */
function studyRate(kind, ranks, tables) {
  if (kind !== STUDY.copy) return 1;
  const { pagesPerDay = null, pagesPerRank = null } = figuresOf(tables);
  if (pagesPerDay === null || (ranks > 0 && pagesPerRank === null)) return null;
  return pagesPerDay + ranks * (pagesPerRank ?? 0);
}

/**
 * Whether a project is a study.
 * @param {unknown} project
 */
export const studies = (project) => isStudy(/** @type {{kind?: unknown}} */ (project).kind);

/**
 * Whether a day is asked of a study at a pace it does not count: a dedicated day alone does.
 * @param {unknown} project
 * @param {string} op
 * @param {unknown} args
 */
export const refusesPace = (project, op, args) => studies(project) && op.startsWith("post") && ![undefined, null, "dedicated"].includes(/** @type {{pace?: string | null}} */ (args).pace);

/**
 * A study's one worker, in the shape of a project's participants.
 * @param {unknown} project
 * @param {(uuid: string) => number} [scribeRanksOf]
 * @param {unknown} [tables]
 * @returns {{uuid: string, role: "researcher", level: null, rate: number | null, counts: true, why: string} | null} null for any other project
 */
export function studentOf(project, scribeRanksOf = () => 0, tables = null) {
  const { kind, researcher } = /** @type {{kind: string, researcher: string}} */ (project);
  return isStudy(kind) ? { uuid: researcher, role: "researcher", level: null, rate: studyRate(kind, scribeRanksOf(researcher), tables), counts: true, why: "" } : null;
}

/**
 * The most rituals of a level a repertoire holds (RR 397): the printed row for the caster level and the key attribute's bonus.
 * @param {{label: number, places: number}[]} rows
 * @param {number | null} level
 * @param {number} bonus
 * @returns {number | null} null where no row is read for the level
 */
export function ritualPlaces(rows, level, bonus) {
  const row = rows.filter(({ label }) => level !== null && label <= level).toSorted((a, b) => b.label - a.label)[0];
  return row ? row.places + Math.max(0, bonus) : null;
}
