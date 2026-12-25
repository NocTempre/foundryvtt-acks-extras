// @ts-check
/**
 * A journey's encounter read off a table that carries the whole procedure: its
 * steps name the outcome, the rarity and the creature the book's own chain
 * throws for (`runEncounter`), so they are put into that chain's shape and the
 * same card shows them. Terrain results that roll twice or lead back are
 * settled by the chain's own code from the row thrown.
 */
import { parseTableId, rowOf } from "../lib/table-codecs.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { loadLinked } from "../lib/table-rows.mjs";
import { readSaved, rowText, tablesReached } from "../lib/table-walk.mjs";
import { ENCOUNTER_OUTCOMES, encounterDistance, terrainResult } from "./encounters.mjs";

/** @typedef {import("../lib/table-walk.mjs").Step} Step */

/** Where an imported table, or a changed copy of one, stands in the encounter rules. */
function placeOf(/** @type {Step} */ { table }) {
  const own = isRecord(table.flags) ? table.flags[MODULE_ID] : null;
  const stamp = isRecord(own) && isRecord(own["cookbook"]) ? own["cookbook"]["id"] : "";
  return parseTableId(typeof stamp === "string" ? stamp.replace(/^table\./u, "") : "") ?? { tableId: "", subKey: null };
}

const cellOf = (/** @type {import("../lib/table-walk.mjs").WalkRow} */ row, /** @type {string} */ key) => {
  const held = rowOf(/** @type {never} */ (row))[key];
  return typeof held === "string" ? held : "";
};
const cell = (/** @type {Step} */ { rows: [row] }, /** @type {string} */ key) => (row ? cellOf(row, key) : "");

/**
 * Whether a holder's table, by its assignments, leads to rows that name an
 * outcome: it then says whether anything is met, and not only what.
 * @param {import("../lib/table-rows.mjs").TableChoice} choice
 * @param {import("../lib/table-walk.mjs").Facts} facts
 */
export async function carriesOutcomes({ uuid, rows }, facts) {
  const root = /** @type {import("../lib/table-walk.mjs").WalkTable | null} */ (await loadLinked(uuid));
  if (!root) return false;
  const reached = await tablesReached(root, { saved: readSaved(rows), facts, load: loadLinked });
  return reached.some(({ table }) => [...table.results].some((row) => cellOf(row, "outcome")));
}

/**
 * The chain a walk's steps make. One that stopped, or that reached no outcome, says so and is never "no encounter".
 * @param {import("../lib/table-walk.mjs").Walk} walk
 * @param {{terrain: string, territory: string, restingOrKnownRoute: boolean, rng: () => number}} here
 * @returns {Record<string, unknown>}
 */
export function chainOf({ steps, fault }, { terrain, territory, restingOrKnownRoute, rng }) {
  const thrown = steps.filter((step) => cell(step, "outcome"));
  const last = thrown.at(-1);
  if (!last) return { territory: { ok: true, skipped: true, rolls: [] }, outcome: "stopped" };
  const rolls = thrown.map((step) => ({ column: placeOf(step).subKey, name: step.table.name, roll: step.total, outcome: cell(step, "outcome") }));
  /** @type {Record<string, unknown>} */
  const chain = { territory: { ok: true, ...rolls.at(-1), rolls } };
  // A shift past the last column goes no further, as in the book's own chain.
  const outcome = cell(last, "outcome") === "columnShift" ? "none" : cell(last, "outcome");
  const kind = /** @type {Record<string, {terrainKind?: string}>} */ (ENCOUNTER_OUTCOMES)[outcome]?.terrainKind;
  if (kind && restingOrKnownRoute) return { ...chain, downgraded: outcome, outcome: "none" };
  if (fault) return { ...chain, outcome: "stopped" };
  chain["outcome"] = outcome;
  if (outcome === "none") return chain;
  const end = /** @type {Step} */ (steps.at(-1));
  const name = end.rows.map(rowText).join("; ");
  if (kind) return { ...chain, terrainEncounter: terrainResult({ kind, roll: end.total, name }, { terrain, territory, rng }) };
  const rare = steps.find((step) => cell(step, "rarity"));
  const { tableId, subKey } = placeOf(end);
  return {
    ...chain,
    ...(rare ? { rarity: { ok: true, roll: rare.total, rarity: cell(rare, "rarity") } } : {}),
    creature: { ok: true, roll: end.total, name, ...(tableId.startsWith("monsters.") ? { table: tableId.slice("monsters.".length) } : { group: subKey }) },
    distance: encounterDistance(/** @type {object} */ ({ terrain, rng })),
  };
}
