// @ts-check
/**
 * The parts of a research project's throw a hand reaches (RR ch. 8): what
 * working from a sample adds, the override board, what the card says the throw
 * was made of, and the value a learned spell's notes add to the library. The
 * callers hand over a project, a plan (`throwPlan`) and the read tables as they
 * hold them; nothing here writes.
 */
import { signed } from "../lib/frame-model.mjs";
import { askThrow, asksBoard, editedThrow, readEdit, savedChange } from "../lib/throw-dialog.mjs";
import { docOf, makeLoc } from "../lib/util.mjs";
import { LANG_PREFIX } from "./constants.mjs";
import { creationRow } from "./research-creature.mjs";
import { librarySpendShare } from "./research-tables.mjs";

/** The id a researcher's saved change to the throw is kept under. */
export const RESEARCH_THROW = "research";

const RESEARCH_PREFIX = `${LANG_PREFIX}.research`;
const loc = makeLoc(RESEARCH_PREFIX);

/**
 * @typedef {{id: string, researcher: string, kind: string, experiment?: {method?: string}, sample?: boolean, subject: {name: string}, credited: {amount: number}[], paid: {material: number | null}, costs: {material: number | null}}} Project
 * @typedef {{target: number | null, modifier: number, levelRaise: number, costRaise: number, insight: number, method: string, int: number | null, bonusRead: boolean, bonus: number, substituted: number, penalty: number | null, sample: number | null, formula: {known: boolean, used: boolean}, noThrow: string | null, aids: import("./research-aids.mjs").Aid[], changed?: string}} Plan
 * @typedef {{sample?: {bonus: number | null}, facilities?: {library?: {share: number | null}}}} Tables
 */

/**
 * What working from a sample adds to the throw: 0 without one, null while its size is not read.
 * @param {unknown} project
 * @param {unknown} tables
 * @returns {number | null}
 */
export function sampleBonus(project, tables) {
  const { sample, kind } = /** @type {Project} */ (project);
  if (sample !== true) return 0;
  if (kind === "design") return creationRow(tables, kind)?.sample ?? null;
  return /** @type {Tables | null} */ (tables)?.sample?.bonus ?? null;
}

/**
 * The plan as the throw is made: the researcher's saved change, then what a hand changed on the board.
 * @param {unknown} planned
 * @param {unknown} rawEdit read again here, since a Player's reaches the GM's client by relay
 * @param {unknown} savedOf reads the change a researcher keeps, absent where nothing can be kept
 * @param {unknown} researcher
 * @returns {Plan & {target: number}}
 */
export function handThrown(planned, rawEdit, savedOf, researcher) {
  const plan = /** @type {Plan & {target: number}} */ (planned);
  if (plan.noThrow !== null) return plan;
  const saved = /** @type {typeof savedThrow | undefined} */ (savedOf)?.(String(researcher)) ?? null;
  const { modifier, target, changed } = editedThrow(plan, readEdit(rawEdit), saved);
  return { ...plan, modifier, target: target ?? plan.target, changed };
}

/**
 * What a hand changed on the throw, for the card's line.
 * @param {unknown} plan
 * @returns {string}
 */
export const changedOf = (plan) => /** @type {Plan} */ (plan).changed ?? "";

/**
 * What a learned spell adds to the value of the library it was researched in: the
 * printed share of the gold spent on it (RR p. 391). Null where nothing is added.
 * @param {unknown} project
 * @param {number | null} library the library's value
 * @param {unknown} tables
 * @returns {{gp: number, value: number} | null}
 */
export function libraryGrowth(project, library, tables) {
  const { kind, credited, paid, costs } = /** @type {Project} */ (project);
  if (kind !== "spell" || library === null) return null;
  let spent = paid.material ?? costs.material ?? 0;
  for (const row of credited) spent += row.amount;
  /** @type {unknown} */
  const share = librarySpendShare(/** @type {Tables | null} */ (tables)?.facilities?.library, spent);
  if (typeof share !== "number" || share <= 0) return null;
  const gp = Math.round(share * 100) / 100;
  return { gp, value: library + gp };
}

/**
 * What a character's own abilities add to the throw, a text for each; one whose size is not read says so.
 * @param {unknown} aids `researchAids`
 * @returns {string[]}
 */
export const aidParts = (aids) => /** @type {import("./research-aids.mjs").Aid[]} */ (aids).map((aid) => {
  const name = loc(`aid.${aid.id}`);
  return aid.throw === null ? loc("throwPartAidUnread", { name, cite: loc("cite.aids") }) : loc("throwPartAid", { name, n: signed(aid.throw) });
});

/**
 * What a throw is made of, a text for each part that holds.
 * @param {unknown} planned
 * @param {unknown} project
 * @returns {string[]}
 */
export function throwSources(planned, project) {
  const plan = /** @type {Plan} */ (planned);
  const formula = loc(plan.formula.used ? "throwPartFormula" : "throwPartFormulaOff");
  return [
    plan.levelRaise > 0 ? loc("throwPartLevel", { n: plan.levelRaise }) : "",
    plan.costRaise > 0 ? loc("throwPartCost", { n: plan.costRaise, cite: loc(`cite.${/** @type {Project} */ (project).kind}`) }) : "",
    plan.insight > 0 ? loc("throwPartInsight", { n: plan.insight }) : "",
    plan.int === null ? "" : loc("throwPartInt", { n: signed(plan.int) }),
    plan.bonusRead ? loc("throwPartBonus", { n: plan.bonus }) : "",
    plan.substituted > 0 && plan.penalty !== null ? loc("throwPartPenalty", { n: plan.penalty, cite: loc("cite.prose") }) : "",
    plan.sample === null || plan.sample === 0 ? "" : loc("throwPartSample", { n: plan.sample }),
    ...aidParts(plan.aids),
    plan.formula.known ? formula : "",
  ].filter(Boolean);
}

/**
 * The change a researcher keeps on the throw.
 * @param {string} uuid
 * @returns {import("../lib/throw-dialog.mjs").SavedChange | null}
 */
export const savedThrow = (uuid) => savedChange(docOf(uuid), RESEARCH_THROW);

/** The tables an experiment's throw may go on to: a mishap's, and the unexpected abilities a breakthrough grants. */
const EXPERIMENT_TABLES = ["experiments.mishaps", "experiments.abilities"];

/**
 * The override board of a project's throw, its saved change kept on the researcher.
 * @param {unknown} sheet the window pressed, on the place that holds the project
 * @param {unknown} id the project's
 * @param {{recordOf: (place: unknown) => unknown, plan: (place: unknown, id: unknown) => unknown}} read the place's record, and a project's plan, null where it is gone
 * @param {unknown} event the press: a click asks nothing
 * @param {import("../lib/table-swaps.mjs").TableSwap} swap what the press puts in place of the tables an experiment may come to
 * @returns {Promise<import("../lib/throw-dialog.mjs").ThrowEdit | null>} empty where no throw is made or nothing was changed; null when nothing is to be thrown
 */
export async function askResearch(sheet, id, read, event, swap) {
  if (!asksBoard(event)) return {};
  const { actor } = /** @type {{actor: unknown}} */ (sheet);
  const project = /** @type {{projects: Project[]}} */ (read.recordOf(actor)).projects.find((p) => p.id === id);
  const plan = /** @type {Plan | null} */ (await read.plan(actor, id));
  if (!project || plan?.noThrow !== null) return {};
  const researcher = docOf(project.researcher);
  return askThrow({
    title: loc("boardTitle", { name: project.subject.name || loc(`kind.${project.kind}`) }),
    name: /** @type {{name?: string} | null} */ (researcher)?.name ?? "",
    source: throwSources(plan, project).join(" · "),
    modifier: plan.modifier,
    target: plan.target,
    holder: researcher,
    id: RESEARCH_THROW,
    tables: project.experiment?.method ? { keys: EXPERIMENT_TABLES, swap } : null,
    event,
  });
}
