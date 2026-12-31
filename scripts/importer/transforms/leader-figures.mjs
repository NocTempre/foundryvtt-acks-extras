// @ts-check
/**
 * Stage 2 transform: the leaders, casters and dependants a creature's prose
 * gives figures for, read by position. An entry states each role and where its
 * figures stand in its own description (`leaderCells`): a leader's `ac`, `hd`,
 * `hp` and `dmg`; a dependant's `speed`, `ac`, `hp` and `morale`, or `as`, the
 * member it fights as; a caster's `as`, the role whose figures it has, with
 * `cls` and `levelDie`.
 */
import { noteBlank } from "../blank-reads.mjs";
import { valueOf } from "../../lib/placed-values.mjs";

/** @typedef {{[role: string]: import("../../lib/placed-values.mjs").Fields}} LeaderCells */
/** @typedef {{ac?: number, hd?: string, hp?: number, dmg?: number, speed?: number, morale?: number, as?: string, cls?: string, levelDie?: string}} RoleFigures */
/** @typedef {{[role: string]: RoleFigures}} Leaders by role key */

/**
 * The figures of each role a text states; a role with a place that does not read is left out and named.
 * @param {LeaderCells} cells
 * @param {string} text
 * @returns {{leaders: Leaders, problems: string[]}}
 */
export function readLeaders(cells, text) {
  /** @type {[string, unknown][]} */
  const read = Object.entries(cells).map(([role, places]) => [role, valueOf(places, text, String)]);
  return {
    leaders: /** @type {Leaders} */ (Object.fromEntries(read.filter(([, figures]) => figures !== undefined))),
    problems: read.filter(([, figures]) => figures === undefined).map(([role]) => `${role} does not read`),
  };
}

/**
 * The leaders an executed creature's fields hold.
 * @param {unknown} node
 */
export const leadersOf = (node) => /** @type {{fields: {leaders?: Leaders}}} */ (node).fields.leaders ?? {};

/**
 * The leaders an entry states over its description, what does not read noted; undefined where it states none.
 * @param {LeaderCells|undefined} cells the entry's `leaderCells`
 * @param {string} text the description's text (`descriptionText`)
 * @param {string} id
 * @returns {Leaders|undefined}
 */
export function statedLeaders(cells, text, id) {
  if (!cells || !text) return undefined;
  const { leaders, problems } = readLeaders(cells, text);
  for (const problem of problems) noteBlank(id, problem);
  return leaders;
}
