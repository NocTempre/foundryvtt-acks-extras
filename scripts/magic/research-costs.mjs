// @ts-check
/**
 * What a research project costs by the page, for each kind whose cost follows
 * from the project: a spell by its level, a ritual by its own (to learn, or to
 * cast), an identification's flat figures and a creature by its Hit Dice and
 * abilities (RR pp. 391-398). An item's cost follows from what it does, so it
 * stays the Judge's to write. Every figure is the imported passage's.
 */
import { creatureCosts, isCreatureKind } from "./research-creature.mjs";
import { isStudy, studyDue } from "./research-study.mjs";

/**
 * @typedef {import("./research-creature.mjs").Costs} Costs
 * @typedef {{level: number, gp: number}[] | null} CostList
 * @typedef {{kind: string, level: number | null, creature: import("./research-creature.mjs").Creature, costs: Costs}} Project
 * @typedef {{spellCosts?: {material: number | null, research: number | null}, identification?: {material: number | null, research: number | null}, ritualCosts?: {learn: {material: CostList, research: CostList}, cast: {material: CostList, component: CostList, research: CostList}}}} CostTables
 */

/** The three costs, in the order of the panel. */
const COSTS = Object.freeze(/** @type {const} */ (["material", "component", "research"]));

/** @type {Costs} */
const NONE = Object.freeze({ material: null, component: null, research: null });

/**
 * A ritual's costs by its level.
 * @param {{material: CostList, component?: CostList, research: CostList} | undefined} lists
 * @param {number | null} level
 * @returns {Costs}
 */
function ritualCosts(lists, level) {
  /** @type {(list: CostList | undefined) => number | null} */
  const at = (list) => list?.find((row) => row.level === level)?.gp ?? null;
  return { material: at(lists?.material), component: at(lists?.component), research: at(lists?.research) };
}

/**
 * The costs the page gives a project, null for each it does not.
 * @param {Project} project
 * @param {unknown} read
 * @returns {Costs}
 */
function pageCosts({ kind, level, creature }, read) {
  const tables = /** @type {CostTables} */ (read ?? {});
  if (isCreatureKind(kind)) return creatureCosts(kind, creature, read);
  if (isStudy(kind)) return { ...NONE, research: studyDue(kind, level, read) };
  if (kind === "ritual") return ritualCosts(tables.ritualCosts?.cast, level);
  if (kind === "learn") return ritualCosts(tables.ritualCosts?.learn, level);
  if (kind === "identify") return { ...NONE, material: tables.identification?.material ?? null, research: tables.identification?.research ?? null };
  if (kind !== "spell" || level === null) return NONE;
  const each = (/** @type {number | null | undefined} */ gp) => (gp === null || gp === undefined ? null : gp * level);
  return { ...NONE, material: each(tables.spellCosts?.material), research: each(tables.spellCosts?.research) };
}

/**
 * What a project still owes of its material cost.
 * @param {{costs: {material: number | null}, paid: {material: number | null}}} project
 * @returns {number} zero where nothing is owed or the cost is not known
 */
export const materialOwed = ({ costs, paid }) => Math.max(0, (costs.material ?? 0) - (paid.material ?? 0));

/**
 * A changed project with its costs worked again. A cost a hand typed stays: only one
 * that is blank, or is still what the earlier project's came to, is written.
 * @param {unknown} earlier null for a project being started
 * @param {unknown} changed
 * @param {unknown} tables
 * @returns {unknown}
 */
export function withWorkedCosts(earlier, changed, tables) {
  const before = /** @type {Project | null} */ (earlier);
  const after = /** @type {Project} */ (changed);
  const was = before ? pageCosts(before, tables) : null;
  const now = pageCosts(after, tables);
  const costs = { ...after.costs };
  for (const key of COSTS) {
    const typed = before !== null && after.costs[key] !== before.costs[key];
    const free = costs[key] === null || costs[key] === was?.[key];
    if (!typed && free && now[key] !== null) costs[key] = now[key];
  }
  return { ...after, costs };
}
