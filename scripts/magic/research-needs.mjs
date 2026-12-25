// @ts-check
/**
 * The caster level research is done at, and the one each kind of project asks
 * for (RR pp. 390-398): a level typed on the project, else the researcher's own.
 * Pure: the page's levels are the imported passages', and one not read asks
 * for nothing.
 */
import { levelFor } from "../markets/rules/magic-commission.mjs";

/**
 * @typedef {{kind: string, researcher: string, casterLevel?: number | null}} Project
 * @typedef {{spell: number | null, learn: number | null, ritual: number | null, smallItem: number | null, item: number | null}} Needs
 */

/**
 * The caster level a project's researcher works at.
 * @param {unknown} project
 * @param {unknown} levelOf
 * @returns {number | null}
 */
export function workingLevel(project, levelOf) {
  const reads = /** @type {(uuid: string, project: unknown) => number | null | undefined} */ (levelOf);
  const { casterLevel = null, researcher } = /** @type {Project} */ (project);
  return casterLevel ?? reads(researcher, project) ?? null;
}

/**
 * The lowest caster level the page lets do a kind of project, null where it is not read or the kind is a creature's.
 * @param {string} kind
 * @param {string} itemKind the magic kind of the item to be made
 * @param {unknown} read
 * @returns {number | null}
 */
function levelNeeded(kind, itemKind, read) {
  const { needs, identification } = /** @type {{needs?: Needs, identification?: {minimumLevel: number | null}}} */ (read ?? {});
  if (kind === "identify") return identification?.minimumLevel ?? null;
  if (!needs) return null;
  if (kind === "item") return needs.smallItem === null || needs.item === null ? null : levelFor(itemKind, { smallItemLevel: needs.smallItem, itemLevel: needs.item });
  return /** @type {Record<string, number | null | undefined>} */ (/** @type {unknown} */ (needs))[kind] ?? null;
}

/**
 * The level a project asks for that its researcher has not reached, null where there is none.
 * @param {unknown} project
 * @param {{level: number | null, itemKind: string, tables: unknown}} at
 * @returns {number | null}
 */
export function levelShort(project, { level, itemKind, tables }) {
  const need = levelNeeded(/** @type {Project} */ (project).kind, itemKind, tables);
  return need !== null && level !== null && level < need ? need : null;
}
