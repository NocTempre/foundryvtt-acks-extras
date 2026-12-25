// @ts-check
/**
 * What a construction project is reckoned from (RR 174-177), from the staging
 * records of the `sites` document. A material is known by its place in the
 * page's list, which is the procedure's; every name and figure is the page's.
 */
import { MATERIALS } from "../../domains/site-logic.mjs";

/** The document the tables join. */
export const SITES_DOC_ID = "sites";

const PROSE = Object.freeze(["crewProse", "siteProse", "crudeProse", "spellProse", "machineProse"]);

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [SITES_DOC_ID]: { materials: ["materialGrid"], complexities: ["complexityGrid"], figures: [...PROSE] },
});

/** @typedef {Record<string, string | number | null | undefined>} Cells */
/** @typedef {Record<string, unknown>} Raw */

const text = (/** @type {unknown} */ value) => (typeof value === "string" ? value.trim() : "");
const rowsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => Object.values(/** @type {Record<string, Cells> | undefined} */ (raw[id]) ?? {});

/**
 * The last figure of a cell: a price's only one, and a strength's second.
 * @param {unknown} value
 * @returns {number | null}
 */
function figure(value) {
  const last = text(value).replaceAll(",", "").match(/\d+(?:\.\d+)?/gu)?.at(-1);
  return last === undefined ? null : Number(last);
}

/**
 * The engine tables from the raw ones, none for a table with no row.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleSites(raw = {}) {
  // A row with no price heads the rows under it.
  const priced = rowsOf(raw, "materialGrid").filter((row) => figure(row["cost"]) !== null);
  const materials = MATERIALS.flatMap((material, i) => {
    const { [i]: row } = priced;
    return row ? [{ material, name: text(row["label"]).replace(/\W+$/u, ""), gpPerCf: figure(row["cost"]), lbsPerCf: figure(row["density"]), damagedAs: text(row["damagedAs"]), per: figure(row["strength"]) }] : [];
  });
  const complexities = rowsOf(raw, "complexityGrid").map((row) => ({ name: text(row["label"]), times: figure(row["times"]) }));
  const read = PROSE.flatMap((id) => Object.entries(/** @type {Cells} */ (raw[id] ?? {})));
  const figures = Object.fromEntries(read.map(([key, value]) => [key, key === "crowdedPct" ? figure(value) : value]));
  return {
    ...(materials.length > 0 ? { materials: { rows: materials } } : {}),
    ...(complexities.length > 0 ? { complexities: { rows: complexities } } : {}),
    ...(read.length > 0 ? { figures } : {}),
  };
}
